import type { SQL } from 'drizzle-orm'
import { and, eq, getColumns } from 'drizzle-orm'
import { createError } from 'nuxt/server'
import { notes, user } from '#server/db/schemas'
import { attachmentsForNote } from '#server/utils/attachments/attachment-repository'
import { db } from '#server/utils/db'
import { readableNoteCondition } from '#server/utils/notes/note-access'
import { referencesForNotes } from '#server/utils/notes/note-references'
import { tagIdsForNote } from '#server/utils/notes/note-tags'
import { cleanText } from '#shared/utils/link-preview'

async function requireNoteRow(condition: SQL | undefined) {
	const [note] = await db
		.select(getColumns(notes))
		.from(notes)
		.innerJoin(user, eq(user.id, notes.userId))
		.where(condition)
		.limit(1)
	if (!note) throw createError({ status: 404, statusText: 'Note not found' })
	return note
}

export async function getNote(id: string, userId: string) {
	const note = await requireNoteRow(
		and(
			eq(notes.id, id),
			readableNoteCondition(userId, { includeOthers: true, excludeArchivedOthers: true }),
			eq(user.banned, false),
		),
	)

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

export async function getOwnedNote(id: string, userId: string) {
	const note = await requireNoteRow(
		and(eq(notes.id, id), eq(notes.userId, userId), eq(user.banned, false)),
	)

	const [attachments, tagIds] = await Promise.all([
		attachmentsForNote(note.id),
		tagIdsForNote(note.id),
	])
	return { ...note, attachments, tagIds }
}

export async function getNotePreview(id: string, userId: string | null) {
	const note = await requireNoteRow(
		and(
			eq(notes.id, id),
			readableNoteCondition(userId, { includeOthers: true, excludeArchivedOthers: true }),
			eq(user.banned, false),
		),
	)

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
