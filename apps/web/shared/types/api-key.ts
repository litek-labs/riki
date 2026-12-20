export const apiKeyPermissions = {
	general: ['read', 'write', 'delete'],
	notes: ['create', 'edit', 'organize'],
} as const

export type ApiKeyPermissions = Record<string, string[]>
