import { processIndexTask } from '#server/utils/notes/embeddings/embedding-index-task'
import { getEmbeddingProvider } from '#server/utils/notes/embeddings/embedding-provider'
import { publishIndexTaskOutcome } from '#server/utils/notes/embeddings/embedding-worker'
import {
	claimIndexTasks,
	nextIndexTaskRetryDelay,
	RETRY_BASE_MS,
} from '#server/utils/notes/embeddings/embedding-worker-queue'

export default defineTask({
	meta: {
		name: 'embeddings:index',
		description: 'Drains pending note embedding tasks.',
	},
	async run() {
		let failed = false
		try {
			for (;;) {
				const provider = getEmbeddingProvider()
				if (!provider) break
				const claimed = await claimIndexTasks()
				if (!claimed.length) break
				for (const task of claimed) {
					const outcome = await processIndexTask(task, provider)
					publishIndexTaskOutcome(task.userId, outcome)
				}
			}
		} catch {
			failed = true
		}
		let retryDelayMs: number | null = null
		if (getEmbeddingProvider()) {
			try {
				retryDelayMs = await nextIndexTaskRetryDelay()
			} catch {
				failed = true
			}
		}
		if (failed && retryDelayMs === null) retryDelayMs = RETRY_BASE_MS
		return { result: { failed, retryDelayMs } }
	},
})
