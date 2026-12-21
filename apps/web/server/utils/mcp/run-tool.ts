import type { ApiKeyPermissions } from '#shared/types/api-key'
import type { CallToolResult } from '@modelcontextprotocol/server'
import { requireMcpPermission, type McpAuthContext } from './auth'
import { toolError, toolSuccess } from './tool-result'

export async function runAuthorizedTool(
	context: McpAuthContext | null,
	required: ApiKeyPermissions,
	action: (authorized: McpAuthContext) => Promise<object>,
): Promise<CallToolResult> {
	try {
		const authorized = requireMcpPermission(context, required)
		return toolSuccess(await action(authorized))
	} catch (error) {
		return toolError(error)
	}
}
