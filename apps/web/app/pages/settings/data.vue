<script setup lang="ts">
import type { NoteListItem } from '#shared/types/note'

definePageMeta({ title: 'settings.data.label' })
useSeoMeta({ title: $t('settings.data.label') })

const { t } = useI18n()
const toast = useToast()
const appConfig = useAppConfig()
const noteStore = useNoteStore()
const tagStore = useTagStore()

const blob = shallowRef<Blob>()
const url = useObjectUrl(blob)
const downloadLink = ref<HTMLAnchorElement | null>(null)
const filename = ref('')
const exporting = ref(false)
const importing = ref(false)
const confirmOpen = ref(false)

const { open: openImportDialog, onChange: onImportFileChange } = useFileDialog({
	accept: '.json,application/json',
	multiple: false,
	reset: true,
})

onImportFileChange((files) => {
	const file = files?.[0]
	if (file) void importNotes(file)
})

async function importNotes(file: File) {
	if (importing.value) return
	importing.value = true
	try {
		const data: unknown = JSON.parse(await file.text())
		if (!Array.isArray(data)) {
			toast.add({
				title: t('common.actionFailed', { action: t('settings.data.importNotes') }),
				description: t('settings.data.importInvalidFile'),
				color: 'error',
			})
			return
		}
		const result = await $fetch<{
			imported: number
			skipped: number
			items: NoteListItem[]
		}>('/api/notes/import', {
			method: 'POST',
			body: data,
		})
		for (const note of result.items) noteStore.remember(note)
		await tagStore.load({ force: true })
		toast.add({
			title: t('settings.data.imported'),
			description: result.skipped
				? t('settings.data.importSkipped', { count: result.skipped })
				: undefined,
			color: 'success',
		})
	} catch (error) {
		toast.add({
			title: t('common.actionFailed', { action: t('settings.data.importNotes') }),
			description: error instanceof Error ? error.message : undefined,
			color: 'error',
		})
	} finally {
		importing.value = false
	}
}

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
	<SettingsItemGroup :label="$t('settings.data.import')">
		<SettingsItem
			:label="$t('settings.data.importNotes')"
			:description="$t('settings.data.importNotesDescription')"
			:icon="appConfig.ui.icons.import"
			:hint="importing ? $t('settings.data.importing') : undefined"
			@click="importing ? undefined : openImportDialog()"
		/>
	</SettingsItemGroup>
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
