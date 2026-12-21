import { enqueueMissingNoteIndexes } from './embedding-backfill'
import { embeddingConfigured } from './embedding-provider'
import { kickIndexWorker, startIndexWorker, stopIndexWorker } from './embedding-worker'
import { RETRY_BASE_MS } from './embedding-worker-queue'

const RECOVERY_RETRY_MAX_MS = 30 * 60_000

export function startEmbeddingRecovery(): (() => void) | null {
	if (!embeddingConfigured()) return null
	startIndexWorker()
	let stopped = false
	let failures = 0
	let retryTimer: ReturnType<typeof setTimeout> | null = null

	function scheduleRetry(): void {
		if (stopped) return
		const delay = Math.min(RECOVERY_RETRY_MAX_MS, RETRY_BASE_MS * 2 ** Math.min(failures, 6))
		failures += 1
		if (retryTimer) clearTimeout(retryTimer)
		retryTimer = setTimeout(() => {
			retryTimer = null
			void run()
		}, delay)
		retryTimer.unref?.()
	}

	async function run(): Promise<void> {
		if (stopped) return
		kickIndexWorker()
		try {
			await enqueueMissingNoteIndexes()
			if (stopped) return
			failures = 0
			kickIndexWorker()
		} catch {
			if (stopped) return
			kickIndexWorker()
			scheduleRetry()
		}
	}

	void run()
	return () => {
		stopped = true
		if (retryTimer) {
			clearTimeout(retryTimer)
			retryTimer = null
		}
		stopIndexWorker()
	}
}
