import { createError, defineEventHandler, getRouterParam } from 'nuxt/server'
import { getNote } from '#server/services/notes/note-read'
import { requireAuth } from '#server/utils/session'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Notes'],
		description:
			'Fetches one note. Owners always see their note. Others only see non-archived public or protected notes; private notes and missing/foreign notes all return the same 404.',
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
				description: 'The note.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Note' } } },
			},
			401: {
				description: 'Sign-in is required.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
			404: {
				description: 'The note is missing or not visible to you.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
		},
	},
})

export default defineEventHandler(async (event) => {
	const user = await requireAuth(event, { general: ['read'] })
	const id = getRouterParam(event, 'id')
	if (!id) throw createError({ status: 404, statusText: 'Note not found' })

	return getNote(id, user.id)
})
