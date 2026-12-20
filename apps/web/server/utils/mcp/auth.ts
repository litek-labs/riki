import type { ApiKeyPermissions } from '#shared/types/api-key'
import type { AuthInfo } from '@modelcontextprotocol/server'
import { role } from 'better-auth/plugins/access'
import { McpToolError } from './tool-result'

export interface McpAuthContext {
	userId: string
	apiKeyId: string
	permissions: ApiKeyPermissions
}

interface McpApiKeyRecord {
	id: string
	referenceId: string
	expiresAt?: Date | string | null
	permissions?: unknown
}

export function normalizeApiKeyPermissions(value: unknown): ApiKeyPermissions {
	return value && typeof value === 'object' && !Array.isArray(value)
		? (value as ApiKeyPermissions)
		: {}
}

export function hasApiKeyPermissions(
	granted: ApiKeyPermissions,
	required: ApiKeyPermissions,
): boolean {
	if (Object.keys(required).length === 0) return true
	try {
		return role(granted).authorize(required).success
	} catch {
		return false
	}
}

function expiresAtSeconds(value: McpApiKeyRecord['expiresAt']): number | undefined {
	if (!value) return undefined
	const time = value instanceof Date ? value.getTime() : new Date(value).getTime()
	return Number.isFinite(time) ? Math.floor(time / 1000) : undefined
}

export function mcpAuthInfoFromKey(token: string, key: McpApiKeyRecord): AuthInfo {
	const expiresAt = expiresAtSeconds(key.expiresAt)
	return {
		token,
		clientId: key.id,
		scopes: [],
		...(expiresAt !== undefined && { expiresAt }),
		extra: {
			userId: key.referenceId,
			apiKeyId: key.id,
			permissions: normalizeApiKeyPermissions(key.permissions),
		},
	}
}

export function readMcpAuthContext(authInfo: AuthInfo | undefined): McpAuthContext | null {
	if (!authInfo?.extra) return null
	const { userId, apiKeyId } = authInfo.extra
	if (
		typeof userId !== 'string' ||
		!userId ||
		typeof apiKeyId !== 'string' ||
		!apiKeyId ||
		authInfo.clientId !== apiKeyId
	) {
		return null
	}
	if (
		authInfo.expiresAt !== undefined &&
		(!Number.isFinite(authInfo.expiresAt) || authInfo.expiresAt <= Math.floor(Date.now() / 1000))
	) {
		return null
	}
	return {
		userId,
		apiKeyId,
		permissions: normalizeApiKeyPermissions(authInfo.extra.permissions),
	}
}

export function requireMcpPermission(
	context: McpAuthContext | null,
	required: ApiKeyPermissions,
): McpAuthContext {
	if (!context) throw new McpToolError('Unauthorized.')
	if (!hasApiKeyPermissions(context.permissions, required)) {
		throw new McpToolError('Permission denied.')
	}
	return context
}
