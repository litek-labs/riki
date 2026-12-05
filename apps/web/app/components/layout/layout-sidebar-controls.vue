<script setup lang="ts">
const appConfig = useAppConfig()
const shortcutStore = useShortcutStore()

const { sidebarOpen } = storeToRefs(useViewStore())

withDefaults(
	defineProps<{
		variant?: 'page' | 'sidebar'
	}>(),
	{
		variant: 'page',
	},
)
</script>

<template>
	<div class="flex items-center gap-1" :class="variant === 'sidebar' && 'w-full'">
		<UTooltip
			:text="sidebarOpen ? $t('header.closeSidebar') : $t('header.openSidebar')"
			:kbds="shortcutStore.kbds('toggleSidebar')"
		>
			<UButton
				:icon="appConfig.ui.icons.sidebar"
				color="neutral"
				variant="ghost"
				:aria-label="sidebarOpen ? $t('header.closeSidebar') : $t('header.openSidebar')"
				@click="sidebarOpen = !sidebarOpen"
			/>
		</UTooltip>
		<div class="flex items-center gap-1" :class="variant === 'sidebar' && 'ml-auto'">
			<LayoutCommandPaletteButton />
			<div :class="variant === 'page' && 'max-lg:hidden'">
				<NoteNewButton variant="ghost" />
			</div>
		</div>
	</div>
</template>
