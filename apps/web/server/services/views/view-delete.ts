import { and, eq } from 'drizzle-orm'
import { createError } from 'nuxt/server'
import { sidebar, views } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { compactSidebar } from '#server/utils/sidebar/sidebar-order'

export async function deleteView(id: string, userId: string) {
	const [view] = await db
		.delete(views)
		.where(and(eq(views.id, id), eq(views.userId, userId)))
		.returning()
	if (!view) throw createError({ status: 404, statusText: 'View not found' })

	await db
		.delete(sidebar)
		.where(and(eq(sidebar.userId, userId), eq(sidebar.kind, 'view'), eq(sidebar.targetId, id)))
	await compactSidebar(userId)

	return { id }
}
