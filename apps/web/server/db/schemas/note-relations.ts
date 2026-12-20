import { defineRelationsPart } from 'drizzle-orm'
import { user } from './auth-schema'
import { attachments, noteTags, notes, sidebar, spaces, tags, views } from './note-schema'

export const noteRelations = defineRelationsPart(
	{ user, spaces, tags, noteTags, notes, views, sidebar, attachments },
	(r) => ({
		user: {
			spaces: r.many.spaces({
				from: r.user.id,
				to: r.spaces.userId,
			}),
			notes: r.many.notes({
				from: r.user.id,
				to: r.notes.userId,
			}),
			attachments: r.many.attachments({
				from: r.user.id,
				to: r.attachments.userId,
			}),
			tags: r.many.tags({
				from: r.user.id,
				to: r.tags.userId,
			}),
			views: r.many.views({
				from: r.user.id,
				to: r.views.userId,
			}),
			sidebar: r.many.sidebar({
				from: r.user.id,
				to: r.sidebar.userId,
			}),
		},
		view: {
			user: r.one.user({
				from: r.views.userId,
				to: r.user.id,
			}),
		},
		sidebar: {
			user: r.one.user({
				from: r.sidebar.userId,
				to: r.user.id,
			}),
		},
		space: {
			user: r.one.user({
				from: r.spaces.userId,
				to: r.user.id,
			}),
			notes: r.many.notes({
				from: r.spaces.id,
				to: r.notes.spaceId,
			}),
		},
		note: {
			user: r.one.user({
				from: r.notes.userId,
				to: r.user.id,
			}),
			space: r.one.spaces({
				from: r.notes.spaceId,
				to: r.spaces.id,
			}),
			tags: r.many.tags({
				from: r.noteTags.noteId,
				to: r.tags.id,
			}),
			attachments: r.many.attachments({
				from: r.notes.id,
				to: r.attachments.noteId,
			}),
		},
		attachment: {
			user: r.one.user({
				from: r.attachments.userId,
				to: r.user.id,
			}),
			note: r.one.notes({
				from: r.attachments.noteId,
				to: r.notes.id,
			}),
		},
		tag: {
			user: r.one.user({
				from: r.tags.userId,
				to: r.user.id,
			}),
			note: r.many.notes({
				from: r.tags.id,
				to: r.noteTags.tagId,
			}),
		},
	}),
)
