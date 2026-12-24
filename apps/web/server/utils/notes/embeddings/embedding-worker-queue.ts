import type { EmbeddingTask, EmbeddingTaskOutcome } from '#server/types/embeddings'
import { and, asc, eq, gt, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm'
import { EmbeddingProviderError } from './embedding-provider'
import { VectorizeAdapterError } from './embedding-vectorize'
import { noteEmbeddingState } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { embeddingState } from '#shared/types/embedding'

const WORKER_BATCH = 4
const MAX_ATTEMPTS = 5
export const RETRY_BASE_MS = 30_000
const RETRY_MAX_MS = 30 * 60_000
const RETRY_TIMER_CAP_MS = 5 * 60_000
const PROCESSING_LEASE_MS = 10 * 60_000

export class EmbeddingTaskLeaseLostError extends Error {
	constructor() {
		super('embedding_task_lease_lost')
		this.name = 'EmbeddingTaskLeaseLostError'
	}
}

function retryDelayMs(attempts: number): number {
	const base = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** Math.max(0, attempts - 1))
	return Math.round(base * (0.5 + Math.random() * 0.5))
}

function processingClaimCondition(noteId: string, claimToken: string) {
	return and(
		eq(noteEmbeddingState.noteId, noteId),
		eq(noteEmbeddingState.status, embeddingState.processing),
		eq(noteEmbeddingState.claimToken, claimToken),
	)
}

export async function claimIndexTasks(): Promise<EmbeddingTask[]> {
	const now = new Date()
	const leaseDeadline = new Date(now.getTime() - PROCESSING_LEASE_MS)
	const claimableCondition = or(
		and(
			eq(noteEmbeddingState.status, embeddingState.pending),
			or(isNull(noteEmbeddingState.nextRetryAt), lte(noteEmbeddingState.nextRetryAt, now)),
		),
		and(
			eq(noteEmbeddingState.status, embeddingState.processing),
			or(
				isNull(noteEmbeddingState.processingAt),
				lt(noteEmbeddingState.processingAt, leaseDeadline),
			),
		),
	)
	const claimable = db
		.select({ noteId: noteEmbeddingState.noteId })
		.from(noteEmbeddingState)
		.where(claimableCondition)
		.orderBy(asc(noteEmbeddingState.updatedAt), asc(noteEmbeddingState.noteId))
		.limit(WORKER_BATCH)
	return db
		.update(noteEmbeddingState)
		.set({
			status: embeddingState.processing,
			processingAt: now,
			claimToken: crypto.randomUUID(),
			nextRetryAt: null,
			updatedAt: now,
		})
		.where(and(inArray(noteEmbeddingState.noteId, claimable), claimableCondition))
		.returning()
}

export async function nextIndexTaskRetryDelay(): Promise<number | null> {
	const now = new Date()
	const [[pending], [processing]] = await Promise.all([
		db
			.select({ next: sql<number | null>`min(${noteEmbeddingState.nextRetryAt})` })
			.from(noteEmbeddingState)
			.where(
				and(
					eq(noteEmbeddingState.status, embeddingState.pending),
					gt(noteEmbeddingState.nextRetryAt, now),
				),
			),
		db
			.select({
				at: sql<number | null>`min(${noteEmbeddingState.processingAt})`,
				hasNull: sql<
					number | null
				>`max(case when ${noteEmbeddingState.processingAt} is null then 1 else 0 end)`,
			})
			.from(noteEmbeddingState)
			.where(eq(noteEmbeddingState.status, embeddingState.processing)),
	])
	let next = pending?.next ?? null
	if (processing?.hasNull) {
		next = 0
	} else if (processing?.at != null) {
		const leaseExpiresAt = processing.at + PROCESSING_LEASE_MS
		next = next === null ? leaseExpiresAt : Math.min(next, leaseExpiresAt)
	}
	if (next === null) return null
	return Math.min(RETRY_TIMER_CAP_MS, Math.max(1000, next - Date.now()))
}

export async function renewIndexTaskLease(task: EmbeddingTask): Promise<void> {
	const claimToken = task.claimToken
	if (!claimToken) throw new EmbeddingTaskLeaseLostError()
	const now = new Date()
	const renewed = await db
		.update(noteEmbeddingState)
		.set({ processingAt: now, updatedAt: now })
		.where(processingClaimCondition(task.noteId, claimToken))
		.returning({ noteId: noteEmbeddingState.noteId })
	if (!renewed.length) throw new EmbeddingTaskLeaseLostError()
}

export async function releaseIndexTask(
	task: EmbeddingTask,
	error: unknown,
): Promise<EmbeddingTaskOutcome> {
	const claimToken = task.claimToken
	if (!claimToken || error instanceof EmbeddingTaskLeaseLostError) return 'skipped'
	const now = new Date()
	const attempts = task.attempts + 1
	const failure =
		error instanceof EmbeddingProviderError || error instanceof VectorizeAdapterError
	const retryable = failure && error.retryable && attempts < MAX_ATTEMPTS
	const errorCode = failure ? error.code : 'internal_error'
	const released = await db
		.update(noteEmbeddingState)
		.set({
			status: retryable ? embeddingState.pending : embeddingState.failed,
			attempts,
			lastErrorCode: errorCode,
			nextRetryAt: retryable ? new Date(now.getTime() + retryDelayMs(attempts)) : null,
			processingAt: null,
			claimToken: null,
			updatedAt: now,
		})
		.where(processingClaimCondition(task.noteId, claimToken))
		.returning({ noteId: noteEmbeddingState.noteId })
	if (!released.length) return 'skipped'
	return retryable ? 'retrying' : 'failed'
}
