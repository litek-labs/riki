<script setup lang="ts">
import type { SidebarProps } from '@nuxt/ui'

const appConfig = useAppConfig()

const { sidebarOpen } = storeToRefs(useViewStore())

withDefaults(
	defineProps<{
		collapsible?: 'offcanvas' | 'icon' | 'none'
		ui?: SidebarProps['ui']
	}>(),
	{
		collapsible: 'offcanvas',
	},
)
</script>

<template>
	<USidebar rail v-model:open="sidebarOpen" :collapsible="collapsible" :ui="ui">
		<template #header v-if="!isTauri">
			<div v-if="$route.name?.startsWith('settings-')" class="flex w-full items-center gap-1">
				<UButton
					:label="$t('common.back')"
					:icon="appConfig.ui.icons.arrowLeft"
					:to="{ name: 'index' }"
					color="neutral"
					variant="ghost"
					class="min-w-0 px-2"
					:ui="{ label: 'truncate text-toned' }"
				/>
				<LayoutSidebarControls variant="sidebar" class="min-w-0 flex-1" />
			</div>
			<LayoutSidebarControls v-else variant="sidebar" />
		</template>
		<slot />
		<template v-if="!isTauri" #footer>
			<LayoutDropdownMenu />
		</template>
	</USidebar>
</template>
