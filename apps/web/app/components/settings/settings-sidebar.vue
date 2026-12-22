<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

const appConfig = useAppConfig()

const items = computed<NavigationMenuItem[]>(() => [
	{
		label: $t('settings.preferences.label'),
		icon: appConfig.ui.icons.settings,
		to: { name: 'settings-preferences' },
	},
	{
		label: $t('settings.shortcuts.label'),
		icon: appConfig.ui.icons.keyboard,
		to: { name: 'settings-shortcuts' },
	},
	{
		label: $t('settings.account.label'),
		icon: appConfig.ui.icons.user,
		to: { name: 'settings-account' },
	},
	{
		label: $t('settings.apiKeys.label'),
		icon: appConfig.ui.icons.key,
		to: { name: 'settings-api-keys' },
	},
	{
		label: $t('settings.data.label'),
		icon: appConfig.ui.icons.database,
		to: { name: 'settings-data' },
	},
	// {
	// 	label: $t('settings.ai.label'),
	// 	icon: appConfig.ui.icons.sparkles,
	// 	to: { name: 'settings-ai' },
	// },
])
</script>

<template>
	<LayoutSidebar>
		<UNavigationMenu :items="items" orientation="vertical" color="neutral" />
	</LayoutSidebar>
</template>
