import { processIndexTask } from './embedding-index-task'
import { getEmbeddingProvider } from './embedding-provider'
import { claimIndexTasks, nextIndexTaskRetryDelay, RETRY_BASE_MS } from './embedding-worker-queue'

let running = false
let rerun = false
let retryTimer: ReturnType<typeof setTimeout> | null = null

function scheduleWorkerRetry(delayMs: number): void {
	if (retryTimer) clearTimeout(retryTimer)
	retryTimer = setTimeout(() => {
		retryTimer = null
		kickIndexWorker()
	}, delayMs)
	retryTimer.unref?.()
}

export function kickIndexWorker(): void {
	if (running) {
		rerun = true
		return
	}
	running = true
	void runIndexWorker().finally(() => {
		running = false
		if (rerun) {
			rerun = false
			kickIndexWorker()
		}
	})
}

async function runIndexWorker(): Promise<void> {
	let failed = false
	try {
		for (;;) {
			const provider = getEmbeddingProvider()
			if (!provider) break
			const claimed = await claimIndexTasks()
			if (!claimed.length) break
			for (const task of claimed) await processIndexTask(task, provider)
		}
	} catch {
		failed = true
	} finally {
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
