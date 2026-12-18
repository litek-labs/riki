import type { Space } from '#shared/types/note'
import { createError } from 'nuxt/server'
import { spaces } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { newId } from '#shared/utils/id'

export async function createSpace(userId: string, body: Pick<Space, 'name' | 'icon'>) {
	const spaceId = newId()
	const [spaceRows] = await db.batch([
		db.insert(spaces).values({ id: spaceId, name: body.name, icon: body.icon, userId }).returning(),
	])
	const space = spaceRows[0]
	if (!space) throw createError({ status: 500, statusText: 'Space not created' })
	return space
}
