<script setup lang="ts">
useGlobalShortcuts()
useSeoMeta({ title: 'Riki', titleTemplate: '%s - Riki' })
</script>

<template>
	<AppTheme>
		<NuxtLoadingIndicator color="var(--ui-text-muted)" error-color="var(--ui-error)" />
		<LayoutHeader v-if="isTauri" />
		<main :class="isTauri ? 'h-[calc(100vh-var(--ui-header-height))]' : 'h-svh'">
			<NuxtLayout>
				<NuxtPage />
			</NuxtLayout>
		</main>
	</AppTheme>
</template>
