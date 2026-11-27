import * as z from 'zod'

export const attachmentKind = {
	image: 'image',
	audio: 'audio',
	video: 'video',
	file: 'file',
} as const
export type AttachmentKind = (typeof attachmentKind)[keyof typeof attachmentKind]

export function attachmentKindFor(type: string): AttachmentKind {
	const category = type.split('/')[0]?.toLowerCase()
	if (category === attachmentKind.image || category === attachmentKind.audio) return category
	if (category === attachmentKind.video) return category
	return attachmentKind.file
}

export const attachmentMaxSize = 25 * 1024 * 1024

export interface NoteAttachment {
	id: string
	noteId: string | null
	userId: string
	filename: string
	type: string
	size: number
	url: string
	createdAt: Date
	updatedAt: Date
}

export const createAttachmentBodySchema = z.object({
	filename: z.string().trim().min(1).max(255),
	contentType: z.string().trim().min(1).max(255),
	size: z.number().int().nonnegative().max(attachmentMaxSize).default(0),
})

export type CreateAttachmentBody = z.output<typeof createAttachmentBodySchema>

export interface AttachmentUpload {
	uploadUrl: string
	attachment: NoteAttachment
}
