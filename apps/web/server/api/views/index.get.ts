import { defineEventHandler } from 'nuxt/server'
import { listViews } from '#server/services/views/view-list'
import { requireAuth } from '#server/utils/session'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Views'],
		description:
			'Lists your saved views in sidebar order. Filters are normalized before being returned.',
		responses: {
			200: {
				description: 'Your views.',
				content: {
					'application/json': {
						schema: { type: 'array', items: { $ref: '#/components/schemas/View' } },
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
	return listViews(user.id)
})
