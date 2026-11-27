import { AwsClient } from 'aws4fetch'
import { nanoid } from 'nanoid'

export interface ObjectStorageConfig {
	endpoint: string
	region: string
	bucket: string
	accessKeyId: string
	secretAccessKey: string
	publicUrl: string
}

function prefixFor(filename: string | undefined, fallback: string) {
	const dot = filename?.lastIndexOf('.') ?? -1
	const base = (dot > 0 ? filename?.slice(0, dot) : filename)?.trim()
	const safe = base
		?.replace(/[\p{Cc}\\/:*?"<>|]/gu, '-')
		.replace(/\s+/g, '-')
		.replace(/^\.+|-+$/g, '')
		.slice(0, 80)
	return safe || fallback
}

function extensionFor(filename: string | undefined, contentType: string) {
	const dot = filename?.lastIndexOf('.') ?? -1
	const extension = dot > 0 ? filename?.slice(dot + 1) : undefined
	if (extension && /^[a-z0-9]{1,10}$/i.test(extension)) return `.${extension.toLowerCase()}`
	const subtype = contentType
		.split(';')[0]
		?.split('/')[1]
		?.replace(/[^a-z0-9]/gi, '')
		.slice(0, 10)
	return subtype ? `.${subtype.toLowerCase()}` : ''
}

function storageClient(config: ObjectStorageConfig) {
	return new AwsClient({
		accessKeyId: config.accessKeyId,
		secretAccessKey: config.secretAccessKey,
		service: 's3',
		region: config.region || 'auto',
	})
}

function objectUrl(config: ObjectStorageConfig, key: string) {
	const encodedKey = key.split('/').map(encodeURIComponent).join('/')
	const endpoint = config.endpoint.replace(/\/+$/, '')
	return `${endpoint}/${encodeURIComponent(config.bucket)}/${encodedKey}`
}

export function isObjectStorageConfigured(config: ObjectStorageConfig) {
	return Boolean(
		config.endpoint &&
			config.bucket &&
			config.accessKeyId &&
			config.secretAccessKey &&
			config.publicUrl,
	)
}

export function requireObjectStorageConfig(config: ObjectStorageConfig) {
	if (!isObjectStorageConfigured(config)) {
		throw createError({ statusCode: 500, statusMessage: 'Object storage is not configured' })
	}
	return config
}

export async function createObjectUpload(
	config: ObjectStorageConfig,
	userId: string,
	contentType: string,
	filename: string | undefined,
	fallback: string,
) {
	const client = storageClient(config)
	const safeUserId = userId.replace(/[^a-z0-9_-]/gi, '')
	const key = `users/${safeUserId}/attachments/${prefixFor(filename, fallback)}-${nanoid()}${extensionFor(filename, contentType)}`
	const encodedKey = key.split('/').map(encodeURIComponent).join('/')
	const publicUrl = config.publicUrl.replace(/\/+$/, '')
	const request = new Request(`${objectUrl(config, key)}?X-Amz-Expires=3600`, {
		method: 'PUT',
		headers: { 'Content-Type': contentType },
	})
	const signed = await client.sign(request, { aws: { signQuery: true, allHeaders: true } })
	return { uploadUrl: signed.url.toString(), url: `${publicUrl}/${encodedKey}`, key }
}

export async function deleteObject(config: ObjectStorageConfig, key: string) {
	const client = storageClient(config)
	const request = new Request(`${objectUrl(config, key)}?X-Amz-Expires=3600`, {
		method: 'DELETE',
	})
	const signed = await client.sign(request, { aws: { signQuery: true, allHeaders: true } })
	const response = await fetch(signed)
	if (!response.ok && response.status !== 404) {
		throw new Error(`Failed to delete object: ${response.status}`)
	}
}
