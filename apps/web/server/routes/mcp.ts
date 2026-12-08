import type { AuthInfo } from '@modelcontextprotocol/server'
import { McpServer, createMcpHandler } from '@modelcontextprotocol/server'
import { createError, defineEventHandler } from 'nuxt/server'
import * as z from 'zod'

const handler = createMcpHandler(
	() => {
		const server = new McpServer({ name: 'riki', version: '0.3.0' })
		server.registerTool(
			'ping',
			{ description: 'Check whether the Riki MCP server is reachable.', inputSchema: z.object({}) },
			() => ({ content: [{ type: 'text', text: 'pong' }] }),
		)
		return server
	},
	{ legacy: 'reject' },
)

async function authenticate(request: Request): Promise<AuthInfo | null> {
	const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
	if (!token) return null
	const { valid, key } = await auth.api.verifyApiKey({ body: { key: token } })
	if (!valid || !key) return null
	const scopes = Object.entries(key.permissions ?? {}).flatMap(([resource, actions]) =>
		actions.map((action) => `${resource}:${action}`),
	)
	return {
		token,
		clientId: key.id,
		scopes,
		expiresAt: key.expiresAt ? Math.floor(new Date(key.expiresAt).getTime() / 1000) : undefined,
		extra: { userId: key.referenceId, apiKeyId: key.id },
	}
}

export default defineEventHandler(async (event) => {
	if (event.req.method !== 'POST') {
		event.res.headers.set('allow', 'POST')
		throw createError({ status: 405, statusText: 'Method Not Allowed' })
	}
	const authInfo = await authenticate(event.req)
	if (!authInfo) {
		event.res.headers.set('www-authenticate', 'Bearer')
		throw createError({ status: 401, statusText: 'Unauthorized' })
	}
	return handler.fetch(event.req, { authInfo })
})
