import { eq, inArray } from 'drizzle-orm'
import { createSchemaFactory } from 'drizzle-orm/zod'
import { createError } from 'nuxt/server'
import { z } from 'zod'
import { notes, spaces } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { noteIndexUpsertStatement } from '#server/utils/notes/embeddings/embedding-index-store'
import { noteContentHash } from '#server/utils/notes/embeddings/embedding-normalize'
import { embeddingConfigured } from '#server/utils/notes/embeddings/embedding-provider'
import { kickIndexWorker } from '#server/utils/notes/embeddings/embedding-worker'
import {
	noteReferenceIdsForContent,
	noteReferenceInsertStatements,
	referencesForNotes,
	resolveReadableReferenceIds,
} from '#server/utils/notes/note-references'
import {
	dedupeTagNames,
	resolveTagIdsForNamesBulk,
	tagLinkInserts,
} from '#server/utils/notes/note-tags'
import { newId } from '#shared/utils/id'
import { extractTagNames } from '#shared/utils/tag'

const { createInsertSchema } = createSchemaFactory({ coerce: { date: true } })

const importNoteSchema = createInsertSchema(notes, {
	id: (schema) => schema.trim().min(1).max(64),
	content: (schema) => schema.trim().min(1),
})
	.pick({
		id: true,
		content: true,
		spaceId: true,
		visibility: true,
		status: true,
		createdAt: true,
		updatedAt: true,
	})
	.extend({
		tags: z.array(z.string().trim().min(1)).max(100).optional(),
	})

export const importNotesBodySchema = z.array(importNoteSchema).min(1).max(1000)

function chunkItems<T>(items: T[], size: number): T[][] {
	return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
		items.slice(index * size, index * size + size),
	)
}

function clampImportDate(value: Date | undefined, now: Date) {
	return value && value.getTime() <= now.getTime() ? value : now
}

export async function importNotes(userId: string, body: z.infer<typeof importNotesBodySchema>) {
	const requestedIds = [...new Set(body.flatMap((note) => (note.id ? [note.id] : [])))]
	const existingIds = new Set<string>()
	for (const chunk of chunkItems(requestedIds, 90)) {
		const rows = await db.select({ id: notes.id }).from(notes).where(inArray(notes.id, chunk))
		for (const row of rows) existingIds.add(row.id)
	}

	const seenIds = new Set<string>()
	const candidates = body.flatMap((note) => {
		const id = note.id ?? newId()
		if (seenIds.has(id) || existingIds.has(id)) return []
		seenIds.add(id)
		return [
			{
				...note,
				id,
				tagNames: dedupeTagNames([...extractTagNames(note.content), ...(note.tags ?? [])]),
			},
		]
	})

	if (!candidates.length) return { imported: 0, skipped: body.length, items: [] }

	const spaceRows = await db.select({ id: spaces.id }).from(spaces).where(eq(spaces.userId, userId))
	const ownedSpaceIds = new Set(spaceRows.map((row) => row.id))
	const tagIdByKey = await resolveTagIdsForNamesBulk(
		userId,
		candidates.flatMap((note) => note.tagNames),
	)
	const importedAt = new Date()

	const prepared = candidates.map((note) => {
		const createdAt = clampImportDate(note.createdAt ?? note.updatedAt, importedAt)
		const updatedAt = new Date(
			Math.max(
				createdAt.getTime(),
				clampImportDate(note.updatedAt ?? createdAt, importedAt).getTime(),
			),
		)
		const tagIds = note.tagNames.map((name) => {
			const id = tagIdByKey.get(name.toLowerCase())
			if (!id) throw createError({ status: 500, statusText: 'Failed to resolve tag' })
			return id
		})
		return {
			id: note.id,
			content: note.content,
			spaceId: note.spaceId && ownedSpaceIds.has(note.spaceId) ? note.spaceId : null,
			visibility: note.visibility,
			status: note.status,
			createdAt,
			updatedAt,
			tagIds,
		}
	})

	const referenceIdsByNote = new Map<string, string[]>()
	for (const note of prepared) {
		const ids = await noteReferenceIdsForContent(note.content)
		referenceIdsByNote.set(note.id, ids.slice(0, 50))
	}
	const preparedIds = new Set(prepared.map((note) => note.id))
	const targetIds = [...new Set([...referenceIdsByNote.values()].flat())]
	const existingReadable = await resolveReadableReferenceIds(
		userId,
		targetIds.filter((id) => !preparedIds.has(id)),
	)
	const readableTargets = new Set([...preparedIds, ...existingReadable])
	const referenceRows = prepared.flatMap((note) =>
		(referenceIdsByNote.get(note.id) ?? [])
			.filter((targetId) => readableTargets.has(targetId))
			.map((targetNoteId) => ({ sourceNoteId: note.id, targetNoteId })),
	)

	const indexing = embeddingConfigured()
	const contentHashById = indexing
		? new Map(
				await Promise.all(
					prepared.map(async (note) => [note.id, await noteContentHash(note.content)] as const),
				),
			)
		: new Map<string, string>()
	const statements = prepared.flatMap((note) => [
		db.insert(notes).values({
			id: note.id,
			content: note.content,
			userId,
			spaceId: note.spaceId,
			visibility: note.visibility,
			status: note.status,
			createdAt: note.createdAt,
			updatedAt: note.updatedAt,
		}),
		...tagLinkInserts(note.id, note.tagIds),
		...(indexing ? [noteIndexUpsertStatement(note.id, userId, contentHashById.get(note.id)!)] : []),
	])
	for (const chunk of chunkItems(statements, 500)) {
		const [first, ...rest] = chunk
		if (first) await db.batch([first, ...rest])
	}
	for (const chunk of chunkItems(noteReferenceInsertStatements(referenceRows), 50)) {
		const [first, ...rest] = chunk
		if (first) await db.batch([first, ...rest])
	}
	if (indexing) kickIndexWorker()

	const referencesByNote = await referencesForNotes(
		prepared.map((note) => note.id),
		userId,
	)

	return {
		imported: prepared.length,
		skipped: body.length - prepared.length,
		items: prepared.map((note) => ({
			id: note.id,
			content: note.content,
			linkPreviews: {},
			attachments: [],
			userId,
			spaceId: note.spaceId,
			visibility: note.visibility,
			status: note.status,
			createdAt: note.createdAt,
			updatedAt: note.updatedAt,
			tagIds: note.tagIds,
			references: referencesByNote.get(note.id) ?? { outgoing: [], incoming: [] },
		})),
	}
}
