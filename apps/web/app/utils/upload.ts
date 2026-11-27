interface UploadTarget {
	uploadUrl: string
}

export async function uploadToStorage<T extends UploadTarget>(
	endpoint: string,
	file: Blob,
	body: Record<string, unknown>,
) {
	const target = await $fetch<T>(endpoint, { method: 'POST', body })
	const contentType =
		typeof body.contentType === 'string'
			? body.contentType
			: file.type || 'application/octet-stream'
	const response = await fetch(target.uploadUrl, {
		method: 'PUT',
		body: file,
		headers: { 'Content-Type': contentType },
	})
	if (!response.ok) throw new Error(`Upload failed: ${response.status}`)
	return target
}
