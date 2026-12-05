<script setup lang="ts">
const open = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
	close: []
}>()

const { t } = useI18n()
const toast = useToast()
const appConfig = useAppConfig()
const noteStore = useNoteStore()
const { outboxRows, syncing } = storeToRefs(noteStore)
const online = useOnline()
const session = useAuthSession()
const canSync = computed(() => Boolean(session.value.data?.user) && online.value)

function close() {
	open.value = false
	emit('close')
}

async function syncNote(id: string) {
	const rejected = await noteStore.syncNote(id)
	if (!rejected) return
	toast.add({
		title: t('common.actionFailed', { action: t('note.syncNote') }),
		color: 'error',
	})
}

async function syncAll() {
	const rejected = await noteStore.syncAll()
	if (!rejected) return
	toast.add({
		title: t('common.actionFailed', { action: t('note.syncAll') }),
		color: 'error',
	})
}
</script>

<template>
	<UModal
		v-model:open="open"
		:title="$t('note.outbox')"
		:close="{ onClick: close }"
		:ui="{ content: 'sm:max-w-lg' }"
	>
		<template #body>
			<div class="flex flex-col gap-3">
				<template v-if="!outboxRows.length">
					<div class="flex items-center gap-2 text-sm text-muted">
						<UIcon :name="appConfig.ui.icons.success" class="size-4 shrink-0 text-dimmed" />
						{{ $t('note.outboxEmpty') }}
					</div>
				</template>
				<template v-else>
					<div class="text-sm text-muted tabular-nums">
						{{ $t('note.outboxCount', { count: outboxRows.length }) }}
					</div>
					<div v-if="!online" class="flex items-center gap-2 text-sm text-muted">
						<UIcon :name="appConfig.ui.icons.caution" class="size-4 shrink-0 text-dimmed" />
						{{ $t('note.syncOffline') }}
					</div>
					<div class="flex flex-col gap-1">
						<UButton
							v-for="row in outboxRows"
							:key="row.noteId"
							:label="row.content || $t('note.outboxUntitled')"
							color="neutral"
							variant="ghost"
							block
							class="justify-start"
							:ui="{ label: 'min-w-0 truncate text-start' }"
							:disabled="!canSync || syncing"
							@click="syncNote(row.noteId)"
						/>
					</div>
				</template>
			</div>
		</template>
		<template #footer>
			<div class="flex w-full items-center justify-between gap-2">
				<UButton
					:label="$t('note.syncAll')"
					:icon="appConfig.ui.icons.cloudUpload"
					color="neutral"
					variant="subtle"
					:disabled="!canSync || syncing || !outboxRows.length"
					@click="syncAll"
				/>
				<UButton :label="$t('common.close')" color="neutral" variant="ghost" @click="close" />
			</div>
		</template>
	</UModal>
</template>
