import { defineEventHandler } from 'nuxt/server'
import { getEmbeddingRebuild } from '#server/services/notes/embeddings/embedding-maintenance'
import { requireAuth } from '#server/utils/session'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }, { cookieAuth: [] }],
		tags: ['Notes'],
		description:
			'Returns the caller’s most recent embedding rebuild job, or null when none has been started in this server process. Reads in-memory task state only.',
		responses: {
			200: {
				description: 'The latest rebuild job, if any.',
				content: {
					'application/json': {
						schema: {
							type: 'object',
							required: ['rebuild'],
							properties: {
								rebuild: {
									type: ['object', 'null'],
									allOf: [{ $ref: '#/components/schemas/EmbeddingRebuildJob' }],
								},
							},
						},
					},
				},
			},
			401: {
				description: 'Sign-in is required.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
		},
		$global: {
			components: {
				schemas: {
					EmbeddingRebuildJob: {
						type: 'object',
						required: [
							'id',
							'status',
							'force',
							'queued',
							'processed',
							'indexed',
							'failed',
							'retrying',
							'removed',
							'startedAt',
							'finishedAt',
							'errorCode',
							'target',
						],
						properties: {
							id: { type: 'string' },
							status: {
								type: 'string',
								enum: ['queued', 'queueing', 'indexing', 'completed', 'failed'],
							},
							force: { type: 'boolean' },
							queued: { type: 'integer', minimum: 0 },
							processed: { type: 'integer', minimum: 0 },
							indexed: { type: 'integer', minimum: 0 },
							failed: { type: 'integer', minimum: 0 },
							retrying: { type: 'integer', minimum: 0 },
							removed: { type: 'integer', minimum: 0 },
							startedAt: { type: 'string', format: 'date-time' },
							finishedAt: { type: ['string', 'null'], format: 'date-time' },
							errorCode: { type: ['string', 'null'] },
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
	},
})

export default defineEventHandler(async (event) => {
	const user = await requireAuth(event, { notes: ['edit'] })
	return { rebuild: getEmbeddingRebuild(user.id) }
})
