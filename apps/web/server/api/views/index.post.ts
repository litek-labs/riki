import { defineEventHandler, readValidatedBody, setResponseStatus } from 'nuxt/server'
import { createView } from '#server/services/views/view-create'
import { createViewBodySchema } from '#server/utils/request-schemas'
import { requireAuth } from '#server/utils/session'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Views'],
		description: 'Creates a saved view. The new view is appended after your existing views.',
		requestBody: {
			required: true,
			content: {
				'application/json': {
					schema: { $ref: '#/components/schemas/ViewCreateRequest' },
				},
			},
		},
		responses: {
			201: {
				description: 'View created. A Location header points to the new view.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/View' } } },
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
	const body = await readValidatedBody(event, createViewBodySchema)
	const view = await createView(user.id, body)

	setResponseStatus(event, 201)
	event.res.headers.set('Location', `/api/views/${view.id}`)
	return view
})
