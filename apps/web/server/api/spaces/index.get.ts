import { defineEventHandler } from 'nuxt/server'
import { listSpaces } from '#server/services/spaces/space-list'
import { requireAuth } from '#server/utils/session'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Spaces'],
		description:
			'Lists your spaces ordered by name. noteCount counts normal and pinned notes only.',
		responses: {
			200: {
				description: 'Your spaces.',
				content: {
					'application/json': {
						schema: { type: 'array', items: { $ref: '#/components/schemas/SpaceListItem' } },
					},
				},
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
	return listSpaces(user.id)
})
