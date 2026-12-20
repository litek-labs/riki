import type { CallToolResult } from '@modelcontextprotocol/server'

export class McpToolError extends Error {
	constructor(message: string) {
		super(message)
		this.name = 'McpToolError'
	}
}

export function toolSuccess<T extends object>(value: T): CallToolResult {
	const structuredContent = value as Record<string, unknown>
	return {
		content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
		structuredContent,
	}
}

export function toolError(error: unknown): CallToolResult {
	return {
		isError: true,
		content: [{ type: 'text', text: readableMcpError(error) }],
	}
}

function errorStatus(error: unknown): number | undefined {
	if (!error || typeof error !== 'object') return undefined
	const status =
		'statusCode' in error ? error.statusCode : 'status' in error ? error.status : undefined
	return typeof status === 'number' ? status : undefined
}

export function readableMcpError(error: unknown): string {
	if (error instanceof McpToolError) return error.message
	const status = errorStatus(error)
	if (status === 404) return 'Note not found.'
	if (status === 401 || status === 403) return 'Permission denied.'
	console.error(
		JSON.stringify({
			level: 'error',
			message: 'Unhandled MCP tool error',
			error: error instanceof Error ? error.message : String(error),
		}),
	)
	return 'Tool call failed.'
}
