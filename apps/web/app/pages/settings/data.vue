<script setup lang="ts">
definePageMeta({ title: 'settings.data.label' })
useSeoMeta({ title: $t('settings.data.label') })

const { t } = useI18n()
const toast = useToast()
const appConfig = useAppConfig()

const blob = shallowRef<Blob>()
const url = useObjectUrl(blob)
const downloadLink = ref<HTMLAnchorElement | null>(null)
const filename = ref('')
const exporting = ref(false)
const confirmOpen = ref(false)

async function exportNotes() {
	if (exporting.value) return false
	exporting.value = true
	try {
		blob.value = await $fetch<Blob>('/api/notes/export', { responseType: 'blob' })
		filename.value = `riki-notes-${new Date().toISOString().slice(0, 10)}.json`
		await nextTick()
		downloadLink.value?.click()
		toast.add({ title: t('settings.data.exported'), color: 'success' })
		return true
	} catch (error) {
		toast.add({
			title: t('common.actionFailed', { action: t('settings.data.exportNotes') }),
			description: error instanceof Error ? error.message : undefined,
			color: 'error',
		})
		return false
	} finally {
		exporting.value = false
	}
}
</script>

<template>
	<SettingsItemGroup :label="$t('settings.data.export')">
		<SettingsItem
			:label="$t('settings.data.exportNotes')"
			:description="$t('settings.data.exportNotesDescription')"
			:icon="appConfig.ui.icons.export"
			@click="confirmOpen = true"
		/>
	</SettingsItemGroup>
	<DialogModal
		v-model:open="confirmOpen"
		:title="$t('settings.data.exportNotes')"
		:description="$t('settings.data.exportNotesDescription')"
		:confirm-label="exporting ? $t('settings.data.exporting') : $t('settings.data.export')"
		:on-confirm="exportNotes"
	/>
	<a v-if="url" ref="downloadLink" :href="url" :download="filename" class="hidden" />
</template>
