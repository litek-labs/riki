import type { AttachmentUpload, NoteAttachment } from '#shared/types/attachment'
import { attachmentMaxSize } from '#shared/types/attachment'
import { uploadToStorage } from '~/utils/upload'

export function useAttachmentUpload() {
	const toast = useToast()
	const { t } = useI18n()
	const uploading = ref(0)

	async function uploadAttachment(file: Blob, filename: string): Promise<NoteAttachment | null> {
		if (file.size > attachmentMaxSize) {
			toast.add({ title: t('note.attachmentTooLarge'), color: 'error' })
			return null
		}

		uploading.value++
		try {
			const contentType = file.type || 'application/octet-stream'
			const result = await uploadToStorage<AttachmentUpload>(
				'/api/attachments',
				file,
				{
					filename,
					contentType,
					size: file.size,
				},
				async (target) => {
					await $fetch(`/api/attachments/${target.attachment.id}`, { method: 'DELETE' })
				},
			)
			return result.attachment
		} catch (error) {
			toast.add({
				title: t('note.attachmentUploadFailed'),
				description: error instanceof Error ? error.message : undefined,
				color: 'error',
			})
			return null
		} finally {
			uploading.value--
		}
	}

	return { uploading, uploadAttachment }
}
