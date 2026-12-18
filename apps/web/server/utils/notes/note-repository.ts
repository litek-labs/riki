import type { NoteAttachment } from '#shared/types/attachment'
import type { NoteListItem, NoteReferences } from '#shared/types/note'
import { and, eq } from 'drizzle-orm'
import { createError } from 'nuxt/server'
import { referencesForNotes } from './note-references'
import { tagIdsForNote, tagIdsForNotes } from './note-tags'
import { notes, spaces } from '#server/db/schemas'
import {
	attachmentsForNote,
	attachmentsForNotes,
} from '#server/utils/attachments/attachment-repository'
import { db } from '#server/utils/db'

type NoteRow = typeof notes.$inferSelect

export async function assertOwnedSpace(userId: string, spaceId: string) {
	const [owned] = await db
		.select({ id: spaces.id })
		.from(spaces)
		.where(and(eq(spaces.id, spaceId), eq(spaces.userId, userId)))
		.limit(1)
	if (!owned) throw createError({ status: 404, statusText: 'Space not found' })
}

export function findOwnedNote(id: string, userId: string): Promise<NoteRow | null>
export function findOwnedNote(id: string, userId: string, required: true): Promise<NoteRow>
export async function findOwnedNote(id: string, userId: string, required = false) {
	const [note] = await db
		.select()
		.from(notes)
		.where(and(eq(notes.id, id), eq(notes.userId, userId)))
		.limit(1)
	if (required && !note) throw createError({ status: 404, statusText: 'Note not found' })
	return note ?? null
}

export async function noteWithRelations(
	note: NoteRow,
	userId: string | null,
	relations: {
		tagIds?: string[]
		attachments?: NoteAttachment[]
		references?: NoteReferences
	} = {},
): Promise<NoteListItem> {
	const references = relations.references ??
		(await referencesForNotes([note.id], userId)).get(note.id) ?? {
			outgoing: [],
			incoming: [],
		}
	return {
		...note,
		tagIds: relations.tagIds ?? (await tagIdsForNote(note.id)),
		attachments: relations.attachments ?? (await attachmentsForNote(note.id)),
		references,
	}
}

export async function notesWithRelations(
	rows: NoteRow[],
	userId: string | null,
): Promise<NoteListItem[]> {
	const [tagIdsByNote, attachmentsByNote, referencesByNote] = await Promise.all([
		tagIdsForNotes(rows.map((row) => row.id)),
		attachmentsForNotes(rows.map((row) => row.id)),
		referencesForNotes(
			rows.map((row) => row.id),
			userId,
		),
	])
	return rows.map((row) => ({
		...row,
		tagIds: tagIdsByNote.get(row.id) ?? [],
		attachments: attachmentsByNote.get(row.id) ?? [],
		references: referencesByNote.get(row.id) ?? { outgoing: [], incoming: [] },
	}))
}
