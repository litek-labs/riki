import { and, eq, getColumns } from 'drizzle-orm'
import { notes, user } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { readableNoteCondition } from '#server/utils/note-access'
import { apiKeyFromHeaders, getSessionUser, requireApiKey } from '#server/utils/session'
import { cleanText } from '#shared/utils/link-preview'

defineRouteMeta({
	openAPI: {
		security: [{ apiKey: [] }, {}],
		tags: ['Notes'],
		description:
			'Returns a compact preview of one note for an internal reference. Missing and unreadable notes both return 404.',
		parameters: [
			{
				name: 'id',
				in: 'path',
				required: true,
				schema: { type: 'string' },
				description: 'Note id.',
			},
		],
		responses: {
			200: {
				description: 'The note preview.',
				content: {
					'application/json': {
						schema: {
							type: 'object',
							required: ['id', 'excerpt', 'userId', 'spaceId', 'visibility', 'status', 'updatedAt'],
							properties: {
								id: { type: 'string' },
								excerpt: { type: 'string' },
								userId: { type: 'string' },
								spaceId: { type: ['string', 'null'] },
								visibility: {
									type: 'string',
									enum: ['private', 'protected', 'public'],
								},
								status: {
									type: 'string',
									enum: ['normal', 'later', 'pinned', 'archived'],
								},
								updatedAt: { type: 'string', format: 'date-time' },
							},
						},
					},
				},
			},
			404: {
				description: 'The note is missing or not visible to you.',
				content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
			},
		},
	},
})

export default defineEventHandler(async (event) => {
	const viewer = apiKeyFromHeaders(event.headers)
		? await requireApiKey(event, { notes: ['read'] })
		: await getSessionUser(event)
	const id = getRouterParam(event, 'id')
	if (!id) throw createError({ statusCode: 404, statusMessage: 'Note not found' })

	const [note] = await db
		.select(getColumns(notes))
		.from(notes)
		.innerJoin(user, eq(user.id, notes.userId))
		.where(
			and(
				eq(notes.id, id),
				readableNoteCondition(viewer?.id ?? null, {
					includeOthers: true,
					excludeArchivedOthers: true,
				}),
				eq(user.banned, false),
			),
		)
		.limit(1)

	if (!note) throw createError({ statusCode: 404, statusMessage: 'Note not found' })
	return {
		id: note.id,
		excerpt: cleanText(note.content, 200) ?? '',
		userId: note.userId,
		spaceId: note.spaceId,
		visibility: note.visibility,
		status: note.status,
		updatedAt: note.updatedAt,
	}
})
