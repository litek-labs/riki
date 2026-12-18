import type { SQL } from 'drizzle-orm'
import { and, eq, ne, or } from 'drizzle-orm'
import { notes } from '#server/db/schemas'
import { noteStatus, noteVisibility } from '#shared/types/note'

export function readableNoteCondition(
	userId: string | null,
	options: { includeOthers?: boolean; excludeArchivedOthers?: boolean } = {},
): SQL {
	const { includeOthers = false, excludeArchivedOthers = false } = options
	if (!userId) {
		const anon = eq(notes.visibility, noteVisibility.public)
		return excludeArchivedOthers ? and(anon, ne(notes.status, noteStatus.archived))! : anon
	}
	if (!includeOthers) return eq(notes.userId, userId)
	const others = [ne(notes.userId, userId), ne(notes.visibility, noteVisibility.private)]
	if (excludeArchivedOthers) others.push(ne(notes.status, noteStatus.archived))
	return or(eq(notes.userId, userId), and(...others)!)!
}
