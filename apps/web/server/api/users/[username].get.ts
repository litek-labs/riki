import { defineEventHandler, getRouterParam } from 'nuxt/server'
import { getUserProfile } from '#server/services/users/user-profile'

defineRouteMeta({
	openAPI: {
		tags: ['Users'],
		description: 'Returns the public profile for a non-banned user.',
		parameters: [
			{
				name: 'username',
				in: 'path',
				required: true,
				schema: { type: 'string' },
				description: 'Username, case-insensitive.',
			},
		],
		responses: {
			200: {
				description: 'The public profile.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/PublicUser' } } },
			},
			404: {
				description: 'No such user, or the user is banned.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
		},
	},
})

export default defineEventHandler(async (event) => {
	return getUserProfile(getRouterParam(event, 'username'))
})
