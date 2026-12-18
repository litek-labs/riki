import type { Space } from '#shared/types/note'
import { and, eq } from 'drizzle-orm'
import { createError } from 'nuxt/server'
import { spaces } from '#server/db/schemas'
import { db } from '#server/utils/db'

export async function updateSpace(
	id: string,
	userId: string,
	body: Pick<Space, 'name'> & Partial<Pick<Space, 'icon'>>,
) {
	const [updated] = await db
		.update(spaces)
		.set({
			name: body.name,
			...(body.icon !== undefined && { icon: body.icon }),
		})
		.where(and(eq(spaces.id, id), eq(spaces.userId, userId)))
		.returning()
	if (!updated) throw createError({ status: 404, statusText: 'Space not found' })
	return updated
}
