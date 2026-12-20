import { defineEventHandler } from 'nuxt/server'
import { listSidebar } from '#server/services/sidebar/sidebar-list'
import { requireAuth } from '#server/utils/session'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Sidebar'],
		description: 'Lists your pinned sidebar entries (views, spaces, and tags) in order.',
		responses: {
			200: {
				description: 'Your sidebar entries.',
				content: {
					'application/json': {
						schema: { type: 'array', items: { $ref: '#/components/schemas/SidebarEntry' } },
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
	return listSidebar(user.id)
})
