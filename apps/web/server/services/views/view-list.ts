import { asc, eq } from 'drizzle-orm'
import { views } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { normalizeViewFilter } from '#server/utils/views/view-filter'

export async function listViews(userId: string) {
	const rows = await db
		.select()
		.from(views)
		.where(eq(views.userId, userId))
		.orderBy(asc(views.position), asc(views.createdAt))
	return rows.map((view) => ({
		...view,
		filter: normalizeViewFilter(view.filter),
	}))
}
