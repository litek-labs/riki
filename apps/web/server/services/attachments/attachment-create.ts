import type { ObjectStorageConfig } from '#server/types/storage'
import type { NoteAttachment } from '#shared/types/attachment'
import { attachments } from '#server/db/schemas'
import { attachmentColumns } from '#server/utils/attachments/attachment-repository'
import { db } from '#server/utils/db'
import { createObjectUpload, requireObjectStorageConfig } from '#server/utils/storage'

export async function createAttachment(
	userId: string,
	body: Pick<NoteAttachment, 'filename' | 'contentType' | 'size'>,
	storage: ObjectStorageConfig,
) {
	const config = requireObjectStorageConfig(storage)
	const upload = await createObjectUpload(config, userId, body.contentType, body.filename, 'file')
	const [attachment] = await db
		.insert(attachments)
		.values({
			userId,
			filename: body.filename,
			contentType: body.contentType,
			size: body.size,
			storageKey: upload.key,
			url: upload.url,
		})
		.returning(attachmentColumns)
	return { uploadUrl: upload.uploadUrl, attachment }
}
