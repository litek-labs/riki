import { and, eq } from 'drizzle-orm'
import { createError } from 'nuxt/server'
import { noteTags, tags } from '#server/db/schemas'
import { db } from '#server/utils/db'

export async function deleteTag(id: string, userId: string) {
	const scope = and(eq(tags.id, id), eq(tags.userId, userId))

	const [existing] = await db.select({ id: tags.id }).from(tags).where(scope).limit(1)
	if (!existing) throw createError({ status: 404, statusText: 'Tag not found' })

	await db.batch([db.delete(noteTags).where(eq(noteTags.tagId, id)), db.delete(tags).where(scope)])

	return { id }
}
