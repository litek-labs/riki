import { defineEventHandler, readValidatedBody, setResponseStatus } from 'nuxt/server'
import { createNote } from '#server/services/notes/note-create'
import { requireAuth } from '#server/utils/session'
import { createNoteBodySchema } from '#shared/types/note'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Notes'],
		description:
			'Creates a note and resolves link previews from its content. Pass a client-minted id to make retries safe: re-posting the same id that you own returns 200 with the existing note instead of creating a duplicate.',
		requestBody: {
			required: true,
			content: {
				'application/json': {
					schema: { $ref: '#/components/schemas/CreateNoteRequest' },
				},
			},
		},
		responses: {
			200: {
				description: 'A note with the same client-minted id already existed.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/NoteListItem' } } },
			},
			201: {
				description: 'Note created. A Location header points to the new note.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/NoteListItem' } } },
			},
			400: {
				description: 'The body failed validation.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
			401: {
				description: 'Sign-in is required.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
			404: {
				description: 'The minted id or space is not visible to you.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
		},
	},
})

export default defineEventHandler(async (event) => {
	const user = await requireAuth(event, { notes: ['create'] })
	const body = await readValidatedBody(event, createNoteBodySchema)
	const { note, created } = await createNote(user.id, body)

	if (created) {
		setResponseStatus(event, 201)
		event.res.headers.set('Location', `/api/notes/${note.id}`)
	}
	return note
})
