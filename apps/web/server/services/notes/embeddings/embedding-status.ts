import { and, count, eq, sql } from 'drizzle-orm'
import { noteChunks, noteEmbeddingState } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { CHUNKER_VERSION } from '#server/utils/notes/embeddings/embedding-chunk'
import { getEmbeddingProvider } from '#server/utils/notes/embeddings/embedding-provider'
import { embeddingState } from '#shared/types/embedding'

export async function getEmbeddingStatus(userId: string) {
	const [statusRows, [chunkRow], [indexedRow], failureRows] = await Promise.all([
		db
			.select({ status: noteEmbeddingState.status, count: count() })
			.from(noteEmbeddingState)
			.where(eq(noteEmbeddingState.userId, userId))
			.groupBy(noteEmbeddingState.status),
		db
			.select({ count: count() })
			.from(noteChunks)
			.innerJoin(
				noteEmbeddingState,
				and(
					eq(noteEmbeddingState.noteId, noteChunks.noteId),
					eq(noteEmbeddingState.activeGeneration, noteChunks.generation),
				),
			)
			.where(eq(noteEmbeddingState.userId, userId)),
		db
			.select({ lastIndexedAt: sql<number | null>`max(${noteEmbeddingState.indexedAt})` })
			.from(noteEmbeddingState)
			.where(eq(noteEmbeddingState.userId, userId)),
		db
			.select({ code: noteEmbeddingState.lastErrorCode, count: count() })
			.from(noteEmbeddingState)
			.where(
				and(
					eq(noteEmbeddingState.userId, userId),
					eq(noteEmbeddingState.status, embeddingState.failed),
				),
			)
			.groupBy(noteEmbeddingState.lastErrorCode),
	])

	const counts = { pending: 0, processing: 0, indexed: 0, failed: 0 }
	for (const row of statusRows) counts[row.status] = row.count
	const provider = getEmbeddingProvider()

	return {
		enabled: provider !== null,
		provider: provider
			? { id: provider.id, model: provider.model, dimensions: provider.dimensions }
			: null,
		chunkerVersion: CHUNKER_VERSION,
		counts: { ...counts, chunks: chunkRow?.count ?? 0 },
		failures: failureRows
			.map((row) => ({ code: row.code ?? 'unknown', count: row.count }))
			.sort((a, b) => b.count - a.count || a.code.localeCompare(b.code)),
		lastIndexedAt: indexedRow?.lastIndexedAt ? new Date(indexedRow.lastIndexedAt) : null,
	}
}
