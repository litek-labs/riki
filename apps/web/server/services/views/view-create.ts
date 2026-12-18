import type { View } from '#shared/types/view'
import { eq, sql } from 'drizzle-orm'
import { createError } from 'nuxt/server'
import { views } from '#server/db/schemas'
import { db } from '#server/utils/db'

export async function createView(userId: string, body: Pick<View, 'name' | 'icon' | 'filter'>) {
	const [max] = await db
		.select({ position: sql<number | null>`max(${views.position})` })
		.from(views)
		.where(eq(views.userId, userId))

	const [view] = await db
		.insert(views)
		.values({
			userId,
			name: body.name,
			icon: body.icon,
			filter: body.filter,
			position: (max?.position ?? -1) + 1,
		})
		.returning()
	if (!view) throw createError({ status: 500, statusText: 'View not created' })
	return view
}
