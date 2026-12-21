import type { NoteAttachment } from '#shared/types/attachment'
import type { ListNotesQuery, ListNotesResponse, NoteListItem } from '#shared/types/note'
import type { SpaceListItem } from '#shared/types/space'
import type { TagListItem } from '#shared/types/tag'
import type { View } from '#shared/types/view'
import type { McpAuthContext } from './auth'
import type { McpServer } from '@modelcontextprotocol/server'
import * as z from 'zod'
import { runAuthorizedTool } from './run-tool'
import { entityIconSchema } from '#shared/types/icon'
import { noteCursorSchema, noteSort, noteStatus, noteVisibility } from '#shared/types/note'
import { viewFilterSchema } from '#shared/types/view'
import { cleanText } from '#shared/utils/link-preview'

export type McpReadNoteRecord = Omit<NoteListItem, 'linkPreviews' | 'userId' | 'references'>

export interface McpReadDependencies {
	getOwnedNote(id: string, userId: string): Promise<McpReadNoteRecord>
	listNotes(userId: string, query: ListNotesQuery): Promise<ListNotesResponse>
	listTags?(userId: string, query: { q?: string; limit: number }): Promise<TagListItem[]>
	listSpaces?(userId: string): Promise<SpaceListItem[]>
	listViews?(userId: string): Promise<View[]>
}

const boundedIdSchema = z.string().trim().min(1).max(64)

export const noteGetInputSchema = z.object({
	id: boundedIdSchema.describe('Note id.'),
})

export const noteListInputSchema = z.object({
	limit: z.number().int().min(1).max(50).default(20).describe('Page size (1-50).'),
	cursor: noteCursorSchema.optional().describe('Opaque cursor from a previous note_list result.'),
	sort: z.enum(noteSort).default(noteSort.createdDesc).describe('Result order.'),
	status: z
		.array(z.enum(noteStatus))
		.max(4)
		.optional()
		.describe('Only notes with one of these statuses.'),
	spaceId: boundedIdSchema.optional().describe('Only notes in this space.'),
	tagIds: z.array(boundedIdSchema).max(50).optional().describe('Only notes having all these tags.'),
	q: z.string().trim().min(1).max(200).optional().describe('Content substring to match.'),
})

export const noteSearchInputSchema = z.object({
	q: z.string().trim().min(1).max(200).describe('Search query matched by keyword and meaning.'),
	limit: z
		.number()
		.int()
		.min(1)
		.max(50)
		.default(20)
		.describe('Maximum number of notes to return (1-50).'),
	status: z
		.array(z.enum(noteStatus))
		.max(4)
		.optional()
		.describe('Only notes with one of these statuses.'),
	spaceId: boundedIdSchema.optional().describe('Only notes in this space.'),
	tagIds: z.array(boundedIdSchema).max(50).optional().describe('Only notes having all these tags.'),
})

const isoDateSchema = z.string().describe('ISO 8601 timestamp.')

const noteAttachmentSchema = z.object({
	id: z.string(),
	filename: z.string(),
	contentType: z.string(),
	size: z.number().int().nonnegative(),
	url: z.string(),
	createdAt: isoDateSchema,
	updatedAt: isoDateSchema,
})

export const noteGetOutputSchema = z.object({
	id: z.string(),
	content: z.string(),
	status: z.enum(noteStatus),
	visibility: z.enum(noteVisibility),
	spaceId: z.string().nullable(),
	tagIds: z.array(z.string()),
	attachments: z.array(noteAttachmentSchema),
	createdAt: isoDateSchema,
	updatedAt: isoDateSchema,
})

const noteListItemSchema = z.object({
	id: z.string(),
	excerpt: z.string(),
	status: z.enum(noteStatus),
	visibility: z.enum(noteVisibility),
	spaceId: z.string().nullable(),
	tagIds: z.array(z.string()),
	createdAt: isoDateSchema,
	updatedAt: isoDateSchema,
})

export const noteListOutputSchema = z.object({
	items: z.array(noteListItemSchema),
	nextCursor: z.string().nullable(),
	total: z.number().int().nonnegative(),
})

export const noteSearchOutputSchema = z.object({
	items: z.array(noteListItemSchema),
	total: z.number().int().nonnegative(),
})

export const tagListInputSchema = z.object({
	q: z.string().trim().max(64).optional().describe('Substring match against the tag name.'),
	limit: z.number().int().min(1).max(50).default(20).describe('Maximum number of tags to return.'),
})

const tagListItemSchema = z.object({
	id: z.string(),
	name: z.string(),
	usageCount: z.number().int().nonnegative(),
})

export const tagListOutputSchema = z.object({
	items: z.array(tagListItemSchema),
})

export const spaceListInputSchema = z.object({})

const spaceListItemSchema = z.object({
	id: z.string(),
	name: z.string(),
	icon: entityIconSchema,
	noteCount: z.number().int().nonnegative(),
})

export const spaceListOutputSchema = z.object({
	items: z.array(spaceListItemSchema),
})

export const viewListInputSchema = z.object({})

const viewListItemSchema = z.object({
	id: z.string(),
	name: z.string(),
	icon: entityIconSchema,
	filter: viewFilterSchema,
	position: z.number().int().nonnegative(),
	createdAt: isoDateSchema,
	updatedAt: isoDateSchema,
})

export const viewListOutputSchema = z.object({
	items: z.array(viewListItemSchema),
})

function mapAttachment(attachment: NoteAttachment) {
	return {
		id: attachment.id,
		filename: attachment.filename,
		contentType: attachment.contentType,
		size: attachment.size,
		url: attachment.url,
		createdAt: attachment.createdAt.toISOString(),
		updatedAt: attachment.updatedAt.toISOString(),
	}
}

export function mapNote(note: McpReadNoteRecord) {
	return {
		id: note.id,
		content: note.content,
		status: note.status,
		visibility: note.visibility,
		spaceId: note.spaceId,
		tagIds: note.tagIds,
		attachments: note.attachments.map(mapAttachment),
		createdAt: note.createdAt.toISOString(),
		updatedAt: note.updatedAt.toISOString(),
	}
}

function mapListItem(item: NoteListItem) {
	return {
		id: item.id,
		excerpt: cleanText(item.content, 200) ?? '',
		status: item.status,
		visibility: item.visibility,
		spaceId: item.spaceId,
		tagIds: item.tagIds,
		createdAt: item.createdAt.toISOString(),
		updatedAt: item.updatedAt.toISOString(),
	}
}

function mapView(view: View) {
	return {
		id: view.id,
		name: view.name,
		icon: view.icon,
		filter: view.filter,
		position: view.position,
		createdAt: view.createdAt.toISOString(),
		updatedAt: view.updatedAt.toISOString(),
	}
}

export function registerReadTools(
	server: McpServer,
	context: McpAuthContext | null,
	deps: McpReadDependencies,
) {
	server.registerTool(
		'note_get',
		{
			title: 'Get note',
			description: 'Get one note owned by the authenticated user.',
			inputSchema: noteGetInputSchema,
			outputSchema: noteGetOutputSchema,
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ id }) =>
			runAuthorizedTool(context, { general: ['read'] }, async (authorized) => {
				const note = await deps.getOwnedNote(id, authorized.userId)
				return mapNote(note)
			}),
	)

	server.registerTool(
		'note_list',
		{
			title: 'List notes',
			description:
				'List notes owned by the authenticated user with optional filters. Returns excerpts.',
			inputSchema: noteListInputSchema,
			outputSchema: noteListOutputSchema,
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async (input) =>
			runAuthorizedTool(context, { general: ['read'] }, async (authorized) => {
				const result = await deps.listNotes(authorized.userId, {
					...input,
					semantic: false,
				})
				return {
					items: result.items.map(mapListItem),
					nextCursor: result.nextCursor,
					total: result.total,
				}
			}),
	)

	server.registerTool(
		'note_search',
		{
			title: 'Search notes',
			description:
				'Search notes owned by the authenticated user with hybrid keyword and semantic ranking, falling back to keyword search. Returns excerpts.',
			inputSchema: noteSearchInputSchema,
			outputSchema: noteSearchOutputSchema,
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async (input) =>
			runAuthorizedTool(context, { general: ['read'] }, async (authorized) => {
				const result = await deps.listNotes(authorized.userId, {
					...input,
					sort: noteSort.createdDesc,
					semantic: true,
				})
				return { items: result.items.map(mapListItem), total: result.total }
			}),
	)

	if (deps.listTags) {
		const listTags = deps.listTags
		server.registerTool(
			'tag_list',
			{
				title: 'List tags',
				description:
					'List tags owned by the authenticated user with usage counts. Results are ordered by usage.',
				inputSchema: tagListInputSchema,
				outputSchema: tagListOutputSchema,
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async (input) =>
				runAuthorizedTool(context, { general: ['read'] }, async (authorized) => ({
					items: await listTags(authorized.userId, input),
				})),
		)
	}

	if (deps.listSpaces) {
		const listSpaces = deps.listSpaces
		server.registerTool(
			'space_list',
			{
				title: 'List spaces',
				description:
					'List spaces owned by the authenticated user with note counts. Results are ordered by name.',
				inputSchema: spaceListInputSchema,
				outputSchema: spaceListOutputSchema,
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async () =>
				runAuthorizedTool(context, { general: ['read'] }, async (authorized) => ({
					items: await listSpaces(authorized.userId),
				})),
		)
	}

	if (deps.listViews) {
		const listViews = deps.listViews
		server.registerTool(
			'view_list',
			{
				title: 'List views',
				description:
					'List saved views owned by the authenticated user in sidebar order. Filters are normalized.',
				inputSchema: viewListInputSchema,
				outputSchema: viewListOutputSchema,
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async () =>
				runAuthorizedTool(context, { general: ['read'] }, async (authorized) => ({
					items: (await listViews(authorized.userId)).map(mapView),
				})),
		)
	}
}
