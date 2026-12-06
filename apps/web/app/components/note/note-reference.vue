<script setup lang="ts">
const props = defineProps<{
	noteId: string
	href?: string
}>()

const settingsStore = useSettingsStore()
const { state: settings } = storeToRefs(settingsStore)

const showPreview = computed(
	() => settings.value.linkPreviewEnabled && settings.value.linkPreviewHover,
)
</script>

<template>
	<ClientOnly v-if="showPreview">
		<UPopover mode="hover" :content="{ side: 'top', align: 'start', sideOffset: 6 }">
			<ProseA :href="href" @click.stop>
				<slot />
			</ProseA>
			<template #content>
				<NoteReferencePreview :key="props.noteId" :note-id="props.noteId" />
			</template>
		</UPopover>
		<template #fallback>
			<ProseA :href="href" @click.stop>
				<slot />
			</ProseA>
		</template>
	</ClientOnly>
	<ProseA v-else :href="href" @click.stop>
		<slot />
	</ProseA>
</template>
