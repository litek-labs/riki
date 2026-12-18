import type { SidebarEntry } from '#shared/types/view'
import { asc, eq, sql } from 'drizzle-orm'
import { sidebar } from '#server/db/schemas'
import { db } from '#server/utils/db'

export async function pinSidebar(userId: string, body: Pick<SidebarEntry, 'kind' | 'targetId'>) {
	const [max] = await db
		.select({ position: sql<number | null>`max(${sidebar.position})` })
		.from(sidebar)
		.where(eq(sidebar.userId, userId))

	await db
		.insert(sidebar)
		.values({
			userId,
			kind: body.kind,
			targetId: body.targetId,
			position: (max?.position ?? -1) + 1,
		})
		.onConflictDoNothing()

	return db.select().from(sidebar).where(eq(sidebar.userId, userId)).orderBy(asc(sidebar.position))
}
