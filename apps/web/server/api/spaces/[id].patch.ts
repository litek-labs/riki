import { createError, defineEventHandler, getRouterParam, readValidatedBody } from 'nuxt/server'
import { updateSpace } from '#server/services/spaces/space-update'
import { updateSpaceBodySchema } from '#server/utils/request-schemas'
import { requireAuth } from '#server/utils/session'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Spaces'],
		description: 'Renames a space and optionally updates its icon.',
		parameters: [
			{
				name: 'id',
				in: 'path',
				required: true,
				schema: { type: 'string' },
				description: 'Space id.',
			},
		],
		requestBody: {
			required: true,
			content: {
				'application/json': {
					schema: { $ref: '#/components/schemas/SpaceUpdateRequest' },
				},
			},
		},
		responses: {
			200: {
				description: 'The updated space.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Space' } } },
			},
			400: {
				description: 'The id or body failed validation.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
			401: {
				description: 'Sign-in is required.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
			404: {
				description: 'The space is missing or not yours.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
		},
	},
})

export default defineEventHandler(async (event) => {
	const user = await requireAuth(event, { general: ['write'] })
	const id = getRouterParam(event, 'id')
	if (!id) throw createError({ status: 400, statusText: 'Validation failed' })

	const body = await readValidatedBody(event, updateSpaceBodySchema)
	return updateSpace(id, user.id, body)
})
