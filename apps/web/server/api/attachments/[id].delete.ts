import { and, eq } from 'drizzle-orm'
import { attachments } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { requireApiKey } from '#server/utils/session'
import { deleteObject, isObjectStorageConfigured } from '#server/utils/storage'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Attachments'],
		description: 'Deletes an attachment you own and its stored object.',
		parameters: [
			{
				name: 'id',
				in: 'path',
				required: true,
				schema: { type: 'string' },
				description: 'Attachment id.',
			},
		],
		responses: {
			200: {
				description: 'The attachment was deleted.',
				content: {
					'application/json': {
						schema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
					},
				},
			},
			400: {
				description: 'The id failed validation.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
			401: {
				description: 'Sign-in is required.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
			404: {
				description: 'The attachment is missing or not yours.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
		},
	},
})

export default defineEventHandler(async (event) => {
	const user = await requireApiKey(event, { attachments: ['delete'] })
	const id = getRouterParam(event, 'id')
	if (!id) throw createError({ statusCode: 400, statusMessage: 'Validation failed' })

	const [attachment] = await db
		.select({ id: attachments.id, storageKey: attachments.storageKey })
		.from(attachments)
		.where(and(eq(attachments.id, id), eq(attachments.userId, user.id)))
		.limit(1)
	if (!attachment) throw createError({ statusCode: 404, statusMessage: 'Attachment not found' })

	const config = useRuntimeConfig(event).s3
	if (isObjectStorageConfigured(config)) await deleteObject(config, attachment.storageKey)

	await db.delete(attachments).where(and(eq(attachments.id, id), eq(attachments.userId, user.id)))

	return { id }
})
