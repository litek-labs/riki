import type { EmbeddingTaskOutcome } from '#server/types/embeddings'
import { RETRY_BASE_MS } from './embedding-worker-queue'

export interface IndexTaskOutcomeEvent {
	userId: string
	outcome: EmbeddingTaskOutcome
}

export interface IndexTaskRunResult {
	failed: boolean
	retryDelayMs: number | null
}

const outcomeListeners = new Set<(event: IndexTaskOutcomeEvent) => void>()
const idleWaiters = new Set<(result: { failed: boolean }) => void>()
let running = false
let rerun = false
let stopped = false
let workerFailed = false
let retryTimer: ReturnType<typeof setTimeout> | null = null

export function onIndexTaskOutcome(listener: (event: IndexTaskOutcomeEvent) => void): () => void {
	outcomeListeners.add(listener)
	return () => {
		outcomeListeners.delete(listener)
	}
}

export function publishIndexTaskOutcome(userId: string, outcome: EmbeddingTaskOutcome): void {
	for (const listener of outcomeListeners) listener({ userId, outcome })
}

export function waitForIndexWorkerIdle(): Promise<{ failed: boolean }> {
	if (!running) return Promise.resolve({ failed: workerFailed })
	return new Promise((resolve) => {
		idleWaiters.add(resolve)
	})
}

function clearRetryTimer(): void {
	if (!retryTimer) return
	clearTimeout(retryTimer)
	retryTimer = null
}

function scheduleIndexRetry(delayMs: number): void {
	if (stopped) return
	clearRetryTimer()
	retryTimer = setTimeout(() => {
		retryTimer = null
		kickIndexWorker()
	}, delayMs)
	retryTimer.unref?.()
}

export function startIndexWorker(): void {
	stopped = false
}

export function stopIndexWorker(): void {
	stopped = true
	rerun = false
	clearRetryTimer()
}

async function runIndexTask(): Promise<void> {
	try {
		const { result } = await runTask<IndexTaskRunResult>('embeddings:index')
		if (result?.failed) workerFailed = true
		if (result?.retryDelayMs != null) scheduleIndexRetry(result.retryDelayMs)
	} catch {
		workerFailed = true
		scheduleIndexRetry(RETRY_BASE_MS)
	}
}

export function kickIndexWorker(): void {
	if (stopped) return
	if (running) {
		rerun = true
		return
	}
	clearRetryTimer()
	running = true
	void runIndexTask().finally(() => {
		running = false
		if (!stopped && rerun) {
			rerun = false
			kickIndexWorker()
			return
		}
		const failed = workerFailed
		workerFailed = false
		for (const resolve of idleWaiters) resolve({ failed })
		idleWaiters.clear()
	})
}
