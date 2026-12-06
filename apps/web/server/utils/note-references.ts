import type { NoteReferencePreview, NoteReferences } from '#shared/types/note'
import type { BatchItem } from 'drizzle-orm/batch'
import { parseMarkdown } from '@comark/nuxt/parse'
import { and, eq, inArray, lte, sql } from 'drizzle-orm'
import { noteReferences, notes, user } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { readableNoteCondition } from '#server/utils/note-access'
import { cleanText } from '#shared/utils/link-preview'
import { planNoteContent } from '#shared/utils/note-content'

type NoteReferenceRow = Pick<
	typeof notes.$inferSelect,
	'id' | 'content' | 'userId' | 'spaceId' | 'visibility' | 'status' | 'updatedAt'
>

const REFERENCE_LIMIT = 50
const QUERY_CHUNK = 90

function chunk<T>(items: T[], size: number): T[][] {
	return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
		items.slice(index * size, index * size + size),
	)
}

function emptyReferences(): NoteReferences {
	return { outgoing: [], incoming: [] }
}

function referencePreview(note: NoteReferenceRow): NoteReferencePreview {
	return {
		id: note.id,
		excerpt: cleanText(note.content, 200) ?? '',
		userId: note.userId,
		spaceId: note.spaceId,
		visibility: note.visibility,
		status: note.status,
		updatedAt: note.updatedAt,
	}
}

async function readableReferenceIds(userId: string, ids: string[]): Promise<Set<string>> {
	const readable = new Set<string>()
	for (const part of chunk([...new Set(ids)], QUERY_CHUNK)) {
		const rows = await db
			.select({ id: notes.id })
			.from(notes)
			.innerJoin(user, eq(user.id, notes.userId))
			.where(
				and(
					inArray(notes.id, part),
					readableNoteCondition(userId, {
						includeOthers: true,
						excludeArchivedOthers: true,
					}),
					eq(user.banned, false),
				),
			)
		for (const row of rows) readable.add(row.id)
	}
	return readable
}

export async function noteReferenceIdsForContent(content: string): Promise<string[]> {
	const document = await parseMarkdown(content).catch(() => null)
	return document ? planNoteContent(document).referenceIds : []
}

export async function resolveNoteReferenceIds(userId: string, content: string): Promise<string[]> {
	const ids = [...new Set(await noteReferenceIdsForContent(content))].slice(0, REFERENCE_LIMIT)
	if (!ids.length) return []
	const readable = await readableReferenceIds(userId, ids)
	return ids.filter((id) => readable.has(id))
}

export async function resolveReadableReferenceIds(
	userId: string,
	ids: string[],
): Promise<Set<string>> {
	return readableReferenceIds(userId, ids)
}

export function noteReferenceStatements(
	sourceNoteId: string,
	targetIds: string[],
): BatchItem<'sqlite'>[] {
	if (!targetIds.length) return []
	return [
		db
			.insert(noteReferences)
			.values(targetIds.map((targetNoteId) => ({ sourceNoteId, targetNoteId })))
			.onConflictDoNothing(),
	]
}

export function noteReferenceSyncStatements(
	sourceNoteId: string,
	targetIds: string[],
): BatchItem<'sqlite'>[] {
	return [
		db.delete(noteReferences).where(eq(noteReferences.sourceNoteId, sourceNoteId)),
		...noteReferenceStatements(sourceNoteId, targetIds),
	]
}

export function noteReferenceInsertStatements(
	rows: { sourceNoteId: string; targetNoteId: string }[],
): BatchItem<'sqlite'>[] {
	return chunk(rows, REFERENCE_LIMIT).map((part) =>
		db.insert(noteReferences).values(part).onConflictDoNothing(),
	)
}

export async function referencesForNotes(
	noteIds: string[],
	viewerId: string | null,
): Promise<Map<string, NoteReferences>> {
	const ids = [...new Set(noteIds)]
	const byNote = new Map(ids.map((id) => [id, emptyReferences()]))
	if (!ids.length) return byNote

	for (const part of chunk(ids, QUERY_CHUNK)) {
		const outgoingRanked = db
			.select({
				sourceNoteId: noteReferences.sourceNoteId,
				id: notes.id,
				content: notes.content,
				userId: notes.userId,
				spaceId: notes.spaceId,
				visibility: notes.visibility,
				status: notes.status,
				updatedAt: notes.updatedAt,
				rank: sql<number>`row_number() over (partition by ${noteReferences.sourceNoteId} order by ${notes.updatedAt} desc)`.as(
					'reference_rank',
				),
			})
			.from(noteReferences)
			.innerJoin(notes, eq(notes.id, noteReferences.targetNoteId))
			.innerJoin(user, eq(user.id, notes.userId))
			.where(
				and(
					inArray(noteReferences.sourceNoteId, part),
					readableNoteCondition(viewerId, {
						includeOthers: true,
						excludeArchivedOthers: true,
					}),
					eq(user.banned, false),
				),
			)
			.as('outgoing_reference_rank')

		const incomingRanked = db
			.select({
				targetNoteId: noteReferences.targetNoteId,
				id: notes.id,
				content: notes.content,
				userId: notes.userId,
				spaceId: notes.spaceId,
				visibility: notes.visibility,
				status: notes.status,
				updatedAt: notes.updatedAt,
				rank: sql<number>`row_number() over (partition by ${noteReferences.targetNoteId} order by ${notes.updatedAt} desc)`.as(
					'reference_rank',
				),
			})
			.from(noteReferences)
			.innerJoin(notes, eq(notes.id, noteReferences.sourceNoteId))
			.innerJoin(user, eq(user.id, notes.userId))
			.where(
				and(
					inArray(noteReferences.targetNoteId, part),
					readableNoteCondition(viewerId, {
						includeOthers: true,
						excludeArchivedOthers: true,
					}),
					eq(user.banned, false),
				),
			)
			.as('incoming_reference_rank')

		const [outgoing, incoming] = await Promise.all([
			db
				.select({
					sourceNoteId: outgoingRanked.sourceNoteId,
					id: outgoingRanked.id,
					content: outgoingRanked.content,
					userId: outgoingRanked.userId,
					spaceId: outgoingRanked.spaceId,
					visibility: outgoingRanked.visibility,
					status: outgoingRanked.status,
					updatedAt: outgoingRanked.updatedAt,
				})
				.from(outgoingRanked)
				.where(lte(outgoingRanked.rank, REFERENCE_LIMIT)),
			db
				.select({
					targetNoteId: incomingRanked.targetNoteId,
					id: incomingRanked.id,
					content: incomingRanked.content,
					userId: incomingRanked.userId,
					spaceId: incomingRanked.spaceId,
					visibility: incomingRanked.visibility,
					status: incomingRanked.status,
					updatedAt: incomingRanked.updatedAt,
				})
				.from(incomingRanked)
				.where(lte(incomingRanked.rank, REFERENCE_LIMIT)),
		])

		for (const row of outgoing) {
			byNote.get(row.sourceNoteId)?.outgoing.push(referencePreview(row))
		}
		for (const row of incoming) {
			byNote.get(row.targetNoteId)?.incoming.push(referencePreview(row))
		}
	}

	for (const references of byNote.values()) {
		references.outgoing = references.outgoing
			.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
			.slice(0, REFERENCE_LIMIT)
		references.incoming = references.incoming
			.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
			.slice(0, REFERENCE_LIMIT)
	}
	return byNote
}
