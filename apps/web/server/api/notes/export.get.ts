import type { NoteAttachment } from '#shared/types/attachment'
import { and, asc, desc, eq, getColumns } from 'drizzle-orm'
import { attachments, noteTags, notes, tags } from '#server/db/schemas'
import { attachmentColumns } from '#server/utils/attachments'
import { db } from '#server/utils/db'
import { requireApiKey } from '#server/utils/session'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Notes'],
		description:
			'Exports every note owned by the caller, including archived notes, as a JSON array. Attachment storage keys are excluded.',
		responses: {
			200: {
				description: 'A JSON array containing all notes.',
				headers: {
					'Content-Disposition': {
						description: 'Attachment filename.',
						schema: { type: 'string' },
					},
				},
				content: {
					'application/json': {
						schema: {
							type: 'array',
							items: { $ref: '#/components/schemas/ExportNote' },
						},
					},
				},
			},
			401: {
				description: 'Sign-in is required.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
		},
		$global: {
			components: {
				schemas: {
					ExportNote: {
						type: 'object',
						required: [
							'id',
							'content',
							'linkPreviews',
							'tags',
							'attachments',
							'spaceId',
							'visibility',
							'status',
							'createdAt',
							'updatedAt',
						],
						properties: {
							id: { type: 'string' },
							content: { type: 'string' },
							linkPreviews: {
								type: 'object',
								additionalProperties: { $ref: '#/components/schemas/LinkPreview' },
							},
							tags: { type: 'array', items: { type: 'string' } },
							attachments: {
								type: 'array',
								items: { $ref: '#/components/schemas/NoteAttachment' },
							},
							spaceId: { type: ['string', 'null'] },
							visibility: { $ref: '#/components/schemas/NoteVisibility' },
							status: { $ref: '#/components/schemas/NoteStatus' },
							createdAt: { type: 'string', format: 'date-time' },
							updatedAt: { type: 'string', format: 'date-time' },
						},
					},
				},
			},
		},
	},
})

export default defineEventHandler(async (event) => {
	const user = await requireApiKey(event, { notes: ['read'] })
	const [rows, tagRows, attachmentRows] = await Promise.all([
		db
			.select({ ...getColumns(notes) })
			.from(notes)
			.where(eq(notes.userId, user.id))
			.orderBy(desc(notes.createdAt), desc(notes.id)),
		db
			.select({ noteId: noteTags.noteId, name: tags.name })
			.from(noteTags)
			.innerJoin(tags, eq(tags.id, noteTags.tagId))
			.innerJoin(notes, eq(notes.id, noteTags.noteId))
			.where(and(eq(notes.userId, user.id), eq(tags.userId, user.id)))
			.orderBy(asc(tags.name)),
		db
			.select(attachmentColumns)
			.from(attachments)
			.innerJoin(notes, eq(notes.id, attachments.noteId))
			.where(and(eq(notes.userId, user.id), eq(attachments.userId, user.id)))
			.orderBy(asc(attachments.createdAt)),
	])

	const tagsByNote = new Map<string, string[]>()
	for (const row of tagRows) {
		const list = tagsByNote.get(row.noteId)
		if (list) list.push(row.name)
		else tagsByNote.set(row.noteId, [row.name])
	}

	const attachmentsByNote = new Map<string, NoteAttachment[]>()
	for (const row of attachmentRows) {
		if (!row.noteId) continue
		const list = attachmentsByNote.get(row.noteId)
		if (list) list.push(row)
		else attachmentsByNote.set(row.noteId, [row])
	}

	const exportedAt = new Date()
	const filenameDate = exportedAt.toISOString().slice(0, 10)
	setResponseHeader(event, 'Content-Type', 'application/json; charset=utf-8')
	setResponseHeader(
		event,
		'Content-Disposition',
		`attachment; filename="riki-notes-${filenameDate}.json"`,
	)

	return rows.map((row) => ({
		id: row.id,
		content: row.content,
		linkPreviews: row.linkPreviews,
		tags: tagsByNote.get(row.id) ?? [],
		attachments: attachmentsByNote.get(row.id) ?? [],
		spaceId: row.spaceId,
		visibility: row.visibility,
		status: row.status,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
	}))
})
