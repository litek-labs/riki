import { startEmbeddingRecovery } from '#server/utils/notes/embeddings/embedding-recovery'

export default defineNitroPlugin((nitroApp) => {
	const stopRecovery = startEmbeddingRecovery()
	if (!stopRecovery) return
	nitroApp.hooks.hook('close', stopRecovery)
})
