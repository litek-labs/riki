import type { SQL } from 'drizzle-orm'
import { and, eq, ne, or } from 'drizzle-orm'
import { notes } from '#server/db/schemas'
import { noteStatus, noteVisibility } from '#shared/types/note'

export function readableNoteCondition(
	viewerId: string | null,
	options: { includeOthers?: boolean; excludeArchivedOthers?: boolean } = {},
): SQL {
	const { includeOthers = false, excludeArchivedOthers = false } = options
	if (!viewerId) {
		const anon = eq(notes.visibility, noteVisibility.public)
		return excludeArchivedOthers ? and(anon, ne(notes.status, noteStatus.archived))! : anon
	}
	if (!includeOthers) return eq(notes.userId, viewerId)
	const others = [ne(notes.userId, viewerId), ne(notes.visibility, noteVisibility.private)]
	if (excludeArchivedOthers) others.push(ne(notes.status, noteStatus.archived))
	return or(eq(notes.userId, viewerId), and(...others)!)!
}
