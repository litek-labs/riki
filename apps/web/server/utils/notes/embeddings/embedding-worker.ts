import { processIndexTask } from './embedding-index-task'
import { getEmbeddingProvider } from './embedding-provider'
import { claimIndexTasks, nextIndexTaskRetryDelay, RETRY_BASE_MS } from './embedding-worker-queue'

let running = false
let rerun = false
let stopped = false
let retryTimer: ReturnType<typeof setTimeout> | null = null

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
		}
	})
}

async function runIndexWorker(): Promise<void> {
	let failed = false
	try {
		for (;;) {
			if (stopped) break
			const provider = getEmbeddingProvider()
			if (!provider) break
			const claimed = await claimIndexTasks()
			if (!claimed.length) break
			for (const task of claimed) await processIndexTask(task, provider)
		}
	} catch {
		failed = true
	} finally {
		if (!stopped) {
			let delay: number | null = null
			let retryFailed = failed
			if (getEmbeddingProvider()) {
				try {
					delay = await nextIndexTaskRetryDelay()
				} catch {
					retryFailed = true
				}
			}
			if (delay !== null) scheduleWorkerRetry(delay)
			else if (retryFailed) scheduleWorkerRetry(RETRY_BASE_MS)
		}
	}
}
