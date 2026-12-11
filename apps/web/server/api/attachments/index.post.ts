import { attachments } from '#server/db/schemas'
import { attachmentColumns } from '#server/utils/attachments'
import { db } from '#server/utils/db'
import { createAttachmentBodySchema } from '#server/utils/request-schemas'
import { requireApiKey } from '#server/utils/session'
import { createObjectUpload, isObjectStorageConfigured } from '#server/utils/storage'
import { readBodyZod } from '#server/utils/validation'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Attachments'],
		description:
			'Creates an attachment record and signs a direct S3 PUT upload. The client uploads the bytes itself with the returned uploadUrl, then attaches the attachment to a note by sending its id in the note body.',
		requestBody: {
			required: true,
			content: {
				'application/json': {
					schema: { $ref: '#/components/schemas/CreateAttachmentRequest' },
				},
			},
		},
		responses: {
			201: {
				description: 'Attachment record and presigned upload target.',
				content: {
					'application/json': {
						schema: { $ref: '#/components/schemas/AttachmentUpload' },
					},
				},
			},
			400: {
				description: 'The body failed validation.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
			401: {
				description: 'Sign-in is required.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
			500: {
				description: 'Object storage is not configured on the server.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
		},
	},
})

export default defineEventHandler(async (event) => {
	const user = await requireApiKey(event, { attachments: ['write'] })
	const body = await readBodyZod(event, createAttachmentBodySchema)
	const config = useRuntimeConfig(event).s3
	if (!isObjectStorageConfigured(config)) {
		throw createError({ statusCode: 500, statusMessage: 'Object storage is not configured' })
	}

	const upload = await createObjectUpload(config, user.id, body.contentType, body.filename, 'file')
	const [attachment] = await db
		.insert(attachments)
		.values({
			userId: user.id,
			filename: body.filename,
			contentType: body.contentType,
			size: body.size,
			storageKey: upload.key,
			url: upload.url,
		})
		.returning(attachmentColumns)

	setResponseStatus(event, 201)
	return { uploadUrl: upload.uploadUrl, attachment }
})
