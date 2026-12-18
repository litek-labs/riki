import { and, eq } from 'drizzle-orm'
import { createError } from 'nuxt/server'
import { sidebar } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { compactSidebar } from '#server/utils/sidebar/sidebar-order'

export async function deleteSidebar(id: string, userId: string) {
	const [removed] = await db
		.delete(sidebar)
		.where(and(eq(sidebar.id, id), eq(sidebar.userId, userId)))
		.returning()

	if (!removed) throw createError({ status: 404, statusText: 'Sidebar item not found' })
	await compactSidebar(userId)
	return { id }
}
