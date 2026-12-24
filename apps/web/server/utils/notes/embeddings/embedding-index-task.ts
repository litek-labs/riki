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
import {
	deleteNoteVectorIds,
	getCloudflareVectorizeBinding,
	isVectorizeVectorStore,
	noteChunkVectorEntries,
	noteChunkVectorId,
	upsertNoteChunkVectors,
} from './embedding-vectorize'
import { releaseIndexTask, renewIndexTaskLease } from './embedding-worker-queue'
import { noteChunks, noteEmbeddingState, notes } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { embeddingState } from '#shared/types/embedding'

async function processVectorizeIndexTask(input: {
	task: EmbeddingTask
	claimToken: string
	provider: EmbeddingProvider
	noteId: string
	userId: string
	blocks: ReturnType<typeof normalizeNoteMarkdown>
	hash: string
	sameModel: boolean
	sameDimensions: boolean
	now: Date
}): Promise<EmbeddingTaskOutcome> {
	const { task, claimToken, provider, noteId, userId, blocks, hash, now } = input
	const owned = and(
		eq(noteEmbeddingState.noteId, noteId),
		eq(noteEmbeddingState.userId, userId),
		eq(noteEmbeddingState.status, embeddingState.processing),
		eq(noteEmbeddingState.claimToken, claimToken),
	)
	const existingChunks = await db
		.select({
			generation: noteChunks.generation,
			chunkIndex: noteChunks.chunkIndex,
			embedding: noteChunks.embedding,
		})
		.from(noteChunks)
		.where(eq(noteChunks.noteId, noteId))

	const activeMatches =
		task.activeHash === hash &&
		task.activeGeneration > 0 &&
		input.sameModel &&
		input.sameDimensions &&
		task.chunkerVersion === CHUNKER_VERSION

	let generation: number
	let dimensions: number
	let targetChunks: { chunkIndex: number; embedding: Buffer }[]

	if (activeMatches) {
		generation = task.activeGeneration
		targetChunks = existingChunks
			.filter((chunk) => chunk.generation === generation)
			.sort((left, right) => left.chunkIndex - right.chunkIndex)
			.map((chunk) => ({ chunkIndex: chunk.chunkIndex, embedding: chunk.embedding }))
		dimensions =
			task.dimensions ??
			(targetChunks[0] ? targetChunks[0].embedding.length / 4 : provider.dimensions ?? 0)
	} else {
		const chunks = chunkNoteBlocks(blocks, provider.maxInputTokens)
		const vectors: number[][] = []
		for (let start = 0; start < chunks.length; start += provider.maxBatchSize) {
			const batch = chunks
				.slice(start, start + provider.maxBatchSize)
				.map((chunk) => chunk.text)
			await renewIndexTaskLease(task)
			vectors.push(...(await provider.embedDocuments(batch)))
		}
		if (vectors.length !== chunks.length) {
			throw new EmbeddingProviderError('bad_response', false)
		}
		dimensions = vectors[0]?.length ?? provider.dimensions ?? 0
		if (vectors.some((vector) => vector.length !== dimensions)) {
			throw new EmbeddingProviderError('bad_response', false)
		}
		generation =
			existingChunks.reduce((max, chunk) => Math.max(max, chunk.generation), 0) + 1
		targetChunks = chunks.map((chunk, index) => ({
			chunkIndex: chunk.index,
			embedding: float32Blob(vectors[index]!),
		}))
		const chunkStatements = noteChunksInsertStatements({
			noteId,
			userId,
			contentHash: hash,
			claimToken,
			generation,
			rows: targetChunks,
		})
		const preparedState = db
			.update(noteEmbeddingState)
			.set({
				activeGeneration: generation,
				activeHash: hash,
				model: provider.model,
				dimensions,
				chunkerVersion: CHUNKER_VERSION,
				nextRetryAt: null,
				lastErrorCode: null,
				indexedAt: null,
				processingAt: now,
				updatedAt: now,
			})
			.where(and(owned, eq(noteEmbeddingState.contentHash, hash)))
			.returning({ noteId: noteEmbeddingState.noteId })
		const statements = [...chunkStatements, preparedState]
		const [first, ...rest] = statements
		const results = await db.batch([first!, ...rest])
		const prepared = results[chunkStatements.length] as { noteId: string }[]
		if (!prepared.length) return 'skipped'
	}

	const binding = await getCloudflareVectorizeBinding()
	if (binding) {
		await renewIndexTaskLease(task)
		if (targetChunks.length) {
			await upsertNoteChunkVectors(
				binding,
				noteChunkVectorEntries({
					noteId,
					userId,
					generation,
					stateCreatedAt: task.createdAt,
					chunks: targetChunks,
				}),
			)
		}
		const oldIds = existingChunks
			.filter((chunk) => chunk.generation !== generation)
			.map((chunk) =>
				noteChunkVectorId({
					noteId,
					generation: chunk.generation,
					chunkIndex: chunk.chunkIndex,
					stateCreatedAt: task.createdAt,
				}),
			)
		if (oldIds.length) {
			try {
				await deleteNoteVectorIds(binding, oldIds)
			} catch {}
		}
	}

	const indexedAt = new Date()
	const finalizeState = db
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
		.where(and(owned, eq(noteEmbeddingState.contentHash, hash)))
		.returning({ noteId: noteEmbeddingState.noteId })
	const staleChunksDelete = noteStaleChunksDelete({
		noteId,
		userId,
		activeGeneration: generation,
		activeHash: hash,
	})
	const [first, ...rest] = [finalizeState, staleChunksDelete]
	const results = await db.batch([first!, ...rest])
	const finalized = results[0] as { noteId: string }[]
	return finalized.length ? 'indexed' : 'skipped'
}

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
				const removal = noteClaimRemovalStatements(task.noteId, claimToken)
				await db.batch(removal)
				return 'removed'
			}
			return 'skipped'
		}

		const blocks = normalizeNoteMarkdown(note.content)
		const hash = await noteBlocksHash(blocks)
		const now = new Date()

		if (task.contentHash !== hash) {
			const pendingState = db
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
			await db.batch([pendingState])
			return 'pending'
		}

		const sameModel = task.model === provider.model
		const sameDimensions = provider.dimensions === null || task.dimensions === provider.dimensions
		if (isVectorizeVectorStore()) {
			return await processVectorizeIndexTask({
				task,
				claimToken,
				provider,
				noteId: note.id,
				userId: task.userId,
				blocks,
				hash,
				sameModel,
				sameDimensions,
				now,
			})
		}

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
		const statements = [
			...noteChunksInsertStatements({
				noteId: note.id,
				userId: task.userId,
				contentHash: hash,
				claimToken,
				generation,
				rows: chunks.map((chunk, index) => ({
					chunkIndex: chunk.index,
					embedding: float32Blob(vectors[index]!),
				})),
			}),
		]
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
