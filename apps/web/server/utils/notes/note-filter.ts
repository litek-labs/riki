import type { ListNotesQuery, NoteStatus } from '#shared/types/note'
import type { ViewFilter } from '#shared/types/view'
import type { SQL } from 'drizzle-orm'
import {
	and,
	eq,
	exists,
	inArray,
	isNull,
	like,
	not,
	notExists,
	notInArray,
	or,
	sql,
} from 'drizzle-orm'
import { readableNoteCondition } from './note-access'
import { noteTags, notes, user } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { noteStatus } from '#shared/types/note'

type NoteFilterInput = ViewFilter & { noSpace?: boolean; noTags?: boolean }

const defaultViewStatuses = [noteStatus.normal, noteStatus.later, noteStatus.pinned]

function compact(clauses: (SQL | undefined)[]): SQL[] {
	return clauses.filter((clause): clause is SQL => clause !== undefined)
}

function tagCondition(tagIds: string[] | undefined, present: boolean): SQL | undefined {
	if (!tagIds?.length) return undefined
	const clauses = tagIds.map((tagId) => {
		const rowExists = exists(
			db
				.select({ one: sql`1` })
				.from(noteTags)
				.where(and(eq(noteTags.noteId, notes.id), eq(noteTags.tagId, tagId))),
		)
		return present ? rowExists : not(rowExists)
	})
	return and(...clauses)
}

function spaceCondition(filter: NoteFilterInput): SQL | undefined {
	const scopes = compact([
		filter.spaceIds?.length ? inArray(notes.spaceId, filter.spaceIds) : undefined,
		filter.noSpace || filter.spaceId === null ? isNull(notes.spaceId) : undefined,
		filter.spaceId ? eq(notes.spaceId, filter.spaceId) : undefined,
	])
	return scopes.length ? or(...scopes) : undefined
}

function excludedSpaceCondition(filter: NoteFilterInput): SQL | undefined {
	if (!filter.notSpaceIds?.length) return undefined
	return or(isNull(notes.spaceId), notInArray(notes.spaceId, filter.notSpaceIds))
}

function visibilityCondition(filter: NoteFilterInput): SQL | undefined {
	if (!filter.visibility?.length) return undefined
	return inArray(notes.visibility, filter.visibility)
}

function excludedVisibilityCondition(filter: NoteFilterInput): SQL | undefined {
	if (!filter.notVisibility?.length) return undefined
	return notInArray(notes.visibility, filter.notVisibility)
}

function statusCondition(filter: NoteFilterInput, defaultStatuses?: NoteStatus[]): SQL | undefined {
	const statuses = filter.status?.length ? filter.status : defaultStatuses
	return statuses?.length ? inArray(notes.status, statuses) : undefined
}

function excludedStatusCondition(filter: NoteFilterInput): SQL | undefined {
	if (!filter.notStatus?.length) return undefined
	return notInArray(notes.status, filter.notStatus)
}

export function noteKeywordCondition(query: string | undefined): SQL | undefined {
	if (!query) return undefined
	return like(notes.content, `%${query.replace(/[%_]/g, '')}%`)
}

function sharedConditions(filter: NoteFilterInput): (SQL | undefined)[] {
	return [
		spaceCondition(filter),
		excludedSpaceCondition(filter),
		tagCondition(filter.tagIds, true),
		tagCondition(filter.notTagIds, false),
		filter.noTags
			? notExists(
					db
						.select({ one: sql`1` })
						.from(noteTags)
						.where(eq(noteTags.noteId, notes.id)),
				)
			: undefined,
		visibilityCondition(filter),
		excludedVisibilityCondition(filter),
	]
}

function nestedViewCondition(
	viewIds: string[] | undefined,
	viewsById: Map<string, ViewFilter>,
	depth: number,
	negated: boolean,
): SQL | undefined {
	if (!viewIds?.length || depth >= 3) return undefined
	const nested = viewIds
		.map((id) => viewsById.get(id))
		.filter((filter): filter is ViewFilter => Boolean(filter))
	if (!nested.length) return negated ? undefined : sql`0`
	const condition = or(...nested.map((filter) => viewFilterCondition(filter, viewsById, depth + 1)))
	if (!condition) return undefined
	return negated ? not(condition) : condition
}

function viewSelectionCondition(
	viewIds: string[] | undefined,
	viewsById: Map<string, ViewFilter>,
	negated: boolean,
): SQL | undefined {
	if (!viewIds?.length) return undefined
	const selected = viewIds
		.map((id) => viewsById.get(id))
		.filter((filter): filter is ViewFilter => Boolean(filter))
	if (!selected.length) return negated ? undefined : sql`0`
	const condition = or(...selected.map((filter) => viewFilterCondition(filter, viewsById)))
	if (!condition) return undefined
	return negated ? not(condition) : condition
}

export function viewFilterCondition(
	filter: ViewFilter,
	viewsById: Map<string, ViewFilter>,
	depth = 0,
): SQL {
	const conditions = compact([
		...sharedConditions(filter),
		statusCondition(filter, defaultViewStatuses),
		excludedStatusCondition(filter),
		noteKeywordCondition(filter.q),
		nestedViewCondition(filter.viewIds, viewsById, depth, false),
		nestedViewCondition(filter.notViewIds, viewsById, depth, true),
	])
	return and(...conditions)!
}

export function buildListNoteFilter(
	query: ListNotesQuery,
	userId: string | null,
	viewsById: Map<string, ViewFilter>,
): SQL {
	const defaultStatuses = query.noTags
		? [noteStatus.normal, noteStatus.pinned]
		: [noteStatus.normal, noteStatus.later, noteStatus.pinned]
	const statusIsViewControlled =
		Boolean(query.viewIds?.length) && !query.noTags && !query.status?.length
	const conditions = compact([
		readableNoteCondition(userId, { includeOthers: Boolean(query.visibility?.length) }),
		...sharedConditions(query),
		statusIsViewControlled ? undefined : statusCondition(query, defaultStatuses),
		excludedStatusCondition(query),
		viewSelectionCondition(query.viewIds, viewsById, false),
		viewSelectionCondition(query.notViewIds, viewsById, true),
		eq(user.banned, false),
		query.username ? eq(user.username, query.username.toLowerCase()) : undefined,
	])
	return and(...conditions)!
}
