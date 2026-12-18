import type { NoteAttachment } from '#shared/types/attachment'
import { and, asc, desc, eq, getColumns } from 'drizzle-orm'
import { attachments, noteTags, notes, tags } from '#server/db/schemas'
import { attachmentColumns } from '#server/utils/attachments/attachment-repository'
import { db } from '#server/utils/db'

export async function exportNotes(userId: string) {
	const [rows, tagRows, attachmentRows] = await Promise.all([
		db
			.select({ ...getColumns(notes) })
			.from(notes)
			.where(eq(notes.userId, userId))
			.orderBy(desc(notes.createdAt), desc(notes.id)),
		db
			.select({ noteId: noteTags.noteId, name: tags.name })
			.from(noteTags)
			.innerJoin(tags, eq(tags.id, noteTags.tagId))
			.innerJoin(notes, eq(notes.id, noteTags.noteId))
			.where(and(eq(notes.userId, userId), eq(tags.userId, userId)))
			.orderBy(asc(tags.name)),
		db
			.select(attachmentColumns)
			.from(attachments)
			.innerJoin(notes, eq(notes.id, attachments.noteId))
			.where(and(eq(notes.userId, userId), eq(attachments.userId, userId)))
			.orderBy(asc(attachments.createdAt)),
	])

	const tagsByNote = new Map<string, string[]>()
	for (const row of tagRows) {
		const list = tagsByNote.get(row.noteId)
		if (list) list.push(row.name)
		else tagsByNote.set(row.noteId, [row.name])
	}

	const attachmentsByNote = new Map<string, NoteAttachment[]>()
	for (const row of attachmentRows) {
		if (!row.noteId) continue
		const list = attachmentsByNote.get(row.noteId)
		if (list) list.push(row)
		else attachmentsByNote.set(row.noteId, [row])
	}

	return rows.map((row) => ({
		id: row.id,
		content: row.content,
		linkPreviews: row.linkPreviews,
		tags: tagsByNote.get(row.id) ?? [],
		attachments: attachmentsByNote.get(row.id) ?? [],
		spaceId: row.spaceId,
		visibility: row.visibility,
		status: row.status,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
	}))
}
