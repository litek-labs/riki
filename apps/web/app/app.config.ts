import { uiTheme, iconsTheme } from './theme'

export default defineAppConfig({
	app: {
		name: 'Riki',
	},
	ui: {
		colors: {
			primary: 'blue',
			neutral: 'neutral',
		},
		icons: iconsTheme,
		...uiTheme,
	},
})
