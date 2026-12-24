import type { SQL } from 'drizzle-orm'
import { and, desc, eq, like } from 'drizzle-orm'
import { CHUNKER_VERSION } from './embedding-chunk'
import { blobToFloat32 } from './embedding-index-store'
import { getEmbeddingProvider } from './embedding-provider'
import { isVectorizeVectorStore, vectorizeIndexNoteIds } from './embedding-vectorize'
import type { EmbeddingProvider } from '#server/types/embeddings'
import { noteChunks, noteEmbeddingState, notes, user } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { embeddingState } from '#shared/types/embedding'

const KEYWORD_CANDIDATES = 50
const SEMANTIC_NOTE_CANDIDATES = 50
const RRF_K = 60

interface HybridSearchOptions {
	userId: string
	query: string
	limit: number
	filter: SQL
}

interface HybridSearchResult {
	ids: string[]
	total: number
}

function cosineSimilarity(a: number[], b: number[]): number {
	if (a.length !== b.length || a.length === 0) return 0
	let dot = 0
	let normA = 0
	let normB = 0
	for (let index = 0; index < a.length; index += 1) {
		const left = a[index]!
		const right = b[index]!
		dot += left * right
		normA += left * left
		normB += right * right
	}
	if (normA === 0 || normB === 0) return 0
	return dot / Math.sqrt(normA * normB)
}

function keywordPattern(query: string): string {
	return `%${query.replace(/[%_]/g, '')}%`
}

async function scanSemanticNoteIds(
	options: HybridSearchOptions,
	provider: EmbeddingProvider,
	queryVector: number[],
): Promise<string[]> {
	const vectorRows = await db
		.select({
			noteId: noteChunks.noteId,
			embedding: noteChunks.embedding,
		})
		.from(noteChunks)
		.innerJoin(
			noteEmbeddingState,
			and(
				eq(noteEmbeddingState.noteId, noteChunks.noteId),
				eq(noteEmbeddingState.activeGeneration, noteChunks.generation),
			),
		)
		.innerJoin(notes, eq(notes.id, noteChunks.noteId))
		.innerJoin(user, eq(user.id, notes.userId))
		.where(
			and(
				options.filter,
				eq(notes.userId, options.userId),
				eq(noteEmbeddingState.userId, options.userId),
				eq(noteEmbeddingState.status, embeddingState.indexed),
				eq(noteEmbeddingState.model, provider.model),
				eq(noteEmbeddingState.chunkerVersion, CHUNKER_VERSION),
				eq(noteEmbeddingState.dimensions, queryVector.length),
			),
		)

	const noteScores = new Map<string, number>()
	for (const row of vectorRows) {
		const score = cosineSimilarity(queryVector, blobToFloat32(row.embedding))
		const current = noteScores.get(row.noteId)
		if (current === undefined || score > current) noteScores.set(row.noteId, score)
	}

	return [...noteScores.entries()]
		.sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
		.slice(0, SEMANTIC_NOTE_CANDIDATES)
		.map(([id]) => id)
}

async function semanticNoteIds(
	options: HybridSearchOptions,
	provider: EmbeddingProvider,
	queryVector: number[],
): Promise<string[]> {
	if (isVectorizeVectorStore()) {
		const indexed = await vectorizeIndexNoteIds({
			userId: options.userId,
			model: provider.model,
			queryVector,
			filter: options.filter,
		})
		if (indexed !== null) return [...new Set(indexed)].slice(0, SEMANTIC_NOTE_CANDIDATES)
	}
	return await scanSemanticNoteIds(options, provider, queryVector)
}

export async function hybridSearchNoteIds(
	options: HybridSearchOptions,
): Promise<HybridSearchResult | null> {
	const provider = getEmbeddingProvider()
	if (!provider) return null

	let queryVector: number[]
	try {
		queryVector = await provider.embedQuery(options.query)
	} catch {
		return null
	}

	const [keywordRows, semanticIds] = await Promise.all([
		db
			.select({ id: notes.id })
			.from(notes)
			.innerJoin(user, eq(user.id, notes.userId))
			.where(and(options.filter, like(notes.content, keywordPattern(options.query))))
			.orderBy(desc(notes.updatedAt), desc(notes.id))
			.limit(KEYWORD_CANDIDATES),
		semanticNoteIds(options, provider, queryVector),
	])

	const fused = new Map<string, number>()
	for (const [index, row] of keywordRows.entries()) {
		fused.set(row.id, (fused.get(row.id) ?? 0) + 1 / (RRF_K + index + 1))
	}
	for (const [index, id] of semanticIds.entries()) {
		fused.set(id, (fused.get(id) ?? 0) + 1 / (RRF_K + index + 1))
	}

	const ids = [...fused.entries()]
		.sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
		.slice(0, options.limit)
		.map(([id]) => id)

	return { ids, total: fused.size }
}
