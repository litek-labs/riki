import type { NoteAttachment } from '#shared/types/attachment'
import type { NoteListItem } from '#shared/types/note'
import type { SQL } from 'drizzle-orm'
import { and, eq, ne, or } from 'drizzle-orm'
import { attachmentsForNote, attachmentsForNotes } from './attachments'
import { tagIdsForNote, tagIdsForNotes } from './note-tags'
import { notes, spaces } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { noteStatus, noteVisibility } from '#shared/types/note'

type NoteRow = typeof notes.$inferSelect

export async function assertOwnedSpace(userId: string, spaceId: string) {
	const [owned] = await db
		.select({ id: spaces.id })
		.from(spaces)
		.where(and(eq(spaces.id, spaceId), eq(spaces.userId, userId)))
		.limit(1)
	if (!owned) throw createError({ statusCode: 404, statusMessage: 'Space not found' })
}

export function findOwnedNote(id: string, userId: string): Promise<NoteRow | null>
export function findOwnedNote(id: string, userId: string, required: true): Promise<NoteRow>
export async function findOwnedNote(id: string, userId: string, required = false) {
	const [note] = await db
		.select()
		.from(notes)
		.where(and(eq(notes.id, id), eq(notes.userId, userId)))
		.limit(1)
	if (required && !note) throw createError({ statusCode: 404, statusMessage: 'Note not found' })
	return note ?? null
}

export function readableNoteCondition(
	viewerId: string | null,
	options: { includeOthers?: boolean; excludeArchivedOthers?: boolean } = {},
): SQL {
	const { includeOthers = false, excludeArchivedOthers = false } = options
	if (!viewerId) {
		const anon = eq(notes.visibility, noteVisibility.public)
		return excludeArchivedOthers ? and(anon, ne(notes.status, noteStatus.archived))! : anon
	}
	if (!includeOthers) return eq(notes.userId, viewerId)
	const others = [ne(notes.userId, viewerId), ne(notes.visibility, noteVisibility.private)]
	if (excludeArchivedOthers) others.push(ne(notes.status, noteStatus.archived))
	return or(eq(notes.userId, viewerId), and(...others)!)!
}

export async function noteWithRelations(
	note: NoteRow,
	relations: { tagIds?: string[]; attachments?: NoteAttachment[] } = {},
): Promise<NoteListItem> {
	return {
		...note,
		tagIds: relations.tagIds ?? (await tagIdsForNote(note.id)),
		attachments: relations.attachments ?? (await attachmentsForNote(note.id)),
	}
}

export async function notesWithRelations(rows: NoteRow[]): Promise<NoteListItem[]> {
	const [tagIdsByNote, attachmentsByNote] = await Promise.all([
		tagIdsForNotes(rows.map((row) => row.id)),
		attachmentsForNotes(rows.map((row) => row.id)),
	])
	return rows.map((row) => ({
		...row,
		tagIds: tagIdsByNote.get(row.id) ?? [],
		attachments: attachmentsByNote.get(row.id) ?? [],
	}))
}
