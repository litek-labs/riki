import { defineEventHandler } from 'nuxt/server'
import { exportNotes } from '#server/services/notes/note-export'
import { requireAuth } from '#server/utils/session'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Notes'],
		description:
			'Exports every note owned by the caller, including archived notes, as a JSON array. Attachment storage keys are excluded.',
		responses: {
			200: {
				description: 'A JSON array containing all notes.',
				headers: {
					'Content-Disposition': {
						description: 'Attachment filename.',
						schema: { type: 'string' },
					},
				},
				content: {
					'application/json': {
						schema: {
							type: 'array',
							items: { $ref: '#/components/schemas/ExportNote' },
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
					ExportNote: {
						type: 'object',
						required: [
							'id',
							'content',
							'linkPreviews',
							'tags',
							'attachments',
							'spaceId',
							'visibility',
							'status',
							'createdAt',
							'updatedAt',
						],
						properties: {
							id: { type: 'string' },
							content: { type: 'string' },
							linkPreviews: {
								type: 'object',
								additionalProperties: { $ref: '#/components/schemas/LinkPreview' },
							},
							tags: { type: 'array', items: { type: 'string' } },
							attachments: {
								type: 'array',
								items: { $ref: '#/components/schemas/NoteAttachment' },
							},
							spaceId: { type: ['string', 'null'] },
							visibility: { $ref: '#/components/schemas/NoteVisibility' },
							status: { $ref: '#/components/schemas/NoteStatus' },
							createdAt: { type: 'string', format: 'date-time' },
							updatedAt: { type: 'string', format: 'date-time' },
						},
					},
				},
			},
		},
	},
})

export default defineEventHandler(async (event) => {
	const user = await requireAuth(event, { general: ['read'] })
	const exported = await exportNotes(user.id)

	const exportedAt = new Date()
	const filenameDate = exportedAt.toISOString().slice(0, 10)
	event.res.headers.set('Content-Type', 'application/json; charset=utf-8')
	event.res.headers.set(
		'Content-Disposition',
		`attachment; filename="riki-notes-${filenameDate}.json"`,
	)

	return exported
})
