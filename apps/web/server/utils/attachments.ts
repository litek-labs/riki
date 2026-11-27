import type { ObjectStorageConfig } from '#server/utils/storage'
import type { NoteAttachment } from '#shared/types/attachment'
import { attachments } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { deleteObject, requireObjectStorageConfig } from '#server/utils/storage'
import { and, asc, eq, getColumns, inArray } from 'drizzle-orm'

const { storageKey: _storageKey, ...columns } = getColumns(attachments)
export const attachmentColumns = columns

export async function attachmentsForNote(noteId: string): Promise<NoteAttachment[]> {
	return db
		.select(attachmentColumns)
		.from(attachments)
		.where(eq(attachments.noteId, noteId))
		.orderBy(asc(attachments.createdAt))
}

export async function attachmentsForNotes(
	noteIds: string[],
): Promise<Map<string, NoteAttachment[]>> {
	if (!noteIds.length) return new Map()
	const rows = await db
		.select(attachmentColumns)
		.from(attachments)
		.where(inArray(attachments.noteId, noteIds))
		.orderBy(asc(attachments.createdAt))
	const byNote = new Map<string, NoteAttachment[]>()
	for (const row of rows) {
		if (!row.noteId) continue
		const list = byNote.get(row.noteId)
		if (list) list.push(row)
		else byNote.set(row.noteId, [row])
	}
	return byNote
}

export async function attachmentStorageKeysForNote(noteId: string) {
	return db
		.select({ id: attachments.id, storageKey: attachments.storageKey })
		.from(attachments)
		.where(eq(attachments.noteId, noteId))
}

async function assertOwnedUnattached(userId: string, attachmentIds: string[]) {
	const rows = await db
		.select({ id: attachments.id, noteId: attachments.noteId })
		.from(attachments)
		.where(and(eq(attachments.userId, userId), inArray(attachments.id, attachmentIds)))
	if (rows.length !== attachmentIds.length || rows.some((row) => row.noteId !== null)) {
		throw createError({ statusCode: 404, statusMessage: 'Attachment not found' })
	}
}

export async function assertAttachable(userId: string, attachmentIds: string[]): Promise<string[]> {
	const ids = [...new Set(attachmentIds)]
	if (ids.length) await assertOwnedUnattached(userId, ids)
	return ids
}

export async function deleteStoredObjects(
	config: ObjectStorageConfig,
	rows: { storageKey: string }[],
) {
	await Promise.allSettled(rows.map((row) => deleteObject(config, row.storageKey)))
}

export function attachAttachments(noteId: string, userId: string, attachmentIds: string[]) {
	return db
		.update(attachments)
		.set({ noteId })
		.where(and(eq(attachments.userId, userId), inArray(attachments.id, attachmentIds)))
}

export async function syncNoteAttachments(
	noteId: string,
	userId: string,
	attachmentIds: string[],
	storage: ObjectStorageConfig,
): Promise<NoteAttachment[]> {
	requireObjectStorageConfig(storage)
	const ids = [...new Set(attachmentIds)]
	const existing = await db
		.select({ id: attachments.id, storageKey: attachments.storageKey })
		.from(attachments)
		.where(and(eq(attachments.noteId, noteId), eq(attachments.userId, userId)))
	const existingIds = new Set(existing.map((row) => row.id))
	const wanted = new Set(ids)
	const removed = existing.filter((row) => !wanted.has(row.id))
	const added = ids.filter((id) => !existingIds.has(id))
	if (added.length) await assertOwnedUnattached(userId, added)

	const attachStatement = added.length ? attachAttachments(noteId, userId, added) : null
	const removeStatement = removed.length
		? db.delete(attachments).where(
				and(
					eq(attachments.userId, userId),
					inArray(
						attachments.id,
						removed.map((row) => row.id),
					),
				),
			)
		: null
	if (attachStatement && removeStatement) {
		await db.batch([attachStatement, removeStatement])
	} else if (attachStatement) {
		await db.batch([attachStatement])
	} else if (removeStatement) {
		await db.batch([removeStatement])
	}

	await deleteStoredObjects(storage, removed)
	return attachmentsForNote(noteId)
}
