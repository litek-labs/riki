import type { ObjectStorageConfig } from '#server/types/storage'
import { and, eq } from 'drizzle-orm'
import { attachments, noteTags, notes } from '#server/db/schemas'
import {
	attachmentStorageKeysForNote,
	deleteStoredObjects,
} from '#server/utils/attachments/attachment-repository'
import { db } from '#server/utils/db'
import { noteIndexRemovalStatements } from '#server/utils/notes/embeddings/embedding-index-store'
import {
	collectNoteVectorizeIds,
	deleteVectorizeIdsBestEffort,
} from '#server/utils/notes/embeddings/embedding-vectorize'
import { findOwnedNote } from '#server/utils/notes/note-repository'
import { requireObjectStorageConfig } from '#server/utils/storage'

export async function deleteNote(id: string, userId: string, storage: ObjectStorageConfig) {
	await findOwnedNote(id, userId, true)

	const storageKeys = await attachmentStorageKeysForNote(id)
	const vectorIds = await collectNoteVectorizeIds(id)
	const statements = [
		...noteIndexRemovalStatements(id),
		db.delete(noteTags).where(eq(noteTags.noteId, id)),
		db.delete(attachments).where(eq(attachments.noteId, id)),
		db.delete(notes).where(and(eq(notes.id, id), eq(notes.userId, userId))),
	]
	const [first, ...rest] = statements
	await db.batch([first!, ...rest])
	await deleteVectorizeIdsBestEffort(vectorIds)

	await deleteStoredObjects(requireObjectStorageConfig(storage), storageKeys)
	return { id }
}
