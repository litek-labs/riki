import type { McpReadDependencies } from './read-tools'
import type { AuthInfo, McpHttpHandler } from '@modelcontextprotocol/server'
import { McpServer, createMcpHandler } from '@modelcontextprotocol/server'
import * as z from 'zod'
import { readMcpAuthContext } from './auth'
import { registerReadTools } from './read-tools'

export function createRikiMcpServer(
	authInfo: AuthInfo | undefined,
	deps: McpReadDependencies,
): McpServer {
	const server = new McpServer({ name: 'riki', version: '0.3.0' })
	server.registerTool(
		'ping',
		{
			title: 'Ping',
			description: 'Check whether the Riki MCP server is reachable.',
			inputSchema: z.object({}),
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		() => ({ content: [{ type: 'text', text: 'pong' }] }),
	)
	registerReadTools(server, readMcpAuthContext(authInfo), deps)
	return server
}

export function createRikiMcpHandler(deps: McpReadDependencies): McpHttpHandler {
	return createMcpHandler((context) => createRikiMcpServer(context.authInfo, deps), {
		legacy: 'reject',
	})
}

export type McpRequestAuthenticator = (request: Request) => Promise<AuthInfo | null>

export async function handleMcpHttpRequest(
	request: Request,
	authenticate: McpRequestAuthenticator,
	handler: McpHttpHandler,
): Promise<Response> {
	if (request.method !== 'POST') {
		return new Response(null, { status: 405, headers: { allow: 'POST' } })
	}
	const authInfo = await authenticate(request)
	if (!authInfo) {
		return new Response(null, {
			status: 401,
			headers: { 'www-authenticate': 'Bearer' },
		})
	}
	return handler.fetch(request, { authInfo })
}
