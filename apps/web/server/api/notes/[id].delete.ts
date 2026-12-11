import { and, eq } from 'drizzle-orm'
import { attachments, noteTags, notes } from '#server/db/schemas'
import { attachmentStorageKeysForNote, deleteStoredObjects } from '#server/utils/attachments'
import { db } from '#server/utils/db'
import { findOwnedNote } from '#server/utils/notes'
import { requireApiKey } from '#server/utils/session'
import { requireObjectStorageConfig } from '#server/utils/storage'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Notes'],
		description:
			'Permanently deletes a note you own, along with its tag links. This is not idempotent: a second call returns 404.',
		parameters: [
			{
				name: 'id',
				in: 'path',
				required: true,
				schema: { type: 'string' },
				description: 'Note id.',
			},
		],
		responses: {
			200: {
				description: 'The note was deleted.',
				content: {
					'application/json': {
						schema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
					},
				},
			},
			400: {
				description: 'The id failed validation.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
			401: {
				description: 'Sign-in is required.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
			404: {
				description: 'The note is missing or not yours.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
		},
	},
})

export default defineEventHandler(async (event) => {
	const user = await requireApiKey(event, { notes: ['delete'] })

	const id = getRouterParam(event, 'id')
	if (!id) throw createError({ statusCode: 400, statusMessage: 'Validation failed' })

	await findOwnedNote(id, user.id, true)

	const storageKeys = await attachmentStorageKeysForNote(id)
	await db.batch([
		db.delete(noteTags).where(eq(noteTags.noteId, id)),
		db.delete(attachments).where(eq(attachments.noteId, id)),
		db.delete(notes).where(and(eq(notes.id, id), eq(notes.userId, user.id))),
	])

	await deleteStoredObjects(requireObjectStorageConfig(useRuntimeConfig(event).s3), storageKeys)
	return { id }
})
