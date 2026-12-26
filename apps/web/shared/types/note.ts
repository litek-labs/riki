import type { NoteAttachment } from './attachment'
import type { EntityIcon } from './icon'
import type { LinkPreview } from './link-preview'
import * as z from 'zod'

export interface Note {
	id: string
	content: string
	linkPreviews: Record<string, LinkPreview>
	attachments: NoteAttachment[]
	userId: string
	spaceId: string | null
	visibility: NoteVisibility
	status: NoteStatus
	createdAt: Date
	updatedAt: Date
}

export interface NoteReferencePreview {
	id: string
	excerpt: string
	userId: string
	spaceId: string | null
	visibility: NoteVisibility
	status: NoteStatus
	updatedAt: Date
}

export interface NoteReferences {
	outgoing: NoteReferencePreview[]
	incoming: NoteReferencePreview[]
}

export interface Space {
	id: string
	name: string
	icon: EntityIcon
	userId: string
	createdAt: Date
	updatedAt: Date
}

export interface Tag {
	id: string
	name: string
	userId: string
	createdAt: Date
	updatedAt: Date
}

export const noteVisibility = {
	private: 'private',
	public: 'public',
	protected: 'protected',
} as const
export type NoteVisibility = (typeof noteVisibility)[keyof typeof noteVisibility]
export const noteVisibilityValues = Object.values(noteVisibility) as [
	NoteVisibility,
	...NoteVisibility[],
]

export const noteStatus = {
	normal: 'normal',
	later: 'later',
	pinned: 'pinned',
	archived: 'archived',
} as const
export type NoteStatus = (typeof noteStatus)[keyof typeof noteStatus]
export const noteStatusValues = Object.values(noteStatus) as [NoteStatus, ...NoteStatus[]]

export const noteInbox = {
	unassigned: 'unassigned',
	later: 'later',
	review: 'review',
} as const
export type NoteInbox = (typeof noteInbox)[keyof typeof noteInbox]

export const noteSort = {
	createdDesc: 'created-desc',
	createdAsc: 'created-asc',
	updatedDesc: 'updated-desc',
	updatedAsc: 'updated-asc',
} as const
export type NoteSort = (typeof noteSort)[keyof typeof noteSort]
export const noteSortValues = Object.values(noteSort) as [NoteSort, ...NoteSort[]]

export const noteIdSchema = z.string().trim().min(1).max(64)
export const noteContentInputSchema = z.string().trim()
export const noteContentSchema = noteContentInputSchema.min(1)

export const createNoteBodySchema = z.object({
	id: noteIdSchema.optional(),
	content: noteContentInputSchema,
	spaceId: z
		.string()
		.trim()
		.min(1)
		.nullish()
		.transform((value) => value ?? null),
	visibility: z.enum(noteVisibility).default(noteVisibility.private),
	status: z.enum(noteStatus).default(noteStatus.normal),
	attachmentIds: z.array(z.string().trim().min(1)).max(50).optional(),
})

export type CreateNoteInput = z.input<typeof createNoteBodySchema>

export const updateNoteBodyFieldsSchema = z.object({
	content: noteContentInputSchema.optional(),
	spaceId: z.union([z.string().trim().min(1), z.null()]).optional(),
	visibility: z.enum(noteVisibility).optional(),
	status: z.enum(noteStatus).optional(),
	updatedAt: z.number().int().positive().optional(),
	attachmentIds: z.array(z.string().trim().min(1)).max(50).optional(),
})

export type UpdateNoteBodyFields = z.output<typeof updateNoteBodyFieldsSchema>

export function hasNoteUpdateFields(body: UpdateNoteBodyFields) {
	return (
		body.content !== undefined ||
		body.spaceId !== undefined ||
		body.status !== undefined ||
		body.visibility !== undefined ||
		body.attachmentIds !== undefined
	)
}

export const updateNoteBodySchema = updateNoteBodyFieldsSchema.refine(hasNoteUpdateFields, {
	message: 'Empty update',
})

export type UpdateNoteBody = z.output<typeof updateNoteBodySchema>

export const noteCursorSchema = z
	.string()
	.max(512)
	.regex(/^(?:(?:created|updated)-(?:asc|desc):)?\d+:[^:]+:[01]$/)
	.transform((value) => {
		const parts = value.split(':')
		const sorted = parts.length === 4
		const sort = sorted ? (parts[0] as NoteSort) : noteSort.createdDesc
		const time = Number(parts[sorted ? 1 : 0])
		const id = parts[sorted ? 2 : 1] as string
		const pinned = parts[sorted ? 3 : 2] === '1'
		return { sort, value: new Date(time), id, pinned }
	})
	.refine((cursor) => !Number.isNaN(cursor.value.getTime()))

export const listNotesQuerySchema = z.object({
	limit: z.coerce.number().int().min(1).max(50).default(20),
	cursor: noteCursorSchema.optional(),
	sort: z.enum(noteSort).default(noteSort.createdDesc),
	status: z.preprocess(
		(value) => (value === undefined ? undefined : Array.isArray(value) ? value : [value]),
		z.array(z.enum(noteStatus)).optional(),
	),
	notStatus: z.preprocess(
		(value) => (value === undefined ? undefined : Array.isArray(value) ? value : [value]),
		z.array(z.enum(noteStatus)).optional(),
	),
	noSpace: z.coerce.boolean().optional(),
	noTags: z.coerce.boolean().optional(),
	spaceId: z.string().trim().min(1).optional(),
	spaceIds: z.preprocess(
		(value) => (value === undefined ? undefined : Array.isArray(value) ? value : [value]),
		z.array(z.string().trim().min(1)).optional(),
	),
	notSpaceIds: z.preprocess(
		(value) => (value === undefined ? undefined : Array.isArray(value) ? value : [value]),
		z.array(z.string().trim().min(1)).optional(),
	),
	viewIds: z.preprocess(
		(value) => (value === undefined ? undefined : Array.isArray(value) ? value : [value]),
		z.array(z.string().trim().min(1)).optional(),
	),
	notViewIds: z.preprocess(
		(value) => (value === undefined ? undefined : Array.isArray(value) ? value : [value]),
		z.array(z.string().trim().min(1)).optional(),
	),
	username: z.string().trim().min(1).optional(),
	tagIds: z.preprocess(
		(value) => (value === undefined ? undefined : Array.isArray(value) ? value : [value]),
		z.array(z.string().trim().min(1)).optional(),
	),
	notTagIds: z.preprocess(
		(value) => (value === undefined ? undefined : Array.isArray(value) ? value : [value]),
		z.array(z.string().trim().min(1)).optional(),
	),
	visibility: z.preprocess(
		(value) => (value === undefined ? undefined : Array.isArray(value) ? value : [value]),
		z.array(z.enum(noteVisibility)).optional(),
	),
	notVisibility: z.preprocess(
		(value) => (value === undefined ? undefined : Array.isArray(value) ? value : [value]),
		z.array(z.enum(noteVisibility)).optional(),
	),
	q: z.string().trim().min(1).optional(),
	semantic: z
		.preprocess(
			(value) => (value === undefined ? undefined : value === true || value === 'true'),
			z.boolean().optional(),
		)
		.default(false),
})

export type ListNotesQuery = z.output<typeof listNotesQuerySchema>

export type NoteWithReferences = Note & { references?: NoteReferences }

export type NoteListItem = NoteWithReferences & { tagIds: string[] }

export type NoteViewItem = NoteWithReferences & { tagIds?: string[] }

export type NoteWithTags = NoteWithReferences & { tagIds: string[] }

export type ListNotesResponse = { items: NoteListItem[]; nextCursor: string | null; total: number }
