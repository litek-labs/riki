import type { createNote } from '#server/services/notes/note-create'
import type { deleteNote } from '#server/services/notes/note-delete'
import type { updateNote } from '#server/services/notes/note-update'
import type { ObjectStorageConfig } from '#server/types/storage'
import type { McpAuthContext } from './auth'
import type { McpServer } from '@modelcontextprotocol/server'
import * as z from 'zod'
import { mapNote, noteGetOutputSchema } from './read-tools'
import { runAuthorizedTool } from './run-tool'
import { requiredNoteUpdatePermissions } from '#server/utils/notes/note-permissions'
import {
	createNoteBodySchema,
	hasNoteUpdateFields,
	noteContentInputSchema,
	noteIdSchema,
	noteStatus,
	updateNoteBodyFieldsSchema,
} from '#shared/types/note'

export interface McpWriteDependencies {
	storage: ObjectStorageConfig
	createNote: typeof createNote
	updateNote: typeof updateNote
	deleteNote: typeof deleteNote
}

const maxNoteContentLength = 100_000

export const noteCreateInputSchema = createNoteBodySchema.omit({ id: true, status: true }).extend({
	content: noteContentInputSchema
		.max(maxNoteContentLength)
		.describe('Note content in Markdown. May be empty when attachmentIds is non-empty.'),
})

export const noteUpdateInputSchema = updateNoteBodyFieldsSchema
	.omit({ updatedAt: true })
	.extend({
		id: noteIdSchema.describe('Note id.'),
		content: noteContentInputSchema
			.max(maxNoteContentLength)
			.optional()
			.describe('Replacement note content in Markdown. May be empty if an attachment remains.'),
	})
	.refine(hasNoteUpdateFields, { message: 'Empty update' })

export const noteDeleteInputSchema = z.object({
	id: noteIdSchema.describe('Note id.'),
})

export const noteDeleteOutputSchema = z.object({
	id: z.string(),
	deleted: z.literal(true),
})

export function registerWriteTools(
	server: McpServer,
	context: McpAuthContext | null,
	deps: McpWriteDependencies,
) {
	server.registerTool(
		'note_create',
		{
			title: 'Create note',
			description: 'Create a note owned by the authenticated user. Requires notes:create.',
			inputSchema: noteCreateInputSchema,
			outputSchema: noteGetOutputSchema,
			annotations: {
				readOnlyHint: false,
				destructiveHint: false,
				idempotentHint: false,
				openWorldHint: false,
			},
		},
		async (input) =>
			runAuthorizedTool(context, { notes: ['create'] }, async (authorized) => {
				const { note } = await deps.createNote(authorized.userId, {
					...input,
					status: noteStatus.normal,
				})
				return mapNote(note)
			}),
	)

	server.registerTool(
		'note_update',
		{
			title: 'Update note',
			description:
				'Update a note owned by the authenticated user. Content and attachments require notes:edit; status, space, and visibility require notes:organize.',
			inputSchema: noteUpdateInputSchema,
			outputSchema: noteGetOutputSchema,
			annotations: {
				readOnlyHint: false,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async (input) => {
			const { id, ...body } = input
			return runAuthorizedTool(context, requiredNoteUpdatePermissions(body), async (authorized) =>
				mapNote(await deps.updateNote(id, authorized.userId, body, deps.storage)),
			)
		},
	)

	server.registerTool(
		'note_delete',
		{
			title: 'Delete note',
			description:
				'Permanently delete a note owned by the authenticated user. Requires general:delete. Use note_update with status archived to archive it instead.',
			inputSchema: noteDeleteInputSchema,
			outputSchema: noteDeleteOutputSchema,
			annotations: {
				readOnlyHint: false,
				destructiveHint: true,
				idempotentHint: false,
				openWorldHint: false,
			},
		},
		async ({ id }) =>
			runAuthorizedTool(context, { general: ['delete'] }, async (authorized) => {
				await deps.deleteNote(id, authorized.userId, deps.storage)
				return { id, deleted: true as const }
			}),
	)
}
