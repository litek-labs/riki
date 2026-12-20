import { createError } from 'nuxt/server'
import { z } from 'zod'
import { db } from '#server/utils/db'
import { enqueueMissingNoteIndexPage } from '#server/utils/notes/embeddings/embedding-backfill'
import { CHUNKER_VERSION } from '#server/utils/notes/embeddings/embedding-chunk'
import { userIndexRemovalStatements } from '#server/utils/notes/embeddings/embedding-index-store'
import { getEmbeddingProvider } from '#server/utils/notes/embeddings/embedding-provider'
import { kickIndexWorker } from '#server/utils/notes/embeddings/embedding-worker'

export const rebuildIndexBodySchema = z.object({
	cursor: z.string().min(1).max(128).nullish(),
	limit: z.number().int().min(1).max(50).default(50),
	force: z.boolean().default(false),
})

export async function deleteUserIndex(userId: string) {
	await db.batch(userIndexRemovalStatements(userId))
	return { id: userId }
}

export async function rebuildUserIndex(
	userId: string,
	options: z.infer<typeof rebuildIndexBodySchema>,
) {
	const provider = getEmbeddingProvider()
	if (!provider) {
		throw createError({ status: 409, statusText: 'Embedding provider is not configured' })
	}
	const page = await enqueueMissingNoteIndexPage(provider, {
		userId,
		cursor: options.cursor,
		limit: options.limit,
		force: options.force,
	})
	if (page.queued) kickIndexWorker()
	return {
		queued: page.queued,
		nextCursor: page.nextCursor,
		done: page.done,
		target: {
			model: provider.model,
			dimensions: provider.dimensions,
			chunkerVersion: CHUNKER_VERSION,
		},
	}
}
