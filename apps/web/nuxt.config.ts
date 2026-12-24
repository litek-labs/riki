import { defaultLocale, locales } from './i18n/locales'

export default defineNuxtConfig({
	modules: [
		'@nuxt/ui',
		// '@riki/ui/nuxt',
		'@nuxtjs/i18n',
		'@vueuse/nuxt',
		'@pinia/nuxt',
		'@comark/nuxt',
	],
	css: ['~/assets/css/main.css'],
	i18n: {
		strategy: 'no_prefix',
		defaultLocale,
		locales,
	},
	icon: {
		clientBundle: {
			scan: true,
		},
	},
	routeRules: {
		'/auth/**': { appLayout: 'auth' },
		'/settings/**': { appLayout: 'settings' },
	},
	ssr: true,
	experimental: {
		typedPages: true,
	},
	runtimeConfig: {
		public: {
			siteUrl: '',
		},
		s3: {
			endpoint: '',
			region: 'auto',
			bucket: '',
			accessKeyId: '',
			secretAccessKey: '',
			publicUrl: '',
		},
		embedding: {
			enabled: false,
			provider: '',
			model: '',
			dimensions: 0,
			vectorStore: 'libsql',
			vectorizeBinding: 'VECTORIZE_MEMOS',
			apiKey: '',
			baseUrl: '',
			accountId: '',
			documentPrefix: '',
			queryPrefix: '',
			timeoutMs: 30000,
			maxBatchSize: 16,
			maxInputTokens: 8192,
		},
	},
	nitro: {
		experimental: {
			openAPI: true,
			tasks: true,
		},
		openAPI: {
			meta: {
				title: 'Riki API',
				description: 'HTTP API for Riki notes.',
				version: '0.3.0',
			},
			ui: {
				scalar: {
					theme: 'blue',
				},
			},
		},
	},
	vite: {
		clearScreen: false,
		envPrefix: ['VITE_', 'TAURI_'],
		server: {
			strictPort: true,
			ws: {
				protocol: 'ws',
				host: '0.0.0.0',
				port: 1421,
			},
			watch: {
				ignored: ['**/src-tauri/**'],
			},
		},
	},
	ui: {
		fonts: false,
		prose: true,
	},
	devtools: {
		enabled: true,
	},
	devServer: {
		port: 1420,
	},
	compatibilityDate: '2026-07-30',
	// future: {
	// 	compatibilityVersion: 5,
	// },
})
