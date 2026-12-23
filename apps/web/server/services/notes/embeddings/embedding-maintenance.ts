import { z } from 'zod'
import { db } from '#server/utils/db'
import { userIndexRemovalStatements } from '#server/utils/notes/embeddings/embedding-index-store'
import {
	beginUserIndexDeletion,
	clearEmbeddingRebuildJob,
	getEmbeddingRebuildJob,
	startEmbeddingRebuild,
} from '#server/utils/notes/embeddings/embedding-rebuild'

export const rebuildIndexBodySchema = z.object({
	force: z.boolean().default(false),
})

export async function deleteUserIndex(userId: string) {
	const endDeletion = beginUserIndexDeletion(userId)
	try {
		await db.batch(userIndexRemovalStatements(userId))
		clearEmbeddingRebuildJob(userId)
		return { id: userId }
	} finally {
		endDeletion()
	}
}

export function rebuildUserIndex(
	userId: string,
	options: z.infer<typeof rebuildIndexBodySchema>,
) {
	return startEmbeddingRebuild(userId, options)
}

export function getEmbeddingRebuild(userId: string) {
	return getEmbeddingRebuildJob(userId)
}
