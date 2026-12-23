import type { EmbeddingTaskOutcome } from '#server/types/embeddings'
import { processIndexTask } from './embedding-index-task'
import { getEmbeddingProvider } from './embedding-provider'
import { claimIndexTasks, nextIndexTaskRetryDelay, RETRY_BASE_MS } from './embedding-worker-queue'

export interface IndexTaskOutcomeEvent {
	userId: string
	outcome: EmbeddingTaskOutcome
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

export function waitForIndexWorkerIdle(): Promise<{ failed: boolean }> {
	if (!running) return Promise.resolve({ failed: workerFailed })
	return new Promise((resolve) => {
		idleWaiters.add(resolve)
	})
}

function settleIdleWaiters(): void {
	const failed = workerFailed
	workerFailed = false
	for (const resolve of idleWaiters) resolve({ failed })
	idleWaiters.clear()
}

function scheduleWorkerRetry(delayMs: number): void {
	if (stopped) return
	if (retryTimer) clearTimeout(retryTimer)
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
	if (retryTimer) {
		clearTimeout(retryTimer)
		retryTimer = null
	}
}

export function kickIndexWorker(): void {
	if (stopped) return
	if (running) {
		rerun = true
		return
	}
	running = true
	void runIndexWorker().finally(() => {
		running = false
		if (!stopped && rerun) {
			rerun = false
			kickIndexWorker()
			return
		}
		settleIdleWaiters()
	})
}

async function runIndexWorker(): Promise<void> {
	try {
		for (;;) {
			if (stopped) break
			const provider = getEmbeddingProvider()
			if (!provider) break
			const claimed = await claimIndexTasks()
			if (!claimed.length) break
			for (const task of claimed) {
				const outcome = await processIndexTask(task, provider)
				for (const listener of outcomeListeners) {
					listener({ userId: task.userId, outcome })
				}
			}
		}
	} catch {
		workerFailed = true
	} finally {
		if (!stopped) {
			let delay: number | null = null
			let retryFailed = workerFailed
			if (getEmbeddingProvider()) {
				try {
					delay = await nextIndexTaskRetryDelay()
				} catch {
					retryFailed = true
				}
			}
			if (delay !== null) scheduleWorkerRetry(delay)
			else if (retryFailed) scheduleWorkerRetry(RETRY_BASE_MS)
			if (retryFailed) workerFailed = true
		}
	}
}
