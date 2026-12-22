<script setup lang="ts">
import { LazyDialogModal } from '#components'

function fetchEmbeddingStatus() {
	return $fetch('/api/notes/embeddings')
}

type EmbeddingStatus = Awaited<ReturnType<typeof fetchEmbeddingStatus>>

definePageMeta({ title: 'settings.ai.label' })
useSeoMeta({ title: $t('settings.ai.label') })

const { t, locale } = useI18n()
const toast = useToast()
const appConfig = useAppConfig()
const overlay = useOverlay()
const session = useAuthSession()
const settingsStore = useSettingsStore()
const { state: settings } = storeToRefs(settingsStore)

const confirmDialog = overlay.create(LazyDialogModal)

const signedIn = computed(() => Boolean(session.value.data?.user))
const isAdmin = computed(() => Boolean(session.value.data?.user.role?.split(',').includes('admin')))
const status = ref<EmbeddingStatus | null>(null)
const loading = ref(true)
const failed = ref(false)
const clearing = ref(false)

const available = computed(() => Boolean(status.value?.enabled && status.value.provider))

const configurationDescription = computed(() => {
	if (failed.value) return t('settings.ai.embedding.loadFailed')
	const provider = status.value?.provider
	if (!available.value || !provider) return undefined
	return [provider.id, provider.model].join(' · ')
})

const metrics = computed(() => {
	const counts = status.value?.counts
	if (!counts) return []
	return [
		{
			key: 'pending',
			label: t('common.pending'),
			icon: appConfig.ui.icons.clock,
			value: counts.pending,
		},
		{
			key: 'processing',
			label: t('common.processing'),
			icon: appConfig.ui.icons.loading,
			value: counts.processing,
		},
		{
			key: 'indexed',
			label: t('common.indexed'),
			icon: appConfig.ui.icons.success,
			value: counts.indexed,
		},
		{
			key: 'failed',
			label: t('common.failed'),
			icon: appConfig.ui.icons.caution,
			value: counts.failed,
		},
		{
			key: 'chunks',
			label: t('settings.ai.embedding.chunks'),
			icon: appConfig.ui.icons.rows,
			value: counts.chunks,
		},
	]
})

const hasIndexData = computed(() => {
	const counts = status.value?.counts
	if (!counts) return false
	return counts.pending + counts.processing + counts.indexed + counts.failed + counts.chunks > 0
})

const showIndexDetails = computed(
	() => status.value !== null && (available.value || hasIndexData.value),
)

const lastIndexedText = computed(() => {
	const value = status.value?.lastIndexedAt
	if (!value) return t('settings.ai.embedding.neverIndexed')
	return formatAbsoluteTime(value, locale.value, resolveTimeZone(settings.value.timeZone))
})

const failureText = computed(() =>
	(status.value?.failures ?? [])
		.map((failure) =>
			t('settings.ai.embedding.failureCount', {
				code: failure.code,
				count: failure.count,
			}),
		)
		.join(', '),
)

async function loadStatus() {
	loading.value = true
	failed.value = false
	try {
		status.value = await fetchEmbeddingStatus()
	} catch {
		failed.value = true
	} finally {
		loading.value = false
	}
}

async function clearIndex() {
	if (clearing.value || !status.value) return false
	clearing.value = true
	const action = t('settings.ai.embedding.clearIndex')
	try {
		await $fetch('/api/notes/embeddings', { method: 'DELETE' })
		status.value.counts = { pending: 0, processing: 0, indexed: 0, failed: 0, chunks: 0 }
		status.value.failures = []
		status.value.lastIndexedAt = null
		toast.add({ title: t('settings.ai.embedding.cleared'), color: 'success' })
	} catch (error) {
		toast.add({
			title: t('common.actionFailed', { action }),
			description: error instanceof Error ? error.message : undefined,
			color: 'error',
		})
		return false
	} finally {
		clearing.value = false
	}
}

function openClearDialog() {
	confirmDialog.open({
		title: t('settings.ai.embedding.clearIndex'),
		description: t('settings.ai.embedding.clearDescription'),
		destructive: true,
		confirmLabel: t('common.clear'),
		onConfirm: clearIndex,
	})
}

onMounted(() => {
	if (signedIn.value) void loadStatus()
})

watch(signedIn, (isSignedIn) => {
	if (isSignedIn) {
		void loadStatus()
		return
	}
	status.value = null
	failed.value = false
	loading.value = true
})
</script>

<template>
	<template v-if="signedIn">
		<SettingsItemGroup :label="$t('settings.ai.embedding.label')">
			<SettingsItem
				:label="$t('settings.ai.embedding.configuration')"
				:description="configurationDescription"
				:icon="appConfig.ui.icons.sparkles"
			>
				<UButton
					v-if="failed"
					:icon="appConfig.ui.icons.refresh"
					:label="$t('common.retry')"
					color="neutral"
					variant="soft"
					size="sm"
					@click="loadStatus()"
				/>
				<UIcon
					v-else-if="loading"
					:name="appConfig.ui.icons.loading"
					class="size-4 animate-spin text-muted"
				/>
				<UBadge
					v-else-if="status"
					:label="
						available ? $t('common.available') : $t('common.unavailable')
					"
					:color="available ? 'success' : 'neutral'"
					variant="subtle"
				/>
			</SettingsItem>
		</SettingsItemGroup>
		<SettingsItemGroup v-if="showIndexDetails" :label="$t('settings.ai.embedding.indexStatus')">
			<SettingsItem
				v-for="metric in metrics"
				:key="metric.key"
				:label="metric.label"
				:icon="metric.icon"
			>
				<span class="text-sm font-medium tabular-nums">{{ metric.value }}</span>
			</SettingsItem>
			<SettingsItem
				:label="$t('settings.ai.embedding.lastIndexed')"
				:description="lastIndexedText"
				:icon="appConfig.ui.icons.clock"
			/>
			<SettingsItem
				v-if="failureText"
				:label="$t('common.failures')"
				:description="failureText"
				:icon="appConfig.ui.icons.caution"
			/>
			<SettingsItem
				v-if="isAdmin"
				:label="$t('settings.ai.embedding.clearIndex')"
				:icon="appConfig.ui.icons.trash"
			>
				<UButton
					:label="
						clearing ? $t('common.clearing') : $t('common.clear')
					"
					:loading="clearing"
					:disabled="!hasIndexData"
					color="error"
					variant="soft"
					@click="openClearDialog"
				/>
			</SettingsItem>
		</SettingsItemGroup>
	</template>
</template>
