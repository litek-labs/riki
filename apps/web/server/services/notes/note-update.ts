import type { ObjectStorageConfig } from '#server/types/storage'
import type { UpdateNoteBody } from '#shared/types/note'
import type { BatchItem } from 'drizzle-orm/batch'
import { and, eq } from 'drizzle-orm'
import { createError } from 'nuxt/server'
import { noteTags, notes } from '#server/db/schemas'
import { resolveNoteLinkPreviews } from '#server/services/notes/note-link-metadata'
import {
	attachmentsForNote,
	deleteStoredObjects,
	planNoteAttachmentSync,
} from '#server/utils/attachments/attachment-repository'
import { db } from '#server/utils/db'
import { noteIndexUpsertStatement } from '#server/utils/notes/embeddings/embedding-index-store'
import { noteContentHash } from '#server/utils/notes/embeddings/embedding-normalize'
import { embeddingConfigured } from '#server/utils/notes/embeddings/embedding-provider'
import { kickIndexWorker } from '#server/utils/notes/embeddings/embedding-worker'
import {
	noteReferenceSyncStatements,
	resolveNoteReferenceIds,
} from '#server/utils/notes/note-references'
import {
	assertOwnedSpace,
	findOwnedNote,
	noteWithRelations,
} from '#server/utils/notes/note-repository'
import { resolveTagIdsForNames, tagLinkInserts } from '#server/utils/notes/note-tags'
import { extractTagNames } from '#shared/utils/tag'

export async function updateNote(
	id: string,
	userId: string,
	body: UpdateNoteBody,
	storage: ObjectStorageConfig,
) {
	if (body.spaceId) await assertOwnedSpace(userId, body.spaceId)

	const current = await findOwnedNote(id, userId, true)

	// Last-write-wins. The client stamp is clamped to server time, so a device
	// with a wrong clock cannot pin a note in the future: the sync point advances
	// to the newest timestamp the client has seen, and a future-dated note would
	// make every later delta pull return nothing. An older write is answered with
	// the winning row so the caller converges instead of retrying forever.
	if (body.updatedAt !== undefined) {
		const stamp = Math.min(body.updatedAt, Date.now())
		if (stamp <= current.updatedAt.getTime()) return noteWithRelations(current, userId)
	}

	const nextContent =
		body.content !== undefined && body.content !== current.content ? body.content : undefined
	if (
		!(nextContent ?? current.content) &&
		(body.content !== undefined || body.attachmentIds !== undefined)
	) {
		const attachmentIds =
			body.attachmentIds ?? (await attachmentsForNote(id)).map((attachment) => attachment.id)
		if (!attachmentIds.length) {
			throw createError({ status: 400, statusText: 'Content or attachments are required' })
		}
	}

	const linkPreviews =
		body.content !== undefined && body.content !== current.content
			? await resolveNoteLinkPreviews(body.content, current.linkPreviews, current.content)
			: undefined

	const attachmentPlan =
		body.attachmentIds !== undefined
			? await planNoteAttachmentSync(id, userId, body.attachmentIds, storage)
			: undefined

	const indexing = nextContent !== undefined && embeddingConfigured()
	const [tagIds, referenceIds, contentHash] =
		nextContent !== undefined
			? await Promise.all([
					resolveTagIdsForNames(userId, extractTagNames(nextContent)),
					resolveNoteReferenceIds(userId, nextContent),
					indexing ? noteContentHash(nextContent) : undefined,
				])
			: [undefined, undefined, undefined]
	const tagStatements: BatchItem<'sqlite'>[] = tagIds
		? [db.delete(noteTags).where(eq(noteTags.noteId, id)), ...tagLinkInserts(id, tagIds)]
		: []
	const referenceStatements = referenceIds ? noteReferenceSyncStatements(id, referenceIds) : []
	const indexStatements: BatchItem<'sqlite'>[] = contentHash
		? [noteIndexUpsertStatement(id, userId, contentHash)]
		: []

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
			.where(and(eq(notes.id, id), eq(notes.userId, userId)))
			.returning(),
		...tagStatements,
		...referenceStatements,
		...(attachmentPlan?.statements ?? []),
		...indexStatements,
	])
	const [updated] = results[0] as (typeof notes.$inferSelect)[]

	if (indexStatements.length) kickIndexWorker()

	if (attachmentPlan) await deleteStoredObjects(storage, attachmentPlan.removed)
	const attachments = attachmentPlan ? await attachmentsForNote(id) : undefined

	return noteWithRelations(updated!, userId, { tagIds, attachments })
}
