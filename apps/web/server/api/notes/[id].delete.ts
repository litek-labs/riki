import { createError, defineEventHandler, getRouterParam, useRuntimeConfig } from 'nuxt/server'
import { deleteNote } from '#server/services/notes/note-delete'
import { requireAuth } from '#server/utils/session'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Notes'],
		description:
			'Permanently deletes a note you own, along with its tag links. This is not idempotent: a second call returns 404.',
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
				description: 'The note was deleted.',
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
				description: 'The note is missing or not yours.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
		},
	},
})

export default defineEventHandler(async (event) => {
	const user = await requireAuth(event, { general: ['delete'] })

	const id = getRouterParam(event, 'id')
	if (!id) throw createError({ status: 400, statusText: 'Validation failed' })

	return deleteNote(id, user.id, useRuntimeConfig().s3)
})
