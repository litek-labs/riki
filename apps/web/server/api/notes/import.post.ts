import { eq, inArray } from 'drizzle-orm'
import { createSchemaFactory } from 'drizzle-orm/zod'
import { z } from 'zod'
import { notes, spaces } from '#server/db/schemas'
import { db } from '#server/utils/db'
import {
	noteReferenceIdsForContent,
	noteReferenceInsertStatements,
	referencesForNotes,
	resolveReadableReferenceIds,
} from '#server/utils/note-references'
import { dedupeTagNames, resolveTagIdsForNamesBulk, tagLinkInserts } from '#server/utils/note-tags'
import { requireApiKey } from '#server/utils/session'
import { readBodyZod } from '#server/utils/validation'
import { newId } from '#shared/utils/id'
import { extractTagNames } from '#shared/utils/tag'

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

const importNotesBodySchema = z.array(importNoteSchema).min(1).max(1000)

function chunkItems<T>(items: T[], size: number): T[][] {
	return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
		items.slice(index * size, index * size + size),
	)
}

function clampImportDate(value: Date | undefined, now: Date) {
	return value && value.getTime() <= now.getTime() ? value : now
}

export default defineEventHandler(async (event) => {
	const user = await requireApiKey(event, { notes: ['create'] })
	const body = await readBodyZod(event, importNotesBodySchema)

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

	if (!candidates.length) {
		setResponseStatus(event, 201)
		return { imported: 0, skipped: body.length, items: [] }
	}

	const spaceRows = await db
		.select({ id: spaces.id })
		.from(spaces)
		.where(eq(spaces.userId, user.id))
	const ownedSpaceIds = new Set(spaceRows.map((row) => row.id))
	const tagIdByKey = await resolveTagIdsForNamesBulk(
		user.id,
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
			if (!id) throw createError({ statusCode: 500, statusMessage: 'Failed to resolve tag' })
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
		user.id,
		targetIds.filter((id) => !preparedIds.has(id)),
	)
	const readableTargets = new Set([...preparedIds, ...existingReadable])
	const referenceRows = prepared.flatMap((note) =>
		(referenceIdsByNote.get(note.id) ?? [])
			.filter((targetId) => readableTargets.has(targetId))
			.map((targetNoteId) => ({ sourceNoteId: note.id, targetNoteId })),
	)

	const statements = prepared.flatMap((note) => [
		db.insert(notes).values({
			id: note.id,
			content: note.content,
			userId: user.id,
			spaceId: note.spaceId,
			visibility: note.visibility,
			status: note.status,
			createdAt: note.createdAt,
			updatedAt: note.updatedAt,
		}),
		...tagLinkInserts(note.id, note.tagIds),
	])
	for (const chunk of chunkItems(statements, 500)) {
		const [first, ...rest] = chunk
		if (first) await db.batch([first, ...rest])
	}
	for (const chunk of chunkItems(noteReferenceInsertStatements(referenceRows), 50)) {
		const [first, ...rest] = chunk
		if (first) await db.batch([first, ...rest])
	}

	const referencesByNote = await referencesForNotes(
		prepared.map((note) => note.id),
		user.id,
	)

	setResponseStatus(event, 201)
	return {
		imported: prepared.length,
		skipped: body.length - prepared.length,
		items: prepared.map((note) => ({
			id: note.id,
			content: note.content,
			linkPreviews: {},
			attachments: [],
			userId: user.id,
			spaceId: note.spaceId,
			visibility: note.visibility,
			status: note.status,
			createdAt: note.createdAt,
			updatedAt: note.updatedAt,
			tagIds: note.tagIds,
			references: referencesByNote.get(note.id) ?? { outgoing: [], incoming: [] },
		})),
	}
})
