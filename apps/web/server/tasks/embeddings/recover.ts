import { enqueueMissingNoteIndexes } from '#server/utils/notes/embeddings/embedding-backfill'

export default defineTask({
	meta: {
		name: 'embeddings:recover',
		description: 'Queues missing or stale note embedding indexes.',
	},
	async run() {
		const queued = await enqueueMissingNoteIndexes()
		return { result: { queued } }
	},
})
