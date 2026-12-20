import { createError, defineEventHandler, getRouterParam } from 'nuxt/server'
import { getNotePreview } from '#server/services/notes/note-read'
import { getOptionalUser } from '#server/utils/session'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }, {}],
		tags: ['Notes'],
		description:
			'Returns a compact preview of one note for an internal reference. Missing and unreadable notes both return 404.',
		parameters: [
			{
				name: 'id',
				in: 'path',
				required: true,
				schema: { type: 'string' },
				description: 'Note id.',
			},
		],
		responses: {
			200: {
				description: 'The note preview.',
				content: {
					'application/json': {
						schema: {
							type: 'object',
							required: ['id', 'excerpt', 'userId', 'spaceId', 'visibility', 'status', 'updatedAt'],
							properties: {
								id: { type: 'string' },
								excerpt: { type: 'string' },
								userId: { type: 'string' },
								spaceId: { type: ['string', 'null'] },
								visibility: {
									type: 'string',
									enum: ['private', 'protected', 'public'],
								},
								status: {
									type: 'string',
									enum: ['normal', 'later', 'pinned', 'archived'],
								},
								updatedAt: { type: 'string', format: 'date-time' },
							},
						},
					},
				},
			},
			404: {
				description: 'The note is missing or not visible to you.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
		},
	},
})

export default defineEventHandler(async (event) => {
	const user = await getOptionalUser(event, { general: ['read'] })
	const id = getRouterParam(event, 'id')
	if (!id) throw createError({ status: 404, statusText: 'Note not found' })

	return getNotePreview(id, user?.id ?? null)
})
