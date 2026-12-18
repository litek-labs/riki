import { and, eq } from 'drizzle-orm'
import { createError } from 'nuxt/server'
import { user } from '#server/db/schemas'
import { db } from '#server/utils/db'

export async function getUserProfile(usernameInput: string | undefined) {
	const username = usernameInput?.toLowerCase()
	if (!username) throw createError({ status: 404, statusText: 'User not found' })

	const [profile] = await db
		.select({
			id: user.id,
			name: user.name,
			username: user.username,
			displayUsername: user.displayUsername,
			image: user.image,
			createdAt: user.createdAt,
		})
		.from(user)
		.where(and(eq(user.username, username), eq(user.banned, false)))

	if (!profile) throw createError({ status: 404, statusText: 'User not found' })
	return profile
}
