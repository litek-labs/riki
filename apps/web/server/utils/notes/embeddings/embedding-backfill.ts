import type { EmbeddingProvider } from '#server/types/embeddings'
import { and, asc, eq, gt, isNull, ne, notInArray, or, sql } from 'drizzle-orm'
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
	const dimensionsMatch =
		provider.dimensions === null
			? sql`1`
			: sql`${noteEmbeddingState.dimensions} = ${provider.dimensions}`
	const matchesCurrentIndex = sql<number>`case when
		${noteEmbeddingState.status} = ${embeddingState.indexed}
		and ${noteEmbeddingState.activeGeneration} > 0
		and ${noteEmbeddingState.model} = ${provider.model}
		and ${dimensionsMatch}
		and ${noteEmbeddingState.chunkerVersion} = ${CHUNKER_VERSION}
		and ${noteEmbeddingState.activeHash} = ${noteEmbeddingState.contentHash}
		and ${noteEmbeddingState.indexedAt} is not null
		and ${noteEmbeddingState.indexedAt} >= ${notes.updatedAt}
		then 1 else 0 end`
	const rows = await db
		.select({
			id: notes.id,
			userId: notes.userId,
			content: notes.content,
			stateNoteId: noteEmbeddingState.noteId,
			status: noteEmbeddingState.status,
			model: noteEmbeddingState.model,
			dimensions: noteEmbeddingState.dimensions,
			chunkerVersion: noteEmbeddingState.chunkerVersion,
			contentHash: noteEmbeddingState.contentHash,
			activeHash: noteEmbeddingState.activeHash,
			activeGeneration: noteEmbeddingState.activeGeneration,
			indexedAt: noteEmbeddingState.indexedAt,
		})
		.from(notes)
		.leftJoin(noteEmbeddingState, eq(noteEmbeddingState.noteId, notes.id))
		.where(
			and(
				options.userId ? eq(notes.userId, options.userId) : undefined,
				ne(notes.status, noteStatus.archived),
				options.cursor ? gt(notes.id, options.cursor) : undefined,
				options.force
					? undefined
					: and(
							or(
								isNull(noteEmbeddingState.noteId),
								notInArray(noteEmbeddingState.status, [
									embeddingState.pending,
									embeddingState.processing,
								]),
							),
							eq(matchesCurrentIndex, 0),
						),
			),
		)
		.orderBy(asc(notes.id))
		.limit(options.limit)
	if (!rows.length) return { queued: 0, nextCursor: null, done: true }

	const pendingRows = await Promise.all(
		rows.map(async (row) => {
			const hash = await noteContentHash(row.content)
			const current =
				row.stateNoteId !== null &&
				row.status === embeddingState.indexed &&
				row.activeGeneration !== null &&
				row.activeGeneration > 0 &&
				row.indexedAt !== null &&
				row.model === provider.model &&
				(provider.dimensions === null || row.dimensions === provider.dimensions) &&
				row.chunkerVersion === CHUNKER_VERSION &&
				row.contentHash === hash &&
				row.activeHash === hash
			return options.force || !current ? { row, hash } : null
		}),
	)
	const pending = pendingRows.filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
	const statements = pending.map((entry) =>
		noteIndexUpsertStatement(entry.row.id, entry.row.userId, entry.hash, {
			force: options.force,
		}),
	)
	const [first, ...rest] = statements
	if (first) await db.batch([first, ...rest])
	const hasMore = rows.length === options.limit
	return {
		queued: pending.length,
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
