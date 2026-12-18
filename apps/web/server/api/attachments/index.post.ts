import {
	defineEventHandler,
	readValidatedBody,
	setResponseStatus,
	useRuntimeConfig,
} from 'nuxt/server'
import { createAttachment } from '#server/services/attachments/attachment-create'
import { createAttachmentBodySchema } from '#server/utils/request-schemas'
import { requireAuth } from '#server/utils/session'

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
	const user = await requireAuth(event, { attachments: ['write'] })
	const body = await readValidatedBody(event, createAttachmentBodySchema)
	const result = await createAttachment(user.id, body, useRuntimeConfig().s3)

	setResponseStatus(event, 201)
	return result
})
