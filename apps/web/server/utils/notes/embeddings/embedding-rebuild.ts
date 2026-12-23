import { createError } from 'nuxt/server'
import { enqueueMissingNoteIndexPage } from './embedding-backfill'
import { CHUNKER_VERSION } from './embedding-chunk'
import { EmbeddingProviderError, getEmbeddingProvider } from './embedding-provider'
import {
	kickIndexWorker,
	onIndexTaskOutcome,
	waitForIndexWorkerIdle,
} from './embedding-worker'

export type EmbeddingRebuildStatus = 'queued' | 'queueing' | 'indexing' | 'completed' | 'failed'

export interface EmbeddingRebuildJob {
	id: string
	status: EmbeddingRebuildStatus
	force: boolean
	queued: number
	processed: number
	indexed: number
	failed: number
	retrying: number
	removed: number
	startedAt: Date
	finishedAt: Date | null
	errorCode: string | null
	target: {
		model: string
		dimensions: number | null
		chunkerVersion: string
	}
}

interface RebuildJobState extends EmbeddingRebuildJob {
	userId: string
}

const REBUILD_PAGE_SIZE = 50
const jobs = new Map<string, RebuildJobState>()
const deletingUsers = new Set<string>()
let runnerPromise: Promise<void> | null = null

function isActive(job: RebuildJobState): boolean {
	return job.status !== 'completed' && job.status !== 'failed'
}

function maintenanceConflict() {
	return createError({ status: 409, statusText: 'Embedding index maintenance is in progress' })
}

function failureCode(error: unknown): string {
	return error instanceof EmbeddingProviderError ? error.code : 'internal_error'
}

function snapshot(job: RebuildJobState): EmbeddingRebuildJob {
	return {
		id: job.id,
		status: job.status,
		force: job.force,
		queued: job.queued,
		processed: job.processed,
		indexed: job.indexed,
		failed: job.failed,
		retrying: job.retrying,
		removed: job.removed,
		startedAt: job.startedAt,
		finishedAt: job.finishedAt,
		errorCode: job.errorCode,
		target: { ...job.target },
	}
}

function completeJob(job: RebuildJobState): void {
	if (!isActive(job)) return
	job.status = 'completed'
	job.finishedAt = new Date()
}

function failJob(job: RebuildJobState, code: string): void {
	if (!isActive(job)) return
	job.status = 'failed'
	job.errorCode = code
	job.finishedAt = new Date()
}

function hasQueuedJob(): boolean {
	for (const job of jobs.values()) {
		if (job.status === 'queued') return true
	}
	return false
}

function kickRebuildRunner(): void {
	if (runnerPromise) return
	runnerPromise = runTask('embeddings:rebuild')
		.then(() => undefined)
		.catch(() => {
			for (const job of jobs.values()) {
				if (isActive(job)) failJob(job, 'internal_error')
			}
		})
		.finally(() => {
			runnerPromise = null
			if (hasQueuedJob()) kickRebuildRunner()
		})
}

async function processRebuildJob(job: RebuildJobState): Promise<void> {
	try {
		const provider = getEmbeddingProvider()
		if (!provider) {
			failJob(job, 'internal_error')
			return
		}
		job.status = 'queueing'
		let cursor: string | null = null
		for (;;) {
			const page = await enqueueMissingNoteIndexPage(provider, {
				userId: job.userId,
				cursor,
				limit: REBUILD_PAGE_SIZE,
				force: job.force,
			})
			job.queued += page.queued
			if (page.done || !page.nextCursor) break
			cursor = page.nextCursor
		}
		if (!job.queued) {
			job.processed = 0
			job.indexed = 0
			job.failed = 0
			job.retrying = 0
			job.removed = 0
			completeJob(job)
			return
		}
		job.status = 'indexing'
		kickIndexWorker()
		const idle = await waitForIndexWorkerIdle()
		if (idle.failed || !getEmbeddingProvider()) failJob(job, 'internal_error')
		else completeJob(job)
	} catch (error) {
		failJob(job, failureCode(error))
	}
}

export async function drainEmbeddingRebuildJobs(): Promise<void> {
	for (;;) {
		let next: RebuildJobState | undefined
		for (const job of jobs.values()) {
			if (job.status === 'queued') {
				next = job
				break
			}
		}
		if (!next) return
		await processRebuildJob(next)
	}
}

export function startEmbeddingRebuild(
	userId: string,
	options: { force: boolean },
): EmbeddingRebuildJob {
	const current = jobs.get(userId)
	if (current && isActive(current)) return snapshot(current)
	if (deletingUsers.has(userId)) throw maintenanceConflict()
	const provider = getEmbeddingProvider()
	if (!provider) {
		throw createError({ status: 409, statusText: 'Embedding provider is not configured' })
	}
	const job: RebuildJobState = {
		id: crypto.randomUUID(),
		userId,
		status: 'queued',
		force: options.force,
		queued: 0,
		processed: 0,
		indexed: 0,
		failed: 0,
		retrying: 0,
		removed: 0,
		startedAt: new Date(),
		finishedAt: null,
		errorCode: null,
		target: { model: provider.model, dimensions: provider.dimensions, chunkerVersion: CHUNKER_VERSION },
	}
	jobs.set(userId, job)
	kickRebuildRunner()
	return snapshot(job)
}

export function getEmbeddingRebuildJob(userId: string): EmbeddingRebuildJob | null {
	const job = jobs.get(userId)
	return job ? snapshot(job) : null
}

export function hasActiveEmbeddingRebuild(userId: string): boolean {
	const job = jobs.get(userId)
	return Boolean(job && isActive(job))
}

export function beginUserIndexDeletion(userId: string): () => void {
	if (deletingUsers.has(userId) || hasActiveEmbeddingRebuild(userId)) throw maintenanceConflict()
	deletingUsers.add(userId)
	return () => {
		deletingUsers.delete(userId)
	}
}

export function clearEmbeddingRebuildJob(userId: string): void {
	jobs.delete(userId)
}

onIndexTaskOutcome(({ userId, outcome }) => {
	const job = jobs.get(userId)
	if (!job || !isActive(job) || job.status === 'queued') return
	switch (outcome) {
		case 'indexed':
			job.indexed += 1
			break
		case 'failed':
			job.failed += 1
			break
		case 'retrying':
			job.retrying += 1
			break
		case 'removed':
			job.removed += 1
			break
		default:
			return
	}
	job.processed += 1
})
