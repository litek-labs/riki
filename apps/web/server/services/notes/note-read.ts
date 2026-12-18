import { and, eq, getColumns } from 'drizzle-orm'
import { createError } from 'nuxt/server'
import { notes, user } from '#server/db/schemas'
import { attachmentsForNote } from '#server/utils/attachments/attachment-repository'
import { db } from '#server/utils/db'
import { readableNoteCondition } from '#server/utils/notes/note-access'
import { referencesForNotes } from '#server/utils/notes/note-references'
import { cleanText } from '#shared/utils/link-preview'

export async function getNote(id: string, userId: string) {
	const [note] = await db
		.select(getColumns(notes))
		.from(notes)
		.innerJoin(user, eq(user.id, notes.userId))
		.where(
			and(
				eq(notes.id, id),
				readableNoteCondition(userId, { includeOthers: true, excludeArchivedOthers: true }),
				eq(user.banned, false),
			),
		)
		.limit(1)
	if (!note) throw createError({ status: 404, statusText: 'Note not found' })

	const [attachments, referencesByNote] = await Promise.all([
		attachmentsForNote(note.id),
		referencesForNotes([note.id], userId),
	])
	return {
		...note,
		attachments,
		references: referencesByNote.get(note.id) ?? { outgoing: [], incoming: [] },
	}
}

export async function getNotePreview(id: string, userId: string | null) {
	const [note] = await db
		.select(getColumns(notes))
		.from(notes)
		.innerJoin(user, eq(user.id, notes.userId))
		.where(
			and(
				eq(notes.id, id),
				readableNoteCondition(userId, { includeOthers: true, excludeArchivedOthers: true }),
				eq(user.banned, false),
			),
		)
		.limit(1)
	if (!note) throw createError({ status: 404, statusText: 'Note not found' })

	return {
		id: note.id,
		excerpt: cleanText(note.content, 200) ?? '',
		userId: note.userId,
		spaceId: note.spaceId,
		visibility: note.visibility,
		status: note.status,
		updatedAt: note.updatedAt,
	}
}
