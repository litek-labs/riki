import type { ApiKeyPermissions } from '#shared/types/api-key'
import type { UpdateNoteBody } from '#shared/types/note'

type NoteUpdateFields = Pick<
	UpdateNoteBody,
	'content' | 'attachmentIds' | 'status' | 'spaceId' | 'visibility'
>

export function requiredNoteUpdatePermissions(fields: NoteUpdateFields): ApiKeyPermissions {
	const actions: string[] = []
	if (fields.content !== undefined || fields.attachmentIds !== undefined) actions.push('edit')
	if (
		fields.status !== undefined ||
		fields.spaceId !== undefined ||
		fields.visibility !== undefined
	)
		actions.push('organize')
	return actions.length ? { notes: actions } : {}
}
