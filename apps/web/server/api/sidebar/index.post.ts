import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { pinSidebar } from '#server/services/sidebar/sidebar-pin'
import { pinSidebarBodySchema } from '#server/utils/request-schemas'
import { requireAuth } from '#server/utils/session'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Sidebar'],
		description:
			'Pins a view, space, or tag to the bottom of your sidebar. Duplicate pins are ignored.',
		requestBody: {
			required: true,
			content: {
				'application/json': {
					schema: { $ref: '#/components/schemas/SidebarPinRequest' },
				},
			},
		},
		responses: {
			200: {
				description: 'The full sidebar after the pin is added.',
				content: {
					'application/json': {
						schema: { type: 'array', items: { $ref: '#/components/schemas/SidebarEntry' } },
					},
				},
			},
			400: {
				description: 'The body failed validation.',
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
	const user = await requireAuth(event, { general: ['write'] })
	const body = await readValidatedBody(event, pinSidebarBodySchema)
	return pinSidebar(user.id, body)
})
