import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { notes, spaces } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { noteStatus } from '#shared/types/note'

export async function listSpaces(userId: string) {
	return db
		.select({
			id: spaces.id,
			name: spaces.name,
			icon: spaces.icon,
			noteCount: sql<number>`count(${notes.id})`,
		})
		.from(spaces)
		.leftJoin(
			notes,
			and(
				eq(notes.spaceId, spaces.id),
				eq(notes.userId, userId),
				inArray(notes.status, [noteStatus.normal, noteStatus.pinned]),
			),
		)
		.where(eq(spaces.userId, userId))
		.groupBy(spaces.id)
		.orderBy(asc(spaces.name))
}
