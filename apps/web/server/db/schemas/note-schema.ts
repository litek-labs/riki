import type { LinkPreview } from '#shared/types/link-preview'
import type { ViewFilter } from '#shared/types/view'
import { sql } from 'drizzle-orm'
import {
	blob,
	index,
	integer,
	primaryKey,
	sqliteTable,
	text,
	uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { user } from './auth-schema'
import { defaultSpaceIcon, defaultViewIcon, entityIconValues } from '#shared/types/icon'
import {
	noteStatus,
	noteStatusValues,
	noteVisibility,
	noteVisibilityValues,
} from '#shared/types/note'
import { sidebarKindValues } from '#shared/types/view'
import { newId } from '#shared/utils/id'

export const notes = sqliteTable(
	'notes',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => newId()),
		content: text('content').notNull(),
		linkPreviews: text('link_previews', { mode: 'json' })
			.$type<Record<string, LinkPreview>>()
			.notNull()
			.default(sql`'{}'`),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		spaceId: text('space_id').references(() => spaces.id, { onDelete: 'set null' }),
		visibility: text('visibility', { enum: noteVisibilityValues })
			.notNull()
			.default(noteVisibility.private),
		status: text('status', { enum: noteStatusValues }).notNull().default(noteStatus.normal),
		createdAt: integer('created_at', { mode: 'timestamp_ms' })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.notNull(),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.$onUpdate(() => new Date())
			.notNull(),
	},
	(table) => [
		index('notes_userId_idx').on(table.userId),
		index('notes_spaceId_idx').on(table.spaceId),
		index('notes_updatedAt_idx').on(table.updatedAt),
	],
)

export const attachments = sqliteTable(
	'attachments',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => newId()),
		noteId: text('note_id').references(() => notes.id, { onDelete: 'cascade' }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		filename: text('filename').notNull(),
		contentType: text('content_type').notNull(),
		size: integer('size').notNull().default(0),
		storageKey: text('storage_key').notNull(),
		url: text('url').notNull(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.notNull(),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.$onUpdate(() => new Date())
			.notNull(),
	},
	(table) => [
		index('attachments_noteId_idx').on(table.noteId),
		index('attachments_userId_idx').on(table.userId),
	],
)

export const spaces = sqliteTable(
	'spaces',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => newId()),
		name: text('name').notNull(),
		icon: text('icon', { enum: entityIconValues }).notNull().default(defaultSpaceIcon),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		createdAt: integer('created_at', { mode: 'timestamp_ms' })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.notNull(),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.$onUpdate(() => new Date())
			.notNull(),
	},
	(table) => [index('spaces_userId_idx').on(table.userId)],
)

export const tags = sqliteTable(
	'tags',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => newId()),
		name: text('name').notNull(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		createdAt: integer('created_at', { mode: 'timestamp_ms' })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.notNull(),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.$onUpdate(() => new Date())
			.notNull(),
	},
	(table) => [
		uniqueIndex('tags_user_name_lower_unique').on(table.userId, sql`lower(${table.name})`),
		index('tags_userId_idx').on(table.userId),
	],
)

export const noteTags = sqliteTable(
	'note_tags',
	{
		noteId: text('note_id')
			.notNull()
			.references(() => notes.id, { onDelete: 'cascade' }),
		tagId: text('tag_id')
			.notNull()
			.references(() => tags.id, { onDelete: 'cascade' }),
	},
	(table) => [
		primaryKey({ columns: [table.noteId, table.tagId] }),
		index('noteTags_tagId_idx').on(table.tagId),
	],
)

export const noteReferences = sqliteTable(
	'note_references',
	{
		sourceNoteId: text('source_note_id')
			.notNull()
			.references(() => notes.id, { onDelete: 'cascade' }),
		targetNoteId: text('target_note_id')
			.notNull()
			.references(() => notes.id, { onDelete: 'cascade' }),
	},
	(table) => [
		primaryKey({ columns: [table.sourceNoteId, table.targetNoteId] }),
		index('note_references_target_note_id_idx').on(table.targetNoteId),
	],
)

export const views = sqliteTable(
	'views',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => newId()),
		name: text('name').notNull(),
		icon: text('icon', { enum: entityIconValues }).notNull().default(defaultViewIcon),
		filter: text('filter', { mode: 'json' }).$type<ViewFilter>().notNull(),
		position: integer('position').notNull().default(0),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		createdAt: integer('created_at', { mode: 'timestamp_ms' })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.notNull(),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.$onUpdate(() => new Date())
			.notNull(),
	},
	(table) => [
		uniqueIndex('views_user_name_unique').on(table.userId, table.name),
		index('views_userId_idx').on(table.userId),
	],
)

export const sidebar = sqliteTable(
	'sidebar',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => newId()),
		kind: text('kind', { enum: sidebarKindValues }).notNull(),
		targetId: text('target_id').notNull(),
		position: integer('position').notNull(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		createdAt: integer('created_at', { mode: 'timestamp_ms' })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.notNull(),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.$onUpdate(() => new Date())
			.notNull(),
	},
	(table) => [
		uniqueIndex('sidebar_user_kind_target_unique').on(table.userId, table.kind, table.targetId),
		index('sidebar_user_position_idx').on(table.userId, table.position),
	],
)

export const noteEmbeddingState = sqliteTable(
	'note_embedding_state',
	{
		noteId: text('note_id')
			.primaryKey()
			.references(() => notes.id, { onDelete: 'cascade' }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		contentHash: text('content_hash').notNull(),
		activeHash: text('active_hash'),
		status: text('status', { enum: embeddingStateValues })
			.notNull()
			.default(embeddingState.pending),
		activeGeneration: integer('active_generation').notNull().default(0),
		model: text('model'),
		dimensions: integer('dimensions'),
		chunkerVersion: text('chunker_version').notNull(),
		attempts: integer('attempts').notNull().default(0),
		nextRetryAt: integer('next_retry_at', { mode: 'timestamp_ms' }),
		processingAt: integer('processing_at', { mode: 'timestamp_ms' }),
		claimToken: text('claim_token'),
		lastErrorCode: text('last_error_code'),
		indexedAt: integer('indexed_at', { mode: 'timestamp_ms' }),
		createdAt: integer('created_at', { mode: 'timestamp_ms' })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.notNull(),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.$onUpdate(() => new Date())
			.notNull(),
	},
	(table) => [
		index('noteEmbeddingState_userId_status_idx').on(table.userId, table.status),
		index('noteEmbeddingState_status_nextRetryAt_idx').on(table.status, table.nextRetryAt),
		index('noteEmbeddingState_status_processingAt_idx').on(table.status, table.processingAt),
	],
)

export const noteChunks = sqliteTable(
	'note_chunks',
	{
		noteId: text('note_id')
			.notNull()
			.references(() => notes.id, { onDelete: 'cascade' }),
		generation: integer('generation').notNull(),
		chunkIndex: integer('chunk_index').notNull(),
		embedding: blob('embedding', { mode: 'buffer' }).notNull(),
	},
	(table) => [primaryKey({ columns: [table.noteId, table.generation, table.chunkIndex] })],
)
