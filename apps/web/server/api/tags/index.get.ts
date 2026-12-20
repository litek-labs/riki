import { defineEventHandler, getValidatedQuery } from 'nuxt/server'
import { listTags } from '#server/services/tags/tag-list'
import { requireAuth } from '#server/utils/session'
import { listTagsQuerySchema } from '#shared/types/tag'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Tags'],
		description:
			'Lists your tags ordered by usage. usageCount counts normal and pinned notes only.',
		parameters: [
			{
				name: 'q',
				in: 'query',
				schema: { type: 'string' },
				description: 'Substring match against the tag name.',
			},
			{
				name: 'limit',
				in: 'query',
				schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
				description: 'Maximum number of tags to return.',
			},
		],
		responses: {
			200: {
				description: 'Matching tags.',
				content: {
					'application/json': {
						schema: { type: 'array', items: { $ref: '#/components/schemas/TagListItem' } },
					},
				},
			},
			400: {
				description: 'The query failed validation.',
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
	const user = await requireAuth(event, { general: ['read'] })
	const query = await getValidatedQuery(event, listTagsQuerySchema)
	return listTags(user.id, query)
})
