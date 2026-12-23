<script setup lang="ts">
import { LazyDialogModal } from '#components'

function fetchEmbeddingStatus() {
	return $fetch('/api/notes/embeddings')
}

function fetchEmbeddingRebuild() {
	return $fetch('/api/notes/embeddings/rebuild')
}

function startEmbeddingRebuild(force: boolean) {
	return $fetch('/api/notes/embeddings/rebuild', {
		method: 'POST',
		body: { force },
	})
}

type EmbeddingStatus = Awaited<ReturnType<typeof fetchEmbeddingStatus>>
type EmbeddingRebuildJob = NonNullable<Awaited<ReturnType<typeof fetchEmbeddingRebuild>>['rebuild']>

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
const starting = ref(false)
const rebuild = ref<EmbeddingRebuildJob | null>(null)
const rebuildFetching = ref(false)
let rebuildErrorNotified = false

const available = computed(() => Boolean(status.value?.enabled && status.value.provider))

const rebuilding = computed(() => {
	const value = rebuild.value?.status
	return value === 'queued' || value === 'queueing' || value === 'indexing'
})

const rebuildHasWarnings = computed(() => {
	const job = rebuild.value
	return Boolean(job && job.status === 'completed' && (job.failed > 0 || job.retrying > 0))
})

const rebuildStatusText = computed(() => {
	const job = rebuild.value
	if (!job) return ''
	switch (job.status) {
		case 'queued':
			return t('settings.ai.embedding.rebuildWaiting')
		case 'queueing':
			return t('settings.ai.embedding.rebuildQueueing')
		case 'indexing':
			return t('settings.ai.embedding.rebuildIndexing')
		case 'failed':
			return t('settings.ai.embedding.rebuildFailed')
		default:
			return job.queued === 0
				? t('settings.ai.embedding.nothingToRebuild')
				: t('settings.ai.embedding.rebuildCompleted')
	}
})

const rebuildDetailText = computed(() => {
	const job = rebuild.value
	if (!job) return ''
	const parts: string[] = []
	if (job.status === 'failed' && job.errorCode) {
		parts.push(t('settings.ai.embedding.rebuildErrorCode', { code: job.errorCode }))
	}
	if (job.status === 'indexing') {
		parts.push(
			t('settings.ai.embedding.processedOfQueued', {
				processed: job.processed,
				queued: job.queued,
			}),
		)
	} else if (job.queued > 0) {
		parts.push(t('settings.ai.embedding.queuedCount', { count: job.queued }))
	}
	if (job.indexed > 0) {
		parts.push(t('settings.ai.embedding.indexedCount', { count: job.indexed }))
	}
	if (job.failed > 0) {
		parts.push(t('settings.ai.embedding.failedCount', { count: job.failed }))
	}
	if (job.retrying > 0) {
		parts.push(t('settings.ai.embedding.retryingCount', { count: job.retrying }))
	}
	if (job.removed > 0) {
		parts.push(t('settings.ai.embedding.removedCount', { count: job.removed }))
	}
	return parts.join(' · ')
})

const rebuildProgressValue = computed(() => {
	const job = rebuild.value
	if (!job || job.status !== 'indexing' || job.queued === 0) return null
	return Math.min(job.processed, job.queued)
})

const rebuildProgressMax = computed(() => Math.max(rebuild.value?.queued ?? 0, 1))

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

const { pause: pauseRebuildPolling, resume: resumeRebuildPolling } = useIntervalFn(
	() => {
		void loadRebuild(true)
	},
	1000,
	{ immediate: false },
)

function applyRebuild(job: EmbeddingRebuildJob | null, notifyTerminal = false) {
	const wasActive = rebuilding.value
	rebuild.value = job
	if (rebuilding.value) {
		resumeRebuildPolling()
		return
	}
	pauseRebuildPolling()
	if (!notifyTerminal || !wasActive || !job) return
	void loadStatus()
	if (job.status === 'completed') {
		if (job.queued === 0) {
			toast.add({ title: t('settings.ai.embedding.nothingToRebuild'), color: 'success' })
		} else {
			toast.add({
				title: t('settings.ai.embedding.rebuildCompleted'),
				color: job.failed || job.retrying ? 'warning' : 'success',
			})
		}
		return
	}
	if (job.status === 'failed') {
		toast.add({
			title: t('settings.ai.embedding.rebuildFailed'),
			description: job.errorCode
				? t('settings.ai.embedding.rebuildErrorCode', { code: job.errorCode })
				: undefined,
			color: 'error',
		})
	}
}

async function loadRebuild(notifyTerminal = false) {
	if (rebuildFetching.value || !isAdmin.value) return
	rebuildFetching.value = true
	try {
		const response = await fetchEmbeddingRebuild()
		rebuildErrorNotified = false
		applyRebuild(response.rebuild, notifyTerminal)
	} catch (error) {
		if (!rebuildErrorNotified) {
			rebuildErrorNotified = true
			toast.add({
				title: t('settings.ai.embedding.rebuildLoadFailed'),
				description: error instanceof Error ? error.message : undefined,
				color: 'error',
			})
		}
	} finally {
		rebuildFetching.value = false
	}
}

async function clearIndex() {
	if (clearing.value || starting.value || rebuilding.value || !status.value) return false
	clearing.value = true
	const action = t('settings.ai.embedding.clearIndex')
	try {
		await $fetch('/api/notes/embeddings', { method: 'DELETE' })
		status.value.counts = { pending: 0, processing: 0, indexed: 0, failed: 0, chunks: 0 }
		status.value.failures = []
		status.value.lastIndexedAt = null
		rebuild.value = null
		rebuildErrorNotified = false
		pauseRebuildPolling()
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

async function rebuildIndex() {
	if (starting.value || rebuilding.value || clearing.value || !available.value) return false
	starting.value = true
	const action = t('settings.ai.embedding.rebuildIndex')
	try {
		const job = await startEmbeddingRebuild(false)
		rebuildErrorNotified = false
		applyRebuild(job)
		toast.add({ title: t('settings.ai.embedding.rebuildQueued'), color: 'success' })
	} catch (error) {
		toast.add({
			title: t('common.actionFailed', { action }),
			description: error instanceof Error ? error.message : undefined,
			color: 'error',
		})
		return false
	} finally {
		starting.value = false
	}
}

function openClearDialog() {
	if (rebuilding.value || starting.value || clearing.value || !hasIndexData.value) return
	confirmDialog.open({
		title: t('settings.ai.embedding.clearIndex'),
		description: t('settings.ai.embedding.clearDescription'),
		destructive: true,
		confirmLabel: t('common.clear'),
		onConfirm: clearIndex,
	})
}

function openRebuildDialog() {
	if (rebuilding.value || starting.value || clearing.value || !available.value) return
	confirmDialog.open({
		title: t('settings.ai.embedding.rebuildIndex'),
		description: t('settings.ai.embedding.rebuildDescription'),
		confirmLabel: t('settings.ai.embedding.rebuildIndex'),
		onConfirm: rebuildIndex,
	})
}

onMounted(() => {
	if (!signedIn.value) return
	void loadStatus()
	if (isAdmin.value) void loadRebuild()
})

watch(signedIn, (value) => {
	if (value) {
		void loadStatus()
		if (isAdmin.value) void loadRebuild()
		return
	}
	status.value = null
	failed.value = false
	loading.value = true
	rebuild.value = null
	rebuildErrorNotified = false
	pauseRebuildPolling()
})

watch(isAdmin, (admin) => {
	if (!signedIn.value) return
	if (admin) {
		void loadRebuild()
		return
	}
	rebuild.value = null
	rebuildErrorNotified = false
	pauseRebuildPolling()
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
		</SettingsItemGroup>
		<SettingsItemGroup
			v-if="isAdmin && showIndexDetails"
			:label="$t('settings.ai.embedding.indexMaintenance')"
		>
			<SettingsItem
				:label="$t('settings.ai.embedding.rebuildIndex')"
				:description="$t('settings.ai.embedding.rebuildSummary')"
				:icon="appConfig.ui.icons.refresh"
			>
				<UButton
					:label="
						rebuilding
							? $t('settings.ai.embedding.rebuilding')
							: $t('settings.ai.embedding.rebuildIndex')
					"
					:loading="starting || rebuilding"
					:disabled="!available || clearing || rebuilding || starting"
					color="neutral"
					variant="soft"
					@click="openRebuildDialog"
				/>
			</SettingsItem>
			<SettingsItem
				:label="$t('settings.ai.embedding.clearIndex')"
				:icon="appConfig.ui.icons.trash"
			>
				<UButton
					:label="
						clearing ? $t('common.clearing') : $t('common.clear')
					"
					:loading="clearing"
					:disabled="!hasIndexData || rebuilding || starting || clearing"
					color="error"
					variant="soft"
					@click="openClearDialog"
				/>
			</SettingsItem>
			<div
				v-if="rebuild"
				class="flex flex-col gap-2 rounded-t-md rounded-b-xl bg-muted p-4 dark:bg-muted/50"
			>
				<div class="flex items-center gap-2">
					<UIcon
						v-if="rebuilding"
						:name="appConfig.ui.icons.loading"
						class="size-5 shrink-0 animate-spin text-muted"
					/>
					<UIcon
						v-else-if="rebuild.status === 'failed'"
						:name="appConfig.ui.icons.error"
						class="size-5 shrink-0 text-error"
					/>
					<UIcon
						v-else-if="rebuildHasWarnings"
						:name="appConfig.ui.icons.caution"
						class="size-5 shrink-0 text-warning"
					/>
					<UIcon
						v-else
						:name="appConfig.ui.icons.success"
						class="size-5 shrink-0 text-success"
					/>
					<span class="min-w-0 flex-1 truncate text-sm font-medium">
						{{ rebuildStatusText }}
					</span>
				</div>
				<UProgress
					v-if="rebuilding"
					:model-value="rebuildProgressValue"
					:max="rebuildProgressMax"
					:aria-label="$t('settings.ai.embedding.rebuildProgress')"
					size="sm"
				/>
				<span v-if="rebuildDetailText" class="text-xs text-pretty text-muted">
					{{ rebuildDetailText }}
				</span>
			</div>
		</SettingsItemGroup>
	</template>
</template>
