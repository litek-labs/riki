import type { ApiKeyPermissions } from '#shared/types/api-key'
import type { RequestEvent } from 'nuxt/server'
import { createError } from 'nuxt/server'
import { auth } from '#server/utils/auth'

type AuthEvent = Pick<RequestEvent, 'req'>
type AuthUser = { id: string }

async function getSessionUser(event: AuthEvent): Promise<AuthUser | null> {
	const session = await auth.api.getSession({
		headers: event.req.headers,
	})
	return session ? { id: session.user.id } : null
}

export async function requireUser(event: AuthEvent): Promise<AuthUser> {
	const user = await getSessionUser(event)
	if (!user) throw createError({ status: 401, statusText: 'Unauthorized' })
	return user
}

export function apiKeyFromHeaders(headers: Headers): string | null {
	const direct = headers.get('x-api-key')
	if (direct) return direct
	return headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1] ?? null
}

async function verifyApiKey(apiKey: string, required: ApiKeyPermissions): Promise<AuthUser> {
	const { valid, key } = await auth.api.verifyApiKey({
		body: {
			key: apiKey,
			...(Object.keys(required).length > 0 && { permissions: required }),
		},
	})
	if (!valid || !key) throw createError({ status: 401, statusText: 'Unauthorized' })
	return { id: key.referenceId }
}

export async function requireAuth(
	event: AuthEvent,
	required: ApiKeyPermissions = {},
): Promise<AuthUser> {
	const apiKey = apiKeyFromHeaders(event.req.headers)
	if (!apiKey) return requireUser(event)
	return verifyApiKey(apiKey, required)
}

export async function getOptionalUser(
	event: AuthEvent,
	required: ApiKeyPermissions = {},
): Promise<AuthUser | null> {
	const apiKey = apiKeyFromHeaders(event.req.headers)
	if (!apiKey) return getSessionUser(event)
	return verifyApiKey(apiKey, required)
}
