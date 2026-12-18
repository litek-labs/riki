import type { ListNotesQuery, ListNotesResponse } from '#shared/types/note'
import type { SQL } from 'drizzle-orm'
import { and, asc, count, desc, eq, getColumns, gt, inArray, lt, or, sql } from 'drizzle-orm'
import { noteKeywordCondition } from './note-filter'
import { notesWithRelations } from './note-repository'
import { notes, user } from '#server/db/schemas'
import { hybridSearchNoteIds } from '#server/services/notes/embeddings/embedding-retrieval'
import { db } from '#server/utils/db'
import { noteSort, noteStatus } from '#shared/types/note'

interface SearchNotesOptions {
	userId: string | null
	query: ListNotesQuery
	filter: SQL
}

function encodeNoteCursor(sort: string, value: Date, id: string, pinned: boolean): string {
	const position = `${value.getTime()}:${id}:${pinned ? 1 : 0}`
	return sort === noteSort.createdDesc ? position : `${sort}:${position}`
}

async function hydrateSemanticResults(
	ids: string[],
	userId: string,
	filter: SQL,
): Promise<ListNotesResponse> {
	const rows = ids.length
		? await db
				.select({ ...getColumns(notes) })
				.from(notes)
				.innerJoin(user, eq(user.id, notes.userId))
				.where(and(inArray(notes.id, ids), filter))
		: []
	const byId = new Map(rows.map((row) => [row.id, row]))
	const ordered = ids
		.map((id) => byId.get(id))
		.filter((row): row is (typeof rows)[number] => Boolean(row))
	const items = await notesWithRelations(ordered, userId)
	return { items, nextCursor: null, total: items.length }
}

async function keywordSearchNotes(options: SearchNotesOptions): Promise<ListNotesResponse> {
	const { userId, query, filter } = options
	const where = and(filter, noteKeywordCondition(query.q))
	const pinnedFlag = sql<number>`case when ${notes.status} = ${noteStatus.pinned} then 1 else 0 end`
	const sortByUpdated = query.sort === noteSort.updatedDesc || query.sort === noteSort.updatedAsc
	const sortAscending = query.sort === noteSort.createdAsc || query.sort === noteSort.updatedAsc
	const sortValue = sortByUpdated ? notes.updatedAt : notes.createdAt
	const cursorFilter =
		query.cursor && query.cursor.sort === query.sort
			? or(
					lt(pinnedFlag, query.cursor.pinned ? 1 : 0),
					and(
						eq(pinnedFlag, query.cursor.pinned ? 1 : 0),
						sortAscending
							? or(
									gt(sortValue, query.cursor.value),
									and(eq(sortValue, query.cursor.value), gt(notes.id, query.cursor.id)),
								)
							: or(
									lt(sortValue, query.cursor.value),
									and(eq(sortValue, query.cursor.value), lt(notes.id, query.cursor.id)),
								),
					),
				)
			: undefined

	const [rows, [totalRow]] = await Promise.all([
		db
			.select({ ...getColumns(notes) })
			.from(notes)
			.innerJoin(user, eq(user.id, notes.userId))
			.where(and(cursorFilter, where))
			.orderBy(
				desc(pinnedFlag),
				sortAscending ? asc(sortValue) : desc(sortValue),
				sortAscending ? asc(notes.id) : desc(notes.id),
			)
			.limit(query.limit + 1),
		db
			.select({ count: count() })
			.from(notes)
			.innerJoin(user, eq(user.id, notes.userId))
			.where(where),
	])

	const page = rows.slice(0, query.limit)
	const items = await notesWithRelations(page, userId)
	const last = items[items.length - 1]
	return {
		items,
		nextCursor:
			rows.length > query.limit && last
				? encodeNoteCursor(
						query.sort,
						sortByUpdated ? last.updatedAt : last.createdAt,
						last.id,
						last.status === noteStatus.pinned,
					)
				: null,
		total: totalRow?.count ?? 0,
	}
}

export async function searchNotes(options: SearchNotesOptions): Promise<ListNotesResponse> {
	const { userId, query, filter } = options
	if (query.semantic && query.q && userId) {
		const hybrid = await hybridSearchNoteIds({
			userId,
			query: query.q,
			limit: query.limit,
			filter,
		})
		if (hybrid) return hydrateSemanticResults(hybrid.ids, userId, filter)
	}
	return keywordSearchNotes(options)
}
