import { drainEmbeddingRebuildJobs } from '#server/utils/notes/embeddings/embedding-rebuild'

export default defineTask({
	meta: {
		name: 'embeddings:rebuild',
		description: 'Drains queued per-user embedding rebuild jobs.',
	},
	async run() {
		await drainEmbeddingRebuildJobs()
		return { result: { ok: true } }
	},
})
