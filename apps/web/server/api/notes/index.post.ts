import { eq } from 'drizzle-orm'
import { notes } from '#server/db/schemas'
import { assertAttachable, attachAttachments } from '#server/utils/attachments'
import { db } from '#server/utils/db'
import { resolveNoteLinkPreviews } from '#server/utils/note-preview'
import { noteReferenceStatements, resolveNoteReferenceIds } from '#server/utils/note-references'
import { resolveTagIdsForNames, tagLinkInserts } from '#server/utils/note-tags'
import { assertOwnedSpace, findOwnedNote, noteWithRelations } from '#server/utils/notes'
import { requireApiKey } from '#server/utils/session'
import { readBodyZod } from '#server/utils/validation'
import { createNoteBodySchema } from '#shared/types/note'
import { newId } from '#shared/utils/id'
import { extractTagNames } from '#shared/utils/tag'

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
	const user = await requireApiKey(event, { notes: ['create'] })
	const body = await readBodyZod(event, createNoteBodySchema)

	if (body.spaceId) await assertOwnedSpace(user.id, body.spaceId)

	// A client-minted id makes this retryable. Ownership first, so an id belonging
	// to someone else is indistinguishable from one that does not exist.
	if (body.id) {
		const existing = await findOwnedNote(body.id, user.id)
		if (existing) {
			if (body.attachmentIds?.length) {
				const ids = await assertAttachable(user.id, body.attachmentIds, existing.id)
				await db.batch([attachAttachments(existing.id, user.id, ids)])
			}
			return noteWithRelations(existing, user.id)
		}
		const [foreign] = await db
			.select({ id: notes.id })
			.from(notes)
			.where(eq(notes.id, body.id))
			.limit(1)
		if (foreign) throw createError({ statusCode: 404, statusMessage: 'Note not found' })
	}

	const noteId = body.id ?? newId()
	const [tagIds, linkPreviews, referenceIds, attachmentIds] = await Promise.all([
		resolveTagIdsForNames(user.id, extractTagNames(body.content)),
		resolveNoteLinkPreviews(body.content),
		resolveNoteReferenceIds(user.id, body.content),
		body.attachmentIds ? assertAttachable(user.id, body.attachmentIds) : [],
	])

	const [noteRows] = await db.batch([
		db
			.insert(notes)
			.values({
				id: noteId,
				content: body.content,
				linkPreviews,
				userId: user.id,
				spaceId: body.spaceId,
				visibility: body.visibility,
				status: body.status,
			})
			.returning(),
		...tagLinkInserts(noteId, tagIds),
		...noteReferenceStatements(noteId, referenceIds),
		...(attachmentIds.length ? [attachAttachments(noteId, user.id, attachmentIds)] : []),
	])

	setResponseStatus(event, 201)
	setResponseHeader(event, 'Location', `/api/notes/${noteId}`)
	return noteWithRelations(noteRows[0]!, user.id, { tagIds })
})
