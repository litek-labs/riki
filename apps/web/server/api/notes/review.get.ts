import { and, eq, getColumns, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { notes, user } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { notesWithRelations } from '#server/utils/notes'
import { requireApiKey } from '#server/utils/session'
import { readQueryZod } from '#server/utils/validation'
import { noteStatus } from '#shared/types/note'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Notes'],
		description:
			'Returns a random sample of your own non-archived notes (normal, later, pinned), suitable for a daily review.',
		parameters: [
			{
				name: 'limit',
				in: 'query',
				schema: { type: 'integer', minimum: 1, maximum: 24, default: 12 },
				description: 'Number of notes to return.',
			},
		],
		responses: {
			200: {
				description: 'Random notes for review.',
				content: {
					'application/json': { schema: { $ref: '#/components/schemas/ListNotesResponse' } },
				},
			},
			400: {
				description: 'The query failed validation.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
			401: {
				description: 'Sign-in is required.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
		},
	},
})

export default defineEventHandler(async (event) => {
	const currentUser = await requireApiKey(event, { notes: ['read'] })
	const query = await readQueryZod(
		event,
		z.object({
			limit: z.coerce.number().int().min(1).max(24).default(12),
		}),
	)

	const where = and(
		eq(notes.userId, currentUser.id),
		inArray(notes.status, [noteStatus.normal, noteStatus.later, noteStatus.pinned]),
		eq(user.banned, false),
	)

	const rows = await db
		.select({
			...getColumns(notes),
		})
		.from(notes)
		.innerJoin(user, eq(user.id, notes.userId))
		.where(where)
		.orderBy(sql`random()`)
		.limit(query.limit)

	const items = await notesWithRelations(rows, currentUser.id)

	return {
		items,
		nextCursor: null,
		total: items.length,
	}
})
