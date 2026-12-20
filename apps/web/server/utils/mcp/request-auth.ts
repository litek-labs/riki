import type { AuthInfo } from '@modelcontextprotocol/server'
import { mcpAuthInfoFromKey } from './auth'
import { auth } from '#server/utils/auth'
import { apiKeyFromHeaders } from '#server/utils/session'

export async function authenticateMcpRequest(request: Request): Promise<AuthInfo | null> {
	const token = apiKeyFromHeaders(request.headers)
	if (!token) return null
	const { valid, key } = await auth.api.verifyApiKey({ body: { key: token } })
	if (!valid || !key?.referenceId) return null
	return mcpAuthInfoFromKey(token, key)
}
