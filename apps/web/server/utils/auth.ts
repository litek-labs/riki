import { apiKey } from '@better-auth/api-key'
import { drizzleAdapter } from '@better-auth/drizzle-adapter/relations-v2'
import { betterAuth } from 'better-auth'
import { admin, username } from 'better-auth/plugins'
import * as authSchema from '#server/db/schemas/auth-schema'
import { db } from '#server/utils/db'

export const auth = betterAuth({
	baseURL: process.env.NUXT_PUBLIC_SITE_URL,
	secret: process.env.BETTER_AUTH_SECRET,
	database: drizzleAdapter(db, {
		provider: 'sqlite',
		schema: authSchema,
	}),
	emailAndPassword: { enabled: true },
	user: {
		changeEmail: {
			enabled: true,
			updateEmailWithoutVerification: true,
		},
		deleteUser: { enabled: true },
	},
	plugins: [admin(), apiKey(), username()],
})
