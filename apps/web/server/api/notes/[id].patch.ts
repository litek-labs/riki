import type { ApiKeyPermissions } from '#shared/types/api-key'
import type { BatchItem } from 'drizzle-orm/batch'
import { and, eq } from 'drizzle-orm'
import { noteTags, notes } from '#server/db/schemas'
import {
	attachmentsForNote,
	deleteStoredObjects,
	planNoteAttachmentSync,
} from '#server/utils/attachments'
import { db } from '#server/utils/db'
import { resolveNoteLinkPreviews } from '#server/utils/note-preview'
import { noteReferenceSyncStatements, resolveNoteReferenceIds } from '#server/utils/note-references'
import { resolveTagIdsForNames, tagLinkInserts } from '#server/utils/note-tags'
import { assertOwnedSpace, findOwnedNote, noteWithRelations } from '#server/utils/notes'
import { requireApiKey } from '#server/utils/session'
import { readBodyZod } from '#server/utils/validation'
import { updateNoteBodySchema } from '#shared/types/note'
import { extractTagNames } from '#shared/utils/tag'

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
	if (!id) throw createError({ statusCode: 400, statusMessage: 'Validation failed' })

	const body = await readBodyZod(event, updateNoteBodySchema)
	const required: ApiKeyPermissions = {}
	if (body.content !== undefined || body.attachmentIds !== undefined) required.notes = ['edit']
	if (body.status !== undefined || body.spaceId !== undefined || body.visibility !== undefined)
		required.notes = [...(required.notes ?? []), 'organize']
	const user = await requireApiKey(event, required)

	if (body.spaceId) await assertOwnedSpace(user.id, body.spaceId)

	const current = await findOwnedNote(id, user.id, true)

	// Last-write-wins. The client stamp is clamped to server time, so a device
	// with a wrong clock cannot pin a note in the future: the sync point advances
	// to the newest timestamp the client has seen, and a future-dated note would
	// make every later delta pull return nothing. An older write is answered with
	// the winning row so the caller converges instead of retrying forever.
	if (body.updatedAt !== undefined) {
		const stamp = Math.min(body.updatedAt, Date.now())
		if (stamp <= current.updatedAt.getTime()) return noteWithRelations(current, user.id)
	}

	const linkPreviews =
		body.content !== undefined && body.content !== current.content
			? await resolveNoteLinkPreviews(body.content, current.linkPreviews, current.content)
			: undefined

	const storage = useRuntimeConfig(event).s3
	const attachmentPlan =
		body.attachmentIds !== undefined
			? await planNoteAttachmentSync(id, user.id, body.attachmentIds, storage)
			: undefined

	const nextContent =
		body.content !== undefined && body.content !== current.content ? body.content : undefined
	const [tagIds, referenceIds] =
		nextContent !== undefined
			? await Promise.all([
					resolveTagIdsForNames(user.id, extractTagNames(nextContent)),
					resolveNoteReferenceIds(user.id, nextContent),
				])
			: [undefined, undefined]
	const tagStatements: BatchItem<'sqlite'>[] = tagIds
		? [db.delete(noteTags).where(eq(noteTags.noteId, id)), ...tagLinkInserts(id, tagIds)]
		: []
	const referenceStatements = referenceIds ? noteReferenceSyncStatements(id, referenceIds) : []

	const results = await db.batch([
		db
			.update(notes)
			.set({
				...(body.content !== undefined && { content: body.content }),
				...(linkPreviews !== undefined && { linkPreviews }),
				...(body.spaceId !== undefined && { spaceId: body.spaceId }),
				...(body.status !== undefined && { status: body.status }),
				...(body.visibility !== undefined && { visibility: body.visibility }),
				...(body.attachmentIds !== undefined && { updatedAt: new Date() }),
				...(body.updatedAt !== undefined && {
					updatedAt: new Date(Math.min(body.updatedAt, Date.now())),
				}),
			})
			.where(and(eq(notes.id, id), eq(notes.userId, user.id)))
			.returning(),
		...tagStatements,
		...referenceStatements,
		...(attachmentPlan?.statements ?? []),
	])
	const [updated] = results[0] as (typeof notes.$inferSelect)[]

	if (attachmentPlan) await deleteStoredObjects(storage, attachmentPlan.removed)
	const attachments = attachmentPlan ? await attachmentsForNote(id) : undefined

	return noteWithRelations(updated!, user.id, { tagIds, attachments })
})
