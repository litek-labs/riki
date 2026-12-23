import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import {
	rebuildIndexBodySchema,
	rebuildUserIndex,
} from '#server/services/notes/embeddings/embedding-maintenance'
import { requireAuth } from '#server/utils/session'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }, { cookieAuth: [] }],
		tags: ['Notes'],
		description:
			'Starts an asynchronous rebuild of the caller’s non-archived notes. Repairs missing or outdated indexes by default; pass force=true to re-embed every note. Returns the active job if one is already running. Poll with GET /api/notes/embeddings/rebuild for progress. No note content is returned.',
		requestBody: {
			required: false,
			content: {
				'application/json': {
					schema: {
						type: 'object',
						properties: {
							force: { type: 'boolean', default: false },
						},
					},
				},
			},
		},
		responses: {
			200: {
				description: 'The active rebuild job.',
				content: {
					'application/json': {
						schema: { $ref: '#/components/schemas/EmbeddingRebuildJob' },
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
			409: {
				description: 'Embedding is not configured or index maintenance is in progress.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
		},
	},
})

export default defineEventHandler(async (event) => {
	const user = await requireAuth(event, { notes: ['edit'] })
	const body = await readValidatedBody(event, rebuildIndexBodySchema)
	return rebuildUserIndex(user.id, body)
})
