import type { EmbeddingProvider, EmbeddingTask, EmbeddingTaskOutcome } from '#server/types/embeddings'
import { and, eq, sql } from 'drizzle-orm'
import { CHUNKER_VERSION, chunkNoteBlocks } from './embedding-chunk'
import {
	float32Blob,
	noteChunksInsertStatements,
	noteClaimRemovalStatements,
	noteStaleChunksDelete,
} from './embedding-index-store'
import { noteBlocksHash, normalizeNoteMarkdown } from './embedding-normalize'
import { EmbeddingProviderError } from './embedding-provider'
import { releaseIndexTask, renewIndexTaskLease } from './embedding-worker-queue'
import { noteChunks, noteEmbeddingState, notes } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { embeddingState } from '#shared/types/embedding'

export async function processIndexTask(
	task: EmbeddingTask,
	provider: EmbeddingProvider,
): Promise<EmbeddingTaskOutcome> {
	try {
		const claimToken = task.claimToken
		if (!claimToken) return 'skipped'
		const owned = and(
			eq(noteEmbeddingState.noteId, task.noteId),
			eq(noteEmbeddingState.userId, task.userId),
			eq(noteEmbeddingState.status, embeddingState.processing),
			eq(noteEmbeddingState.claimToken, claimToken),
		)
		const [note] = await db
			.select({ id: notes.id, content: notes.content })
			.from(notes)
			.where(and(eq(notes.id, task.noteId), eq(notes.userId, task.userId)))
			.limit(1)
		if (!note) {
			const [otherNote] = await db
				.select({ id: notes.id })
				.from(notes)
				.where(eq(notes.id, task.noteId))
				.limit(1)
			if (!otherNote) {
				await db.batch(noteClaimRemovalStatements(task.noteId, claimToken))
				return 'removed'
			}
			return 'skipped'
		}

		const blocks = normalizeNoteMarkdown(note.content)
		const hash = await noteBlocksHash(blocks)
		const now = new Date()

		if (task.contentHash !== hash) {
			await db
				.update(noteEmbeddingState)
				.set({
					contentHash: hash,
					status: embeddingState.pending,
					attempts: 0,
					nextRetryAt: null,
					lastErrorCode: null,
					processingAt: null,
					claimToken: null,
					updatedAt: now,
				})
				.where(owned)
			return 'pending'
		}

		const sameModel = task.model === provider.model
		const sameDimensions = provider.dimensions === null || task.dimensions === provider.dimensions
		if (
			task.activeHash === hash &&
			task.activeGeneration > 0 &&
			sameModel &&
			sameDimensions &&
			task.chunkerVersion === CHUNKER_VERSION &&
			task.indexedAt
		) {
			await db
				.update(noteEmbeddingState)
				.set({
					status: embeddingState.indexed,
					attempts: 0,
					nextRetryAt: null,
					lastErrorCode: null,
					processingAt: null,
					claimToken: null,
					updatedAt: now,
				})
				.where(and(owned, eq(noteEmbeddingState.contentHash, hash)))
			return 'indexed'
		}

		const chunks = chunkNoteBlocks(blocks, provider.maxInputTokens)
		const vectors: number[][] = []
		for (let start = 0; start < chunks.length; start += provider.maxBatchSize) {
			const batch = chunks.slice(start, start + provider.maxBatchSize).map((chunk) => chunk.text)
			await renewIndexTaskLease(task)
			vectors.push(...(await provider.embedDocuments(batch)))
		}
		if (vectors.length !== chunks.length) throw new EmbeddingProviderError('bad_response', false)
		const dimensions = vectors[0]?.length ?? provider.dimensions ?? 0
		if (vectors.some((vector) => vector.length !== dimensions)) {
			throw new EmbeddingProviderError('bad_response', false)
		}

		const [maxRow] = await db
			.select({ value: sql<number | null>`max(${noteChunks.generation})` })
			.from(noteChunks)
			.where(eq(noteChunks.noteId, note.id))
		const generation = (maxRow?.value ?? 0) + 1
		const indexedAt = new Date()
		const statements = noteChunksInsertStatements({
			noteId: note.id,
			userId: task.userId,
			contentHash: hash,
			claimToken,
			generation,
			rows: chunks.map((chunk, index) => ({
				chunkIndex: chunk.index,
				embedding: float32Blob(vectors[index]!),
			})),
		})
		statements.push(
			db
				.update(noteEmbeddingState)
				.set({
					status: embeddingState.indexed,
					activeGeneration: generation,
					activeHash: hash,
					model: provider.model,
					dimensions,
					chunkerVersion: CHUNKER_VERSION,
					attempts: 0,
					nextRetryAt: null,
					lastErrorCode: null,
					processingAt: null,
					claimToken: null,
					indexedAt,
					updatedAt: indexedAt,
				})
				.where(and(owned, eq(noteEmbeddingState.contentHash, hash))),
		)
		statements.push(
			noteStaleChunksDelete({
				noteId: note.id,
				userId: task.userId,
				activeGeneration: generation,
				activeHash: hash,
			}),
		)
		const [first, ...rest] = statements
		await db.batch([first!, ...rest])
		return 'indexed'
	} catch (error) {
		return await releaseIndexTask(task, error)
	}
}
