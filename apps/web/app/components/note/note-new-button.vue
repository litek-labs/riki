<script setup lang="ts">
const appConfig = useAppConfig()
const session = useAuthSession()
const shortcutStore = useShortcutStore()

const signedIn = computed(() => Boolean(session.value.data?.user?.id))

withDefaults(
	defineProps<{
		variant?: 'full' | 'ghost'
	}>(),
	{
		variant: 'full',
	},
)
</script>

<template>
	<template v-if="signedIn">
		<UButton
			v-if="variant === 'full'"
			:icon="appConfig.ui.icons.plus"
			color="neutral"
			variant="soft"
			size="lg"
			class="rounded-full"
			:aria-label="$t('note.newNote')"
			@click="() => openEditor()"
		/>
		<UTooltip v-else :text="$t('note.newNote')" :kbds="shortcutStore.kbds('newNote')">
			<UButton
				:icon="appConfig.ui.icons.notePen"
				color="neutral"
				variant="ghost"
				:aria-label="$t('note.newNote')"
				@click="() => openEditor()"
			/>
		</UTooltip>
	</template>
</template>
