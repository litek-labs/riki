import { and, eq, inArray, sql } from 'drizzle-orm'
import { createError } from 'nuxt/server'
import { noteTags, tags } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { normalizeTagName } from '#shared/utils/tag'

export function dedupeTagNames(tagNames: string[]): string[] {
	const deduped = new Map<string, string>()
	for (const raw of tagNames) {
		const name = normalizeTagName(raw)
		if (!name) continue
		const key = name.toLowerCase()
		if (!deduped.has(key)) deduped.set(key, name)
	}
	return [...deduped.values()]
}

async function ensureTags(userId: string, tagNames: string[]): Promise<void> {
	const [first, ...rest] = tagNames
	if (!first) return
	await db.batch([
		db.insert(tags).values({ userId, name: first }).onConflictDoNothing(),
		...rest.map((name) => db.insert(tags).values({ userId, name }).onConflictDoNothing()),
	])
}

async function resolveTagIds(userId: string, tagNames: string[]): Promise<string[]> {
	if (!tagNames.length) return []
	const rows = await db
		.select({ id: tags.id, name: tags.name })
		.from(tags)
		.where(
			and(
				eq(tags.userId, userId),
				inArray(
					sql`lower(${tags.name})`,
					tagNames.map((name) => name.toLowerCase()),
				),
			),
		)
	const byKey = new Map(rows.map((tag) => [tag.name.toLowerCase(), tag.id]))
	return tagNames.map((name) => {
		const id = byKey.get(name.toLowerCase())
		if (!id) throw createError({ status: 500, statusText: 'Failed to resolve tag' })
		return id
	})
}

export async function resolveTagIdsForNames(userId: string, tagNames: string[]): Promise<string[]> {
	const deduped = dedupeTagNames(tagNames)
	await ensureTags(userId, deduped)
	return resolveTagIds(userId, deduped)
}

export async function resolveTagIdsForNamesBulk(
	userId: string,
	tagNames: string[],
): Promise<Map<string, string>> {
	const deduped = dedupeTagNames(tagNames)
	if (!deduped.length) return new Map()
	await ensureTags(userId, deduped)
	const rows = await db
		.select({ id: tags.id, name: tags.name })
		.from(tags)
		.where(eq(tags.userId, userId))
	return new Map(rows.map((tag) => [tag.name.toLowerCase(), tag.id]))
}

export function tagLinkInserts(noteId: string, tagIds: string[]) {
	return tagIds.map((tagId) => db.insert(noteTags).values({ noteId, tagId }).onConflictDoNothing())
}

export async function tagIdsForNote(noteId: string): Promise<string[]> {
	const rows = await db
		.select({ tagId: noteTags.tagId })
		.from(noteTags)
		.where(eq(noteTags.noteId, noteId))
	return rows.map((row) => row.tagId)
}

export async function tagIdsForNotes(noteIds: string[]): Promise<Map<string, string[]>> {
	if (!noteIds.length) return new Map()
	const rows = await db
		.select({ noteId: noteTags.noteId, tagId: noteTags.tagId })
		.from(noteTags)
		.where(inArray(noteTags.noteId, noteIds))
	const byNote = new Map<string, string[]>()
	for (const row of rows) {
		const list = byNote.get(row.noteId)
		if (list) list.push(row.tagId)
		else byNote.set(row.noteId, [row.tagId])
	}
	return byNote
}
