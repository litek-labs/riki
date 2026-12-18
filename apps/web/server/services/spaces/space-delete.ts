import { and, eq } from 'drizzle-orm'
import { createError } from 'nuxt/server'
import { notes, spaces } from '#server/db/schemas'
import { db } from '#server/utils/db'

export async function deleteSpace(id: string, userId: string) {
	const scope = and(eq(spaces.id, id), eq(spaces.userId, userId))

	const [existing] = await db.select({ id: spaces.id }).from(spaces).where(scope).limit(1)
	if (!existing) throw createError({ status: 404, statusText: 'Space not found' })

	await db.batch([
		db
			.update(notes)
			.set({ spaceId: null })
			.where(and(eq(notes.spaceId, id), eq(notes.userId, userId))),
		db.delete(spaces).where(scope),
	])

	return { id }
}
