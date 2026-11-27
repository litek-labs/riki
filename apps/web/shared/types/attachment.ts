export const attachmentKind = {
	image: 'image',
	audio: 'audio',
	video: 'video',
	file: 'file',
} as const
export type AttachmentKind = (typeof attachmentKind)[keyof typeof attachmentKind]

export function attachmentKindFor(contentType: string): AttachmentKind {
	const category = contentType.split('/')[0]?.toLowerCase()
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
	contentType: string
	size: number
	url: string
	createdAt: Date
	updatedAt: Date
}

export interface AttachmentUpload {
	uploadUrl: string
	attachment: NoteAttachment
}
