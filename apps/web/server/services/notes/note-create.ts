import type { createNoteBodySchema } from '#shared/types/note'
import type { z } from 'zod'
import { eq } from 'drizzle-orm'
import { createError } from 'nuxt/server'
import { notes } from '#server/db/schemas'
import { resolveNoteLinkPreviews } from '#server/services/notes/note-link-metadata'
import {
	assertAttachable,
	attachAttachments,
} from '#server/utils/attachments/attachment-repository'
import { db } from '#server/utils/db'
import { noteIndexUpsertStatement } from '#server/utils/notes/embeddings/embedding-index-store'
import { noteContentHash } from '#server/utils/notes/embeddings/embedding-normalize'
import { embeddingConfigured } from '#server/utils/notes/embeddings/embedding-provider'
import { kickIndexWorker } from '#server/utils/notes/embeddings/embedding-worker'
import {
	noteReferenceStatements,
	resolveNoteReferenceIds,
} from '#server/utils/notes/note-references'
import {
	assertOwnedSpace,
	findOwnedNote,
	noteWithRelations,
} from '#server/utils/notes/note-repository'
import { resolveTagIdsForNames, tagLinkInserts } from '#server/utils/notes/note-tags'
import { newId } from '#shared/utils/id'
import { extractTagNames } from '#shared/utils/tag'

type CreateNoteBody = z.output<typeof createNoteBodySchema>

export async function createNote(userId: string, body: CreateNoteBody) {
	if (!body.content && !body.attachmentIds?.length) {
		throw createError({ status: 400, statusText: 'Content or attachments are required' })
	}
	if (body.spaceId) await assertOwnedSpace(userId, body.spaceId)

	// A client-minted id makes this retryable. Ownership first, so an id belonging
	// to someone else is indistinguishable from one that does not exist.
	if (body.id) {
		const existing = await findOwnedNote(body.id, userId)
		if (existing) {
			if (body.attachmentIds?.length) {
				const ids = await assertAttachable(userId, body.attachmentIds, existing.id)
				await db.batch([attachAttachments(existing.id, userId, ids)])
			}
			return { note: await noteWithRelations(existing, userId), created: false }
		}
		const [foreign] = await db
			.select({ id: notes.id })
			.from(notes)
			.where(eq(notes.id, body.id))
			.limit(1)
		if (foreign) throw createError({ status: 404, statusText: 'Note not found' })
	}

	const noteId = body.id ?? newId()
	const indexPath = embeddingConfigured()
	const [tagIds, linkPreviews, referenceIds, attachmentIds, contentHash] = await Promise.all([
		resolveTagIdsForNames(userId, extractTagNames(body.content)),
		resolveNoteLinkPreviews(body.content),
		resolveNoteReferenceIds(userId, body.content),
		body.attachmentIds ? assertAttachable(userId, body.attachmentIds) : [],
		indexPath ? noteContentHash(body.content) : undefined,
	])

	const [noteRows] = await db.batch([
		db
			.insert(notes)
			.values({
				id: noteId,
				content: body.content,
				linkPreviews,
				userId,
				spaceId: body.spaceId,
				visibility: body.visibility,
				status: body.status,
			})
			.returning(),
		...tagLinkInserts(noteId, tagIds),
		...noteReferenceStatements(noteId, referenceIds),
		...(attachmentIds.length ? [attachAttachments(noteId, userId, attachmentIds)] : []),
		...(contentHash ? [noteIndexUpsertStatement(noteId, userId, contentHash)] : []),
	])

	if (contentHash) kickIndexWorker()
	return { note: await noteWithRelations(noteRows[0]!, userId, { tagIds }), created: true }
}
