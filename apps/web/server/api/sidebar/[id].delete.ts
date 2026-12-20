import { createError, defineEventHandler, getRouterParam } from 'nuxt/server'
import { deleteSidebar } from '#server/services/sidebar/sidebar-delete'
import { requireAuth } from '#server/utils/session'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Sidebar'],
		description: 'Removes a sidebar pin and renumbers the remaining entries.',
		parameters: [
			{
				name: 'id',
				in: 'path',
				required: true,
				schema: { type: 'string' },
				description: 'Sidebar entry id.',
			},
		],
		responses: {
			200: {
				description: 'The sidebar pin was removed.',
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
				description: 'The sidebar entry is missing or not yours.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
		},
	},
})

export default defineEventHandler(async (event) => {
	const user = await requireAuth(event, { general: ['delete'] })

	const id = getRouterParam(event, 'id')
	if (!id) throw createError({ status: 400, statusText: 'Validation failed' })
	return deleteSidebar(id, user.id)
})
