import type { EmbeddingProvider } from '#server/types/embeddings'
import { and, asc, eq, gt, isNull, ne, not, or } from 'drizzle-orm'
import { CHUNKER_VERSION } from './embedding-chunk'
import { noteIndexUpsertStatement } from './embedding-index-store'
import { noteContentHash } from './embedding-normalize'
import { getEmbeddingProvider } from './embedding-provider'
import { noteEmbeddingState, notes } from '#server/db/schemas'
import { db } from '#server/utils/db'
import { embeddingState } from '#shared/types/embedding'
import { noteStatus } from '#shared/types/note'

const BACKFILL_PAGE = 50

export interface IndexBackfillPage {
	queued: number
	nextCursor: string | null
	done: boolean
}

export async function enqueueMissingNoteIndexPage(
	provider: EmbeddingProvider,
	options: {
		userId?: string
		cursor?: string | null
		limit: number
		force?: boolean
	},
): Promise<IndexBackfillPage> {
	const matchesCurrentIndex = and(
		eq(noteEmbeddingState.status, embeddingState.indexed),
		eq(noteEmbeddingState.model, provider.model),
		eq(noteEmbeddingState.chunkerVersion, CHUNKER_VERSION),
		provider.dimensions === null
			? undefined
			: eq(noteEmbeddingState.dimensions, provider.dimensions),
	)
	const rows = await db
		.select({ id: notes.id, userId: notes.userId, content: notes.content })
		.from(notes)
		.leftJoin(noteEmbeddingState, eq(noteEmbeddingState.noteId, notes.id))
		.where(
			and(
				options.userId ? eq(notes.userId, options.userId) : undefined,
				ne(notes.status, noteStatus.archived),
				options.cursor ? gt(notes.id, options.cursor) : undefined,
				options.force
					? undefined
					: or(isNull(noteEmbeddingState.noteId), not(matchesCurrentIndex!)),
			),
		)
		.orderBy(asc(notes.id))
		.limit(options.limit)
	if (!rows.length) return { queued: 0, nextCursor: null, done: true }
	const statements = await Promise.all(
		rows.map(async (row) =>
			noteIndexUpsertStatement(row.id, row.userId, await noteContentHash(row.content)),
		),
	)
	const [first, ...rest] = statements
	if (first) await db.batch([first, ...rest])
	const hasMore = rows.length === options.limit
	return {
		queued: rows.length,
		nextCursor: hasMore ? rows[rows.length - 1]!.id : null,
		done: !hasMore,
	}
}

export async function enqueueMissingNoteIndexes(): Promise<number> {
	const provider = getEmbeddingProvider()
	if (!provider) return 0
	let cursor: string | null = null
	let queued = 0
	for (;;) {
		const page = await enqueueMissingNoteIndexPage(provider, {
			cursor,
			limit: BACKFILL_PAGE,
		})
		queued += page.queued
		if (page.done) break
		cursor = page.nextCursor
	}
	return queued
}
