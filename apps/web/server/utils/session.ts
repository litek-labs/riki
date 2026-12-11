import type { ApiKeyPermissions } from '#shared/types/api-key'
import { auth } from '#server/utils/auth'

export async function getSessionUser(event: { headers: Headers }) {
	const session = await auth.api.getSession({
		headers: event.headers,
	})
	return session?.user ?? null
}

export async function requireUser(event: { headers: Headers }) {
	const user = await getSessionUser(event)
	if (!user) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
	return user
}

export function apiKeyFromHeaders(headers: Headers): string | null {
	const direct = headers.get('x-api-key')
	if (direct) return direct
	return headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1] ?? null
}

export async function requireApiKey(event: { headers: Headers }, required: ApiKeyPermissions = {}) {
	const apiKey = apiKeyFromHeaders(event.headers)
	if (!apiKey) return requireUser(event)
	const { valid, key } = await auth.api.verifyApiKey({
		body: {
			key: apiKey,
			...(Object.keys(required).length > 0 && { permissions: required }),
		},
	})
	if (!valid || !key) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
	return { id: key.referenceId }
}
