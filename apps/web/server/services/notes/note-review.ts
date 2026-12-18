import { and, eq, getColumns, inArray, sql } from 'drizzle-orm'
import { notes, user } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { notesWithRelations } from '#server/utils/notes/note-repository'
import { noteStatus } from '#shared/types/note'

export async function reviewNotes(userId: string, limit: number) {
	const rows = await db
		.select({
			...getColumns(notes),
		})
		.from(notes)
		.innerJoin(user, eq(user.id, notes.userId))
		.where(
			and(
				eq(notes.userId, userId),
				inArray(notes.status, [noteStatus.normal, noteStatus.later, noteStatus.pinned]),
				eq(user.banned, false),
			),
		)
		.orderBy(sql`random()`)
		.limit(limit)

	const items = await notesWithRelations(rows, userId)
	return { items, nextCursor: null, total: items.length }
}
