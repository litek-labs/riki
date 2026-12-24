import { z } from 'zod'
import { db } from '#server/utils/db'
import { userIndexRemovalStatements } from '#server/utils/notes/embeddings/embedding-index-store'
import {
	collectUserVectorizeIds,
	deleteVectorizeIdsBestEffort,
} from '#server/utils/notes/embeddings/embedding-vectorize'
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
		const vectorIds = await collectUserVectorizeIds(userId)
		const statements = userIndexRemovalStatements(userId)
		const [first, ...rest] = statements
		await db.batch([first!, ...rest])
		await deleteVectorizeIdsBestEffort(vectorIds)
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
