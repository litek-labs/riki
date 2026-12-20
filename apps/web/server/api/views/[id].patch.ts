import { createError, defineEventHandler, getRouterParam, readValidatedBody } from 'nuxt/server'
import { updateView } from '#server/services/views/view-update'
import { updateViewBodySchema } from '#server/utils/request-schemas'
import { requireAuth } from '#server/utils/session'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Views'],
		description:
			'Updates a saved view. All fields are optional; the stored filter is returned as-is (not normalized).',
		parameters: [
			{
				name: 'id',
				in: 'path',
				required: true,
				schema: { type: 'string' },
				description: 'View id.',
			},
		],
		requestBody: {
			required: true,
			content: {
				'application/json': {
					schema: { $ref: '#/components/schemas/ViewUpdateRequest' },
				},
			},
		},
		responses: {
			200: {
				description: 'The updated view.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/View' } } },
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
				description: 'The view is missing or not yours.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
		},
	},
})

export default defineEventHandler(async (event) => {
	const user = await requireAuth(event, { general: ['write'] })

	const id = getRouterParam(event, 'id')
	if (!id) throw createError({ status: 400, statusText: 'Validation failed' })

	const body = await readValidatedBody(event, updateViewBodySchema)
	return updateView(id, user.id, body)
})
