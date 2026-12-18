import { and, asc, desc, eq, inArray, like, sql } from 'drizzle-orm'
import { notes, noteTags, tags } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { noteStatus } from '#shared/types/note'

export async function listTags(userId: string, query: { q?: string; limit: number }) {
	const keyword = query.q?.replace(/[%_]/g, '')
	const scope = keyword
		? and(eq(tags.userId, userId), like(tags.name, `%${keyword}%`))
		: eq(tags.userId, userId)

	return db
		.select({
			id: tags.id,
			name: tags.name,
			usageCount: sql<number>`count(${notes.id})`,
		})
		.from(tags)
		.leftJoin(noteTags, eq(noteTags.tagId, tags.id))
		.leftJoin(
			notes,
			and(
				eq(notes.id, noteTags.noteId),
				eq(notes.userId, userId),
				inArray(notes.status, [noteStatus.normal, noteStatus.pinned]),
			),
		)
		.where(scope)
		.groupBy(tags.id)
		.orderBy(desc(sql`count(${notes.id})`), asc(tags.name))
		.limit(query.limit)
}
