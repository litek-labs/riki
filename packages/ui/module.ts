import { addComponentsDir, createResolver, defineNuxtModule } from '@nuxt/kit'

export default defineNuxtModule({
	meta: {
		name: '@riki/ui',
	},
	setup() {
		const resolver = createResolver(import.meta.url)
		addComponentsDir({
			path: resolver.resolve('./components'),
			prefix: '',
			pathPrefix: false,
			global: true,
			extensions: ['vue'],
		})
	},
})
