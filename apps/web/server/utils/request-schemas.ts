import { createInsertSchema } from 'drizzle-orm/zod'
import { z } from 'zod'
import { attachments, sidebar, spaces, views } from '#server/db/schemas'
import { attachmentMaxSize } from '#shared/types/attachment'
import { defaultSpaceIcon, defaultViewIcon, entityIconSchema } from '#shared/types/icon'
import { viewFilterSchema } from '#shared/types/view'

export const createSpaceBodySchema = createInsertSchema(spaces, {
	name: (schema) => schema.trim().min(1).max(64),
	icon: entityIconSchema.default(defaultSpaceIcon),
}).pick({ name: true, icon: true })

export const updateSpaceBodySchema = createInsertSchema(spaces, {
	name: (schema) => schema.trim().min(1).max(64),
})
	.pick({ name: true, icon: true })
	.extend({ icon: entityIconSchema.optional() })

export const createViewBodySchema = createInsertSchema(views, {
	name: (schema) => schema.trim().min(1).max(64),
	icon: entityIconSchema.default(defaultViewIcon),
	filter: viewFilterSchema.default({}),
}).pick({ name: true, icon: true, filter: true })

export const updateViewBodySchema = createInsertSchema(views, {
	name: (schema) => schema.trim().min(1).max(64),
})
	.pick({ name: true, icon: true, filter: true })
	.extend({
		name: z.string().trim().min(1).max(64).optional(),
		icon: entityIconSchema.optional(),
		filter: viewFilterSchema.optional(),
	})

export const pinSidebarBodySchema = createInsertSchema(sidebar, {
	targetId: (schema) => schema.trim().min(1),
}).pick({ kind: true, targetId: true })

export const reorderSidebarBodySchema = z.object({
	position: z.number().int().min(0),
})

export const createAttachmentBodySchema = createInsertSchema(attachments, {
	filename: (schema) => schema.trim().min(1).max(255),
	contentType: (schema) => schema.trim().min(1).max(255),
})
	.pick({ filename: true, contentType: true, size: true })
	.extend({
		size: z.number().int().nonnegative().max(attachmentMaxSize).default(0),
	})
