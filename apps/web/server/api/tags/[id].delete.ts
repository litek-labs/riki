import { createError, defineEventHandler, getRouterParam } from 'nuxt/server'
import { deleteTag } from '#server/services/tags/tag-delete'
import { requireAuth } from '#server/utils/session'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Tags'],
		description: 'Deletes a tag and removes it from all your notes.',
		parameters: [
			{
				name: 'id',
				in: 'path',
				required: true,
				schema: { type: 'string' },
				description: 'Tag id.',
			},
		],
		responses: {
			200: {
				description: 'The tag was deleted.',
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
				description: 'The tag is missing or not yours.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
		},
	},
})

export default defineEventHandler(async (event) => {
	const user = await requireAuth(event, { general: ['delete'] })
	const id = getRouterParam(event, 'id')
	if (!id) throw createError({ status: 400, statusText: 'Validation failed' })
	return deleteTag(id, user.id)
})
