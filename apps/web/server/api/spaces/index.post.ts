import { defineEventHandler, readValidatedBody, setResponseStatus } from 'nuxt/server'
import { createSpace } from '#server/services/spaces/space-create'
import { createSpaceBodySchema } from '#server/utils/request-schemas'
import { requireAuth } from '#server/utils/session'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Spaces'],
		description: 'Creates a space for the signed-in user.',
		requestBody: {
			required: true,
			content: {
				'application/json': {
					schema: { $ref: '#/components/schemas/SpaceCreateRequest' },
				},
			},
		},
		responses: {
			201: {
				description: 'Space created. A Location header points to the new space.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Space' } } },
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
	const body = await readValidatedBody(event, createSpaceBodySchema)
	const space = await createSpace(user.id, body)

	setResponseStatus(event, 201)
	event.res.headers.set('Location', `/api/spaces/${space.id}`)
	return space
})
