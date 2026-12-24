import type { SQL } from 'drizzle-orm'
import { createHash } from 'node:crypto'
import { and, eq, gt, inArray } from 'drizzle-orm'
import { useRuntimeConfig } from 'nuxt/server'
import { CHUNKER_VERSION } from './embedding-chunk'
import { blobToFloat32 } from './embedding-index-store'
import { noteEmbeddingState, noteChunks, notes, user } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { embeddingState } from '#shared/types/embedding'

const DEFAULT_VECTORIZE_BINDING = 'VECTORIZE_MEMOS'
const VECTOR_ID_VERSION = 1
const VECTORIZE_ID_BATCH = 100
const MAX_VECTORIZE_DIMENSIONS = 1536
const VECTOR_METADATA_VERSION = 1
// Vectorize caps topK at 50 when returning full metadata.
const VECTOR_CHUNK_CANDIDATES = 50
const RECHECK_NOTE_CANDIDATES = 100
const RECHECK_CHUNK = 10
const SEMANTIC_NOTE_CANDIDATES = 50

export interface VectorizeBindingVector {
	id: string
	values: number[]
	namespace: string
	metadata: Record<string, string | number | boolean>
}

export interface VectorizeBindingMatch {
	id: string
	score: number
	metadata?: Record<string, unknown>
}

export interface CloudflareVectorizeBinding {
	upsert(vectors: VectorizeBindingVector[]): Promise<unknown>
	deleteByIds(ids: string[]): Promise<unknown>
	query(
		vector: number[],
		options?: {
			topK?: number
			namespace?: string
			returnValues?: boolean
			returnMetadata?: boolean | 'none' | 'indexed' | 'all'
		},
	): Promise<{ matches: VectorizeBindingMatch[] }>
}

export class VectorizeAdapterError extends Error {
	readonly code: string
	readonly retryable: boolean

	constructor(code: string, retryable = true) {
		super(code)
		this.name = 'VectorizeAdapterError'
		this.code = code
		this.retryable = retryable
	}
}

function isCloudflareVectorizeBinding(value: unknown): value is CloudflareVectorizeBinding {
	if (!value || typeof value !== 'object') return false
	const candidate = value as Record<string, unknown>
	return (
		typeof candidate.upsert === 'function' &&
		typeof candidate.deleteByIds === 'function' &&
		typeof candidate.query === 'function'
	)
}

function embeddingRuntimeConfig(): {
	vectorStore?: unknown
	vectorizeBinding?: unknown
} | null {
	try {
		return useRuntimeConfig().embedding
	} catch {
		return null
	}
}

export function isVectorizeVectorStore(): boolean {
	return embeddingRuntimeConfig()?.vectorStore === 'vectorize'
}

export function vectorizeBindingName(): string {
	const configured = embeddingRuntimeConfig()?.vectorizeBinding
	return typeof configured === 'string' && configured.trim()
		? configured.trim()
		: DEFAULT_VECTORIZE_BINDING
}

async function cloudflareBindings(): Promise<Record<string, unknown> | null> {
	try {
		const specifier = 'cloudflare:workers'
		const module = (await import(/* @vite-ignore */ specifier)) as { env?: unknown }
		if (module.env && typeof module.env === 'object') {
			return module.env as Record<string, unknown>
		}
	} catch {}
	return null
}

export async function getCloudflareVectorizeBinding(): Promise<CloudflareVectorizeBinding | null> {
	if (!isVectorizeVectorStore()) return null
	const bindings = await cloudflareBindings()
	if (!bindings) return null
	const binding = bindings[vectorizeBindingName()]
	return isCloudflareVectorizeBinding(binding) ? binding : null
}

export function noteUserNamespace(userId: string): string {
	return `user:${userId}`
}

export function noteChunkVectorId(input: {
	noteId: string
	generation: number
	chunkIndex: number
	stateCreatedAt: Date
}): string {
	const digest = createHash('sha256')
		.update(
			`${VECTOR_ID_VERSION}\0${input.noteId}\0${input.generation}\0${input.chunkIndex}\0${input.stateCreatedAt.getTime()}`,
		)
		.digest('hex')
		.slice(0, 48)
	return `ncv${VECTOR_ID_VERSION}_${digest}`
}

export function noteChunkVectorMetadata(input: {
	noteId: string
	generation: number
	chunkIndex: number
}): Record<string, string | number | boolean> {
	return {
		version: VECTOR_METADATA_VERSION,
		noteId: input.noteId,
		generation: input.generation,
		chunkIndex: input.chunkIndex,
	}
}

export function parseNoteChunkVectorMetadata(
	metadata: Record<string, unknown> | undefined,
): { noteId: string; generation: number; chunkIndex: number } | null {
	if (!metadata || metadata.version !== VECTOR_METADATA_VERSION) return null
	if (typeof metadata.noteId !== 'string' || !metadata.noteId || metadata.noteId.length > 64) return null
	const generation = metadata.generation
	const chunkIndex = metadata.chunkIndex
	if (
		typeof generation !== 'number' ||
		!Number.isInteger(generation) ||
		generation <= 0 ||
		typeof chunkIndex !== 'number' ||
		!Number.isInteger(chunkIndex) ||
		chunkIndex < 0
	) {
		return null
	}
	return { noteId: metadata.noteId, generation, chunkIndex }
}

export function noteChunkVectorEntries(input: {
	noteId: string
	userId: string
	generation: number
	stateCreatedAt: Date
	chunks: { chunkIndex: number; embedding: Buffer }[]
}): VectorizeBindingVector[] {
	const namespace = noteUserNamespace(input.userId)
	return input.chunks.map((chunk) => ({
		id: noteChunkVectorId({
			noteId: input.noteId,
			generation: input.generation,
			chunkIndex: chunk.chunkIndex,
			stateCreatedAt: input.stateCreatedAt,
		}),
		values: blobToFloat32(chunk.embedding),
		namespace,
		metadata: noteChunkVectorMetadata({
			noteId: input.noteId,
			generation: input.generation,
			chunkIndex: chunk.chunkIndex,
		}),
	}))
}

function vectorizeRequestError(error: unknown, code: string): VectorizeAdapterError {
	if (error instanceof VectorizeAdapterError) return error
	return new VectorizeAdapterError(code, true)
}

function validVector(vector: number[]): boolean {
	return (
		vector.length > 0 &&
		vector.length <= MAX_VECTORIZE_DIMENSIONS &&
		vector.every((value) => Number.isFinite(value))
	)
}

export async function upsertNoteChunkVectors(
	binding: CloudflareVectorizeBinding,
	vectors: VectorizeBindingVector[],
): Promise<void> {
	for (const vector of vectors) {
		if (!validVector(vector.values)) {
			throw new VectorizeAdapterError('invalid_vector_dimensions', false)
		}
	}
	for (let start = 0; start < vectors.length; start += VECTORIZE_ID_BATCH) {
		try {
			await binding.upsert(vectors.slice(start, start + VECTORIZE_ID_BATCH))
		} catch (error) {
			throw vectorizeRequestError(error, 'vectorize_upsert_failed')
		}
	}
}

export async function deleteNoteVectorIds(
	binding: CloudflareVectorizeBinding,
	ids: string[],
): Promise<void> {
	const unique = [...new Set(ids)]
	for (let start = 0; start < unique.length; start += VECTORIZE_ID_BATCH) {
		try {
			await binding.deleteByIds(unique.slice(start, start + VECTORIZE_ID_BATCH))
		} catch (error) {
			throw vectorizeRequestError(error, 'vectorize_delete_failed')
		}
	}
}

export async function queryVectorizeNamespace(
	binding: CloudflareVectorizeBinding,
	vector: number[],
	namespace: string,
	topK: number,
): Promise<VectorizeBindingMatch[]> {
	if (!validVector(vector)) {
		throw new VectorizeAdapterError('invalid_query_vector', false)
	}
	let result: Awaited<ReturnType<CloudflareVectorizeBinding['query']>>
	try {
		result = await binding.query(vector, {
			topK: Math.min(topK, VECTOR_CHUNK_CANDIDATES),
			namespace,
			returnValues: false,
			returnMetadata: 'all',
		})
	} catch (error) {
		throw vectorizeRequestError(error, 'vectorize_query_failed')
	}
	if (!result || !Array.isArray(result.matches)) {
		throw new VectorizeAdapterError('bad_response', false)
	}
	return result.matches
}

export async function vectorizeIndexNoteIds(options: {
	userId: string
	model: string
	queryVector: number[]
	filter: SQL
	binding?: CloudflareVectorizeBinding | null
}): Promise<string[] | null> {
	if (!validVector(options.queryVector)) return null
	const dimensions = options.queryVector.length
	const binding =
		options.binding === undefined
			? await getCloudflareVectorizeBinding()
			: options.binding
	if (!binding) return null

	try {
		const matches = await queryVectorizeNamespace(
			binding,
			options.queryVector,
			noteUserNamespace(options.userId),
			VECTOR_CHUNK_CANDIDATES,
		)
		if (!matches.length) return []

		const candidateScores = new Map<string, number>()
		for (const match of matches) {
			const metadata = parseNoteChunkVectorMetadata(match.metadata)
			if (!metadata || !Number.isFinite(match.score)) continue
			const current = candidateScores.get(metadata.noteId)
			if (current === undefined || match.score > current) {
				candidateScores.set(metadata.noteId, match.score)
			}
		}
		const candidateIds = [...candidateScores.entries()]
			.sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
			.slice(0, RECHECK_NOTE_CANDIDATES)
			.map(([noteId]) => noteId)
		if (!candidateIds.length) return []

		const allowed = new Map<string, { activeGeneration: number; createdAt: Date }>()
		for (let start = 0; start < candidateIds.length; start += RECHECK_CHUNK) {
			const rows = await db
				.select({
					noteId: noteEmbeddingState.noteId,
					activeGeneration: noteEmbeddingState.activeGeneration,
					createdAt: noteEmbeddingState.createdAt,
				})
				.from(noteEmbeddingState)
				.innerJoin(notes, eq(notes.id, noteEmbeddingState.noteId))
				.innerJoin(user, eq(user.id, notes.userId))
				.where(
					and(
						inArray(
							noteEmbeddingState.noteId,
							candidateIds.slice(start, start + RECHECK_CHUNK),
						),
						eq(noteEmbeddingState.userId, options.userId),
						eq(notes.userId, options.userId),
						eq(noteEmbeddingState.status, embeddingState.indexed),
						gt(noteEmbeddingState.activeGeneration, 0),
						eq(noteEmbeddingState.model, options.model),
						eq(noteEmbeddingState.dimensions, dimensions),
						eq(noteEmbeddingState.chunkerVersion, CHUNKER_VERSION),
						options.filter,
					),
				)
			for (const row of rows) {
				allowed.set(row.noteId, {
					activeGeneration: row.activeGeneration,
					createdAt: row.createdAt,
				})
			}
		}

		const noteScores = new Map<string, number>()
		for (const match of matches) {
			const metadata = parseNoteChunkVectorMetadata(match.metadata)
			if (!metadata || !Number.isFinite(match.score)) continue
			const state = allowed.get(metadata.noteId)
			if (!state || state.activeGeneration !== metadata.generation) continue
			const expectedId = noteChunkVectorId({
				noteId: metadata.noteId,
				generation: metadata.generation,
				chunkIndex: metadata.chunkIndex,
				stateCreatedAt: state.createdAt,
			})
			if (expectedId !== match.id) continue
			const current = noteScores.get(metadata.noteId)
			if (current === undefined || match.score > current) {
				noteScores.set(metadata.noteId, match.score)
			}
		}

		return [...noteScores.entries()]
			.sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
			.slice(0, SEMANTIC_NOTE_CANDIDATES)
			.map(([noteId]) => noteId)
	} catch {
		return null
	}
}

export async function collectNoteVectorizeIds(noteId: string): Promise<string[]> {
	if (!isVectorizeVectorStore()) return []
	try {
		const rows = await db
			.select({
				generation: noteChunks.generation,
				chunkIndex: noteChunks.chunkIndex,
				createdAt: noteEmbeddingState.createdAt,
			})
			.from(noteChunks)
			.innerJoin(noteEmbeddingState, eq(noteEmbeddingState.noteId, noteChunks.noteId))
			.where(eq(noteChunks.noteId, noteId))
		return rows.map((row) =>
			noteChunkVectorId({
				noteId,
				generation: row.generation,
				chunkIndex: row.chunkIndex,
				stateCreatedAt: row.createdAt,
			}),
		)
	} catch {
		return []
	}
}

export async function collectUserVectorizeIds(userId: string): Promise<string[]> {
	if (!isVectorizeVectorStore()) return []
	try {
		const rows = await db
			.select({
				noteId: noteChunks.noteId,
				generation: noteChunks.generation,
				chunkIndex: noteChunks.chunkIndex,
				createdAt: noteEmbeddingState.createdAt,
			})
			.from(noteChunks)
			.innerJoin(
				noteEmbeddingState,
				and(
					eq(noteEmbeddingState.noteId, noteChunks.noteId),
					eq(noteEmbeddingState.userId, userId),
				),
			)
			.where(eq(noteEmbeddingState.userId, userId))
		return rows.map((row) =>
			noteChunkVectorId({
				noteId: row.noteId,
				generation: row.generation,
				chunkIndex: row.chunkIndex,
				stateCreatedAt: row.createdAt,
			}),
		)
	} catch {
		return []
	}
}

export async function deleteVectorizeIdsBestEffort(ids: string[]): Promise<void> {
	if (!ids.length || !isVectorizeVectorStore()) return
	try {
		const binding = await getCloudflareVectorizeBinding()
		if (binding) await deleteNoteVectorIds(binding, ids)
	} catch {}
}
