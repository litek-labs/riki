import type { ApiKeyPermissions } from '#shared/types/api-key'
import {
	createError,
	defineEventHandler,
	getRouterParam,
	readValidatedBody,
	useRuntimeConfig,
} from 'nuxt/server'
import { updateNote } from '#server/services/notes/note-update'
import { requireAuth } from '#server/utils/session'
import { updateNoteBodySchema } from '#shared/types/note'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Notes'],
		description:
			'Partially updates a note you own. If updatedAt is supplied it is clamped to server time; when the client stamp is not newer than the stored note, the current note is returned unchanged (last-write-wins for sync clients).',
		parameters: [
			{
				name: 'id',
				in: 'path',
				required: true,
				schema: { type: 'string' },
				description: 'Note id.',
			},
		],
		requestBody: {
			required: true,
			content: {
				'application/json': {
					schema: { $ref: '#/components/schemas/UpdateNoteRequest' },
				},
			},
		},
		responses: {
			200: {
				description:
					'The updated note, or the unchanged current note when your updatedAt is not newer.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/NoteListItem' } } },
			},
			400: {
				description: 'The id or body failed validation.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
			401: {
				description: 'Sign-in is required.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
			404: {
				description: 'The note is missing or not yours, or the space is not yours.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
		},
	},
})

export default defineEventHandler(async (event) => {
	const id = getRouterParam(event, 'id')
	if (!id) throw createError({ status: 400, statusText: 'Validation failed' })

	const body = await readValidatedBody(event, updateNoteBodySchema)
	const required: ApiKeyPermissions = {}
	if (body.content !== undefined || body.attachmentIds !== undefined) required.notes = ['edit']
	if (body.status !== undefined || body.spaceId !== undefined || body.visibility !== undefined)
		required.notes = [...(required.notes ?? []), 'organize']
	const user = await requireAuth(event, required)
	return updateNote(id, user.id, body, useRuntimeConfig().s3)
})
