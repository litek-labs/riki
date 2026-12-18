import { and, eq } from 'drizzle-orm'
import { createError } from 'nuxt/server'
import { sidebar } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { orderedSidebarIds, writeSidebarPositions } from '#server/utils/sidebar/sidebar-order'

export async function reorderSidebar(id: string, userId: string, position: number) {
	const order = await orderedSidebarIds(userId)
	const from = order.indexOf(id)
	if (from === -1) throw createError({ status: 404, statusText: 'Sidebar item not found' })

	order.splice(Math.min(position, order.length - 1), 0, ...order.splice(from, 1))
	await writeSidebarPositions(userId, order)

	const [moved] = await db
		.select()
		.from(sidebar)
		.where(and(eq(sidebar.id, id), eq(sidebar.userId, userId)))
		.limit(1)
	return moved
}
