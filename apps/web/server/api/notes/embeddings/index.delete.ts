import { defineEventHandler } from 'nuxt/server'
import { deleteUserIndex } from '#server/services/notes/embeddings/embedding-maintenance'
import { requireAuth } from '#server/utils/session'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }, { cookieAuth: [] }],
		tags: ['Notes'],
		description:
			'Deletes the caller’s whole note index: chunks, vectors and task records. Notes and runtime config are untouched. Idempotent. Returns 409 while a rebuild or another deletion is active.',
		responses: {
			200: {
				description: 'The index was deleted.',
				content: {
					'application/json': {
						schema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
					},
				},
			},
			401: {
				description: 'Sign-in is required.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
			409: {
				description: 'Index maintenance is in progress.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
		},
	},
})

export default defineEventHandler(async (event) => {
	const user = await requireAuth(event, { general: ['delete'] })
	return deleteUserIndex(user.id)
})
