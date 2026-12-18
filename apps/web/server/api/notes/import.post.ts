import { defineEventHandler, readValidatedBody, setResponseStatus } from 'nuxt/server'
import { importNotes, importNotesBodySchema } from '#server/services/notes/note-import'
import { requireAuth } from '#server/utils/session'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Notes'],
		description:
			'Imports notes from a JSON array exported by Riki. Existing note ids are skipped, tag names are re-resolved from content, and attachments and link previews are not imported.',
		requestBody: {
			required: true,
			content: {
				'application/json': {
					schema: {
						type: 'array',
						maxItems: 1000,
						items: { $ref: '#/components/schemas/ImportNote' },
					},
				},
			},
		},
		responses: {
			201: {
				description: 'Notes imported.',
				content: {
					'application/json': {
						schema: { $ref: '#/components/schemas/ImportNotesResponse' },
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
		},
		$global: {
			components: {
				schemas: {
					ImportNote: {
						type: 'object',
						required: ['content'],
						properties: {
							id: { type: 'string' },
							content: { type: 'string' },
							spaceId: { type: ['string', 'null'] },
							visibility: { $ref: '#/components/schemas/NoteVisibility' },
							status: { $ref: '#/components/schemas/NoteStatus' },
							tags: { type: 'array', maxItems: 100, items: { type: 'string' } },
							createdAt: { type: 'string', format: 'date-time' },
							updatedAt: { type: 'string', format: 'date-time' },
						},
					},
					ImportNotesResponse: {
						type: 'object',
						required: ['imported', 'skipped', 'items'],
						properties: {
							imported: { type: 'integer', minimum: 0 },
							skipped: { type: 'integer', minimum: 0 },
							items: {
								type: 'array',
								items: { $ref: '#/components/schemas/NoteListItem' },
							},
						},
					},
				},
			},
		},
	},
})

export default defineEventHandler(async (event) => {
	const user = await requireAuth(event, { notes: ['create'] })
	const body = await readValidatedBody(event, importNotesBodySchema)
	const result = await importNotes(user.id, body)
	setResponseStatus(event, 201)
	return result
})
