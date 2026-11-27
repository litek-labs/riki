import type { EntityIcon } from './icon'
import * as z from 'zod'
import { noteStatus, noteVisibility } from './note'

export interface View {
	id: string
	name: string
	icon: EntityIcon
	filter: ViewFilter
	position: number
	userId: string
	createdAt: Date
	updatedAt: Date
}

export interface SidebarEntry {
	id: string
	kind: SidebarKind
	targetId: string
	position: number
	userId: string
	createdAt: Date
	updatedAt: Date
}

export const sidebarKind = {
	view: 'view',
	space: 'space',
	tag: 'tag',
} as const
export type SidebarKind = (typeof sidebarKind)[keyof typeof sidebarKind]
export const sidebarKindValues = Object.values(sidebarKind) as [SidebarKind, ...SidebarKind[]]

export const builtinView = {
	library: 'library',
	inbox: 'inbox',
} as const
export type BuiltinView = (typeof builtinView)[keyof typeof builtinView]

export type SidebarTarget = { kind: BuiltinView | SidebarKind; id: string }

export const viewFilterSchema = z.object({
	spaceId: z.string().trim().min(1).nullable().optional(),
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
	tagIds: z.array(z.string().trim().min(1)).optional(),
	notTagIds: z.array(z.string().trim().min(1)).optional(),
	visibility: z.array(z.enum(noteVisibility)).optional(),
	notVisibility: z.preprocess(
		(value) => (value === undefined ? undefined : Array.isArray(value) ? value : [value]),
		z.array(z.enum(noteVisibility)).optional(),
	),
	status: z.preprocess(
		(value) => (value === undefined ? undefined : Array.isArray(value) ? value : [value]),
		z.array(z.enum(noteStatus)).optional(),
	),
	notStatus: z.preprocess(
		(value) => (value === undefined ? undefined : Array.isArray(value) ? value : [value]),
		z.array(z.enum(noteStatus)).optional(),
	),
	q: z.string().trim().min(1).optional(),
})
export type ViewFilter = z.infer<typeof viewFilterSchema>
