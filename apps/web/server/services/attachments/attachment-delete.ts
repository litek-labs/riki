import type { ObjectStorageConfig } from '#server/types/storage'
import { and, eq } from 'drizzle-orm'
import { createError } from 'nuxt/server'
import { attachments } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { deleteObject, isObjectStorageConfigured } from '#server/utils/storage'

export async function deleteAttachment(id: string, userId: string, storage: ObjectStorageConfig) {
	const [attachment] = await db
		.select({ id: attachments.id, storageKey: attachments.storageKey })
		.from(attachments)
		.where(and(eq(attachments.id, id), eq(attachments.userId, userId)))
		.limit(1)
	if (!attachment) throw createError({ status: 404, statusText: 'Attachment not found' })

	if (isObjectStorageConfigured(storage)) await deleteObject(storage, attachment.storageKey)
	await db.delete(attachments).where(and(eq(attachments.id, id), eq(attachments.userId, userId)))

	return { id }
}
