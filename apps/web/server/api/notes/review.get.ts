import { defineEventHandler, getValidatedQuery } from 'nuxt/server'
import { z } from 'zod'
import { reviewNotes } from '#server/services/notes/note-review'
import { requireAuth } from '#server/utils/session'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Notes'],
		description:
			'Returns a random sample of your own non-archived notes (normal, later, pinned), suitable for a daily review.',
		parameters: [
			{
				name: 'limit',
				in: 'query',
				schema: { type: 'integer', minimum: 1, maximum: 24, default: 12 },
				description: 'Number of notes to return.',
			},
		],
		responses: {
			200: {
				description: 'Random notes for review.',
				content: {
					'application/json': { schema: { $ref: '#/components/schemas/ListNotesResponse' } },
				},
			},
			400: {
				description: 'The query failed validation.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
			401: {
				description: 'Sign-in is required.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
		},
	},
})

export default defineEventHandler(async (event) => {
	const user = await requireAuth(event, { general: ['read'] })
	const query = await getValidatedQuery(
		event,
		z.object({
			limit: z.coerce.number().int().min(1).max(24).default(12),
		}),
	)

	return reviewNotes(user.id, query.limit)
})
