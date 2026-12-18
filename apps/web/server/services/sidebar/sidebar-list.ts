import { asc, eq } from 'drizzle-orm'
import { sidebar } from '#server/db/schemas'
import { db } from '#server/utils/db'

export async function listSidebar(userId: string) {
	return db.select().from(sidebar).where(eq(sidebar.userId, userId)).orderBy(asc(sidebar.position))
}
