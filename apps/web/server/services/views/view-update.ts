import type { View } from '#shared/types/view'
import { and, eq } from 'drizzle-orm'
import { createError } from 'nuxt/server'
import { views } from '#server/db/schemas'
import { db } from '#server/utils/db'

export async function updateView(
	id: string,
	userId: string,
	body: Partial<Pick<View, 'name' | 'icon' | 'filter'>>,
) {
	const [updated] = await db
		.update(views)
		.set({
			...(body.name !== undefined && { name: body.name }),
			...(body.icon !== undefined && { icon: body.icon }),
			...(body.filter !== undefined && { filter: body.filter }),
		})
		.where(and(eq(views.id, id), eq(views.userId, userId)))
		.returning()

	if (!updated) throw createError({ status: 404, statusText: 'View not found' })
	return updated
}
