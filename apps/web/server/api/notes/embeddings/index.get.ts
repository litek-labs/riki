import { defineEventHandler } from 'nuxt/server'
import { getEmbeddingStatus } from '#server/services/notes/embeddings/embedding-status'
import { requireAuth } from '#server/utils/session'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }, { cookieAuth: [] }],
		tags: ['Notes'],
		description:
			'Returns the caller’s note-embedding status: runtime configuration availability, chunker version, per-status counts, active chunk count and failed-item error codes. Never includes note text or vectors.',
		responses: {
			200: {
				description: 'Embedding status for the caller.',
				content: {
					'application/json': {
						schema: { $ref: '#/components/schemas/EmbeddingStatus' },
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
					EmbeddingStatus: {
						type: 'object',
						required: [
							'enabled',
							'provider',
							'chunkerVersion',
							'counts',
							'failures',
							'lastIndexedAt',
						],
						properties: {
							enabled: {
								type: 'boolean',
								description: 'Whether embedding is enabled by runtime config.',
							},
							provider: {
								type: ['object', 'null'],
								description: 'Configured embedding provider, or null when unconfigured.',
								properties: {
									id: { type: 'string' },
									model: { type: 'string' },
									dimensions: { type: ['integer', 'null'] },
								},
							},
							chunkerVersion: { type: 'string' },
							counts: {
								type: 'object',
								required: ['pending', 'processing', 'indexed', 'failed', 'chunks'],
								properties: {
									pending: { type: 'integer', minimum: 0 },
									processing: { type: 'integer', minimum: 0 },
									indexed: { type: 'integer', minimum: 0 },
									failed: { type: 'integer', minimum: 0 },
									chunks: { type: 'integer', minimum: 0 },
								},
							},
							lastIndexedAt: { type: ['string', 'null'], format: 'date-time' },
							failures: {
								type: 'array',
								description: 'Failed embedding tasks grouped by last error code.',
								items: {
									type: 'object',
									required: ['code', 'count'],
									properties: {
										code: { type: 'string' },
										count: { type: 'integer', minimum: 0 },
									},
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
	const user = await requireAuth(event, { general: ['read'] })
	return getEmbeddingStatus(user.id)
})
