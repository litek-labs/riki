import type { ListNotesQuery } from '#shared/types/note'
import type { ViewFilter } from '#shared/types/view'
import { eq } from 'drizzle-orm'
import { views } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { buildListNoteFilter } from '#server/utils/notes/note-filter'
import { searchNotes } from '#server/utils/notes/note-search'
import { normalizeViewFilter } from '#server/utils/views/view-filter'

async function loadViewFilters(
	userId: string | null,
	query: ListNotesQuery,
): Promise<Map<string, ViewFilter>> {
	const viewsById = new Map<string, ViewFilter>()
	if (!userId || (!query.viewIds?.length && !query.notViewIds?.length)) return viewsById
	const rows = await db
		.select({ id: views.id, filter: views.filter })
		.from(views)
		.where(eq(views.userId, userId))
	for (const row of rows) viewsById.set(row.id, normalizeViewFilter(row.filter))
	return viewsById
}

export async function listNotes(userId: string | null, query: ListNotesQuery) {
	const viewsById = await loadViewFilters(userId, query)
	const filter = buildListNoteFilter(query, userId, viewsById)
	return searchNotes({ userId, query, filter })
}
