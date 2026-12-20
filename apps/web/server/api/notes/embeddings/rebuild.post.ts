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
			'Queues the caller’s non-archived notes for embedding by id cursor. Repairs missing or outdated indexes by default; pass force=true to re-embed every note. Archived notes are skipped and no note content is returned.',
		requestBody: {
			required: true,
			content: {
				'application/json': {
					schema: {
						type: 'object',
						properties: {
							cursor: { type: ['string', 'null'] },
							limit: { type: 'integer', minimum: 1, maximum: 50, default: 50 },
							force: { type: 'boolean', default: false },
						},
					},
				},
			},
		},
		responses: {
			200: {
				description: 'A page of notes was queued against the current provider target.',
				content: {
					'application/json': {
						schema: {
							type: 'object',
							required: ['queued', 'nextCursor', 'done', 'target'],
							properties: {
								queued: { type: 'integer', minimum: 0 },
								nextCursor: { type: ['string', 'null'] },
								done: { type: 'boolean' },
								target: {
									type: 'object',
									required: ['model', 'dimensions', 'chunkerVersion'],
									properties: {
										model: { type: 'string' },
										dimensions: { type: ['integer', 'null'] },
										chunkerVersion: { type: 'string' },
									},
								},
							},
						},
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
				description: 'Embedding is not configured.',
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
