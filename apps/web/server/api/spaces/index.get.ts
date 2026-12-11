import { asc, and, eq, inArray, sql } from 'drizzle-orm'
import { notes, spaces } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { requireApiKey } from '#server/utils/session'
import { noteStatus } from '#shared/types/note'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }],
		tags: ['Spaces'],
		description:
			'Lists your spaces ordered by name. noteCount counts normal and pinned notes only.',
		responses: {
			200: {
				description: 'Your spaces.',
				content: {
					'application/json': {
						schema: { type: 'array', items: { $ref: '#/components/schemas/SpaceListItem' } },
					},
				},
			},
			401: {
				description: 'Sign-in is required.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
		},
	},
})

export default defineEventHandler(async (event) => {
	const user = await requireApiKey(event, { spaces: ['read'] })

	const rows = await db
		.select({
			id: spaces.id,
			name: spaces.name,
			icon: spaces.icon,
			noteCount: sql<number>`count(${notes.id})`,
		})
		.from(spaces)
		.leftJoin(
			notes,
			and(
				eq(notes.spaceId, spaces.id),
				eq(notes.userId, user.id),
				inArray(notes.status, [noteStatus.normal, noteStatus.pinned]),
			),
		)
		.where(eq(spaces.userId, user.id))
		.groupBy(spaces.id)
		.orderBy(asc(spaces.name))

	return rows
})
