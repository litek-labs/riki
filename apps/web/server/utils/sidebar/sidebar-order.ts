import { asc, eq, sql } from 'drizzle-orm'
import { sidebar } from '#server/db/schemas'
import { db } from '#server/utils/db'

export async function writeSidebarPositions(userId: string, order: string[]) {
	if (!order.length) return
	await db
		.update(sidebar)
		.set({
			position: sql`case ${sidebar.id} ${sql.join(
				order.map((id, position) => sql`when ${id} then ${position}`),
				sql` `,
			)} else ${sidebar.position} end`,
		})
		.where(eq(sidebar.userId, userId))
}

export async function orderedSidebarIds(userId: string) {
	const rows = await db
		.select({ id: sidebar.id })
		.from(sidebar)
		.where(eq(sidebar.userId, userId))
		.orderBy(asc(sidebar.position))
	return rows.map((row) => row.id)
}

export async function compactSidebar(userId: string) {
	await writeSidebarPositions(userId, await orderedSidebarIds(userId))
}
