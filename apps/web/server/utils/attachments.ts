import type { ObjectStorageConfig } from '#server/utils/storage'
import type { NoteAttachment } from '#shared/types/attachment'
import type { BatchItem } from 'drizzle-orm/batch'
import { and, asc, eq, getColumns, inArray, isNull } from 'drizzle-orm'
import { attachments } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { deleteObject, requireObjectStorageConfig } from '#server/utils/storage'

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

async function assertOwnedAttachable(userId: string, attachmentIds: string[], noteId?: string) {
	const rows = await db
		.select({ id: attachments.id, noteId: attachments.noteId })
		.from(attachments)
		.where(and(eq(attachments.userId, userId), inArray(attachments.id, attachmentIds)))
	if (
		rows.length !== attachmentIds.length ||
		rows.some((row) => row.noteId !== null && row.noteId !== noteId)
	) {
		throw createError({ statusCode: 404, statusMessage: 'Attachment not found' })
	}
}

export async function assertAttachable(
	userId: string,
	attachmentIds: string[],
	noteId?: string,
): Promise<string[]> {
	const ids = [...new Set(attachmentIds)]
	if (ids.length) await assertOwnedAttachable(userId, ids, noteId)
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
		.where(
			and(
				eq(attachments.userId, userId),
				inArray(attachments.id, attachmentIds),
				isNull(attachments.noteId),
			),
		)
}

export interface NoteAttachmentSyncPlan {
	statements: BatchItem<'sqlite'>[]
	removed: { id: string; storageKey: string }[]
}

export async function planNoteAttachmentSync(
	noteId: string,
	userId: string,
	attachmentIds: string[],
	storage: ObjectStorageConfig,
): Promise<NoteAttachmentSyncPlan> {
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
	if (added.length) await assertOwnedAttachable(userId, added)

	const statements: BatchItem<'sqlite'>[] = []
	if (added.length) statements.push(attachAttachments(noteId, userId, added))
	if (removed.length) {
		statements.push(
			db.delete(attachments).where(
				and(
					eq(attachments.userId, userId),
					inArray(
						attachments.id,
						removed.map((row) => row.id),
					),
				),
			),
		)
	}
	return { statements, removed }
}
