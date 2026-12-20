import type { BatchItem } from 'drizzle-orm/batch'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { CHUNKER_VERSION } from './embedding-chunk'
import { noteChunks, noteEmbeddingState, notes } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { embeddingState } from '#shared/types/embedding'

export function float32Blob(vector: number[]): Buffer {
	const buffer = Buffer.alloc(vector.length * 4)
	for (let index = 0; index < vector.length; index += 1) {
		buffer.writeFloatLE(vector[index]!, index * 4)
	}
	return buffer
}

export function blobToFloat32(buffer: Buffer): number[] {
	return Array.from({ length: buffer.length / 4 }, (_, index) => buffer.readFloatLE(index * 4))
}

export function noteIndexUpsertStatement(
	noteId: string,
	userId: string,
	contentHash: string,
): BatchItem<'sqlite'> {
	const now = new Date()
	return db
		.insert(noteEmbeddingState)
		.values({
			noteId,
			userId,
			contentHash,
			status: embeddingState.pending,
			chunkerVersion: CHUNKER_VERSION,
			createdAt: now,
			updatedAt: now,
		})
		.onConflictDoUpdate({
			target: noteEmbeddingState.noteId,
			set: {
				contentHash,
				status: embeddingState.pending,
				attempts: 0,
				nextRetryAt: null,
				lastErrorCode: null,
				processingAt: null,
				claimToken: null,
				updatedAt: now,
			},
		})
}

export function noteStaleChunksDelete(noteId: string) {
	return db
		.delete(noteChunks)
		.where(
			and(
				eq(noteChunks.noteId, noteId),
				sql`${noteChunks.generation} <> coalesce((select ${noteEmbeddingState.activeGeneration} from ${noteEmbeddingState} where ${noteEmbeddingState.noteId} = ${noteId}), 0)`,
			),
		)
}

export function noteClaimRemovalStatements(
	noteId: string,
	claimToken: string,
): [BatchItem<'sqlite'>, BatchItem<'sqlite'>] {
	const owned = db
		.select({ noteId: noteEmbeddingState.noteId })
		.from(noteEmbeddingState)
		.where(
			and(eq(noteEmbeddingState.noteId, noteId), eq(noteEmbeddingState.claimToken, claimToken)),
		)
	return [
		db.delete(noteChunks).where(inArray(noteChunks.noteId, owned)),
		db
			.delete(noteEmbeddingState)
			.where(
				and(eq(noteEmbeddingState.noteId, noteId), eq(noteEmbeddingState.claimToken, claimToken)),
			),
	]
}

export function noteIndexRemovalStatements(
	noteId: string,
): [BatchItem<'sqlite'>, BatchItem<'sqlite'>] {
	return [
		db.delete(noteChunks).where(eq(noteChunks.noteId, noteId)),
		db.delete(noteEmbeddingState).where(eq(noteEmbeddingState.noteId, noteId)),
	]
}

export function userIndexRemovalStatements(
	userId: string,
): [BatchItem<'sqlite'>, BatchItem<'sqlite'>] {
	const noteIds = db.select({ id: notes.id }).from(notes).where(eq(notes.userId, userId))
	return [
		db.delete(noteChunks).where(inArray(noteChunks.noteId, noteIds)),
		db.delete(noteEmbeddingState).where(eq(noteEmbeddingState.userId, userId)),
	]
}
