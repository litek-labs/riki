export const apiKeyPermissions = {
	notes: ['read', 'create', 'edit', 'organize', 'delete'],
	spaces: ['read', 'write', 'delete'],
	tags: ['read', 'delete'],
	views: ['read', 'write', 'delete'],
	sidebar: ['read', 'write', 'delete'],
	attachments: ['write', 'delete'],
	links: ['read'],
} as const

export type ApiKeyPermissions = Record<string, string[]>
