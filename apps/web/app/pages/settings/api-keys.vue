<script setup lang="ts">
import type { ApiKey } from '@better-auth/api-key'
import { apiKeyPermissions, type ApiKeyPermissions } from '#shared/types/api-key'
import { formatAbsoluteTime } from '~/utils/time'

definePageMeta({ layout: false, title: 'settings.apiKeys.label' })
useSeoMeta({ title: $t('settings.apiKeys.label') })

type ApiKeyItem = Omit<ApiKey, 'key'>

const { t, locale } = useI18n()
const toast = useToast()
const appConfig = useAppConfig()
const authClient = useAuth()
const { copy } = useClipboard()

const keys = ref<ApiKeyItem[]>([])
const loading = ref(true)
const busy = ref(false)

const form = reactive({
	name: '',
	permissions: {} as ApiKeyPermissions,
	neverExpires: true,
	expiresInDays: 30 as number | null,
})

const dialog = reactive({
	create: false,
	edit: false,
	delete: false,
	created: false,
	reveal: true,
	createdKey: null as string | null,
	editing: null as ApiKeyItem | null,
	deleting: null as ApiKeyItem | null,
})

const defaultPermissions = Object.fromEntries(
	Object.entries(apiKeyPermissions).map(([resource, actions]) => [
		resource,
		actions.filter((action) => action !== 'delete'),
	]),
) as ApiKeyPermissions

const [DefineKeyForm, ReuseKeyForm] = createReusableTemplate()

watch(
	() => dialog.created,
	(open) => {
		if (!open) dialog.createdKey = null
	},
)

function keyExpiry(key: ApiKeyItem) {
	return key.expiresAt
		? t('settings.apiKeys.expiresAt', {
				date: formatAbsoluteTime(key.expiresAt, locale.value),
			})
		: t('settings.apiKeys.neverExpires')
}

function keyMeta(key: ApiKeyItem) {
	const lines = [t('common.createdAt', { time: formatAbsoluteTime(key.createdAt, locale.value) })]
	if (key.lastRequest)
		lines.push(
			t('settings.apiKeys.lastUsedAt', {
				date: formatAbsoluteTime(key.lastRequest, locale.value),
			}),
		)
	if (key.requestCount > 0)
		lines.push(t('settings.apiKeys.requestCount', { count: key.requestCount }))
	return lines.join('\n')
}

function hasPermission(resource: string, action: string) {
	return form.permissions[resource]?.includes(action) ?? false
}

function togglePermission(resource: string, action: string, checked: boolean | 'indeterminate') {
	const actions = new Set(form.permissions[resource])
	if (checked === true) actions.add(action)
	else actions.delete(action)
	const next = { ...form.permissions }
	if (actions.size) next[resource] = [...actions]
	else delete next[resource]
	form.permissions = next
}

function setExpiry(key: ApiKeyItem) {
	if (!key.expiresAt) {
		form.neverExpires = true
		form.expiresInDays = 30
		return
	}
	const remaining = Math.ceil((new Date(key.expiresAt).getTime() - Date.now()) / 86_400_000)
	form.neverExpires = false
	form.expiresInDays = Math.min(365, Math.max(1, remaining))
}

async function load() {
	loading.value = true
	try {
		const { data, error } = await authClient.apiKey.list({
			query: { limit: 100, sortBy: 'createdAt', sortDirection: 'desc' },
		})
		if (error) {
			toast.add({
				title: t('common.actionFailed', { action: t('settings.apiKeys.label') }),
				description: error.message,
				color: 'error',
			})
			return
		}
		keys.value = data?.apiKeys ?? []
	} finally {
		loading.value = false
	}
}

onMounted(() => void load())

function openCreate() {
	dialog.createdKey = null
	form.name = `${t('settings.apiKeys.label')} ${keys.value.length + 1}`
	form.permissions = { ...defaultPermissions }
	form.neverExpires = true
	form.expiresInDays = 30
	dialog.create = true
}

function openCreated() {
	if (!dialog.createdKey) return
	nextTick(() => {
		dialog.created = true
	})
}

function openEdit(key: ApiKeyItem) {
	dialog.editing = key
	form.name = key.name ?? ''
	form.permissions = key.permissions ?? {}
	setExpiry(key)
	dialog.edit = true
}

function openDelete(key: ApiKeyItem) {
	dialog.deleting = key
	dialog.delete = true
}

function readName(action: string) {
	const trimmed = form.name.trim()
	if (trimmed) return trimmed
	toast.add({
		title: t('common.actionFailed', { action }),
		description: t('common.required', { label: t('settings.apiKeys.name') }),
		color: 'error',
	})
	return null
}

function readExpiry(action: string): { expiresIn: number | null } | null {
	if (form.neverExpires) return { expiresIn: null }
	const days = form.expiresInDays ?? 0
	if (days >= 1) return { expiresIn: days * 86400 }
	toast.add({
		title: t('common.actionFailed', { action }),
		description: t('common.invalid', { label: t('settings.apiKeys.days') }),
		color: 'error',
	})
	return null
}

async function create() {
	if (busy.value) return false
	const action = t('common.create')
	const trimmed = readName(action)
	if (!trimmed) return false
	const expiry = readExpiry(action)
	if (!expiry) return false
	busy.value = true
	try {
		const { data, error } = await authClient.apiKey.create({
			name: trimmed,
			...expiry,
			permissions: form.permissions,
		})
		if (error) {
			toast.add({
				title: t('common.actionFailed', { action }),
				description: error.message,
				color: 'error',
			})
			return false
		}
		dialog.createdKey = data?.key ?? null
		if (dialog.createdKey) dialog.reveal = true
		await load()
	} finally {
		busy.value = false
	}
}

async function updateKey() {
	if (busy.value || !dialog.editing) return false
	const action = t('common.save')
	const trimmed = readName(action)
	if (!trimmed) return false
	const expiry = readExpiry(action)
	if (!expiry) return false
	const key = dialog.editing
	busy.value = true
	try {
		const { error } = await authClient.apiKey.update({
			keyId: key.id,
			name: trimmed,
			...expiry,
			permissions: form.permissions,
		})
		if (error) {
			toast.add({
				title: t('common.actionFailed', { action }),
				description: error.message,
				color: 'error',
			})
			return false
		}
		toast.add({ title: t('common.saved'), color: 'success' })
		await load()
	} finally {
		busy.value = false
	}
}

async function remove() {
	if (busy.value || !dialog.deleting) return false
	const key = dialog.deleting
	busy.value = true
	try {
		const { error } = await authClient.apiKey.delete({ keyId: key.id })
		if (error) {
			toast.add({
				title: t('common.actionFailed', { action: t('common.delete') }),
				description: error.message,
				color: 'error',
			})
			return false
		}
		await load()
	} finally {
		busy.value = false
	}
}

async function copyCreated() {
	if (!dialog.createdKey) return false
	try {
		await copy(dialog.createdKey)
	} catch {
		toast.add({
			title: t('common.actionFailed', { action: t('common.copy') }),
			color: 'error',
		})
		return false
	}
	toast.add({ title: t('common.copied'), color: 'success' })
}
</script>

<template>
	<NuxtLayout name="settings">
		<template #header-actions>
			<UButton
				:icon="appConfig.ui.icons.plus"
				:label="$t('common.create')"
				color="neutral"
				variant="ghost"
				@click="openCreate"
			/>
		</template>
		<DefineKeyForm>
			<div class="flex flex-col gap-4">
				<UFormField :label="$t('settings.apiKeys.name')">
					<UInput
						v-model="form.name"
						:placeholder="$t('common.placeholder', { label: $t('settings.apiKeys.name') })"
						class="w-full"
					/>
				</UFormField>
				<USwitch v-model="form.neverExpires" :label="$t('settings.apiKeys.neverExpires')" />
				<UFormField v-if="!form.neverExpires" :label="$t('settings.apiKeys.days')">
					<UInputNumber v-model="form.expiresInDays" :min="1" :max="365" class="w-full" />
				</UFormField>
				<div class="flex flex-col gap-2">
					<span class="text-sm font-medium">{{ $t('settings.apiKeys.permissions') }}</span>
					<span class="text-xs text-muted">
						{{ $t('settings.apiKeys.permissionsDescription') }}
					</span>
					<div
						v-for="(actions, resource) in apiKeyPermissions"
						:key="resource"
						class="flex flex-col gap-1"
					>
						<span class="text-xs font-medium text-muted">
							{{ $t(`settings.apiKeys.permissionResources.${resource}`) }}
						</span>
						<UCheckbox
							v-for="action in actions"
							:key="action"
							:model-value="hasPermission(resource, action)"
							:label="$t(`settings.apiKeys.permissionActions.${action}`)"
							@update:model-value="togglePermission(resource, action, $event)"
						/>
					</div>
				</div>
			</div>
		</DefineKeyForm>
		<SettingsItemGroup v-if="keys.length">
			<SettingsItem v-for="key in keys" :key="key.id" :label="key.name || key.start || key.id">
				<template #description>
					<UTooltip :text="keyMeta(key)" :ui="{ content: 'whitespace-pre-line' }">
						<span class="truncate text-xs text-muted">{{ keyExpiry(key) }}</span>
					</UTooltip>
				</template>
				<UTooltip :text="$t('common.edit')">
					<UButton
						:icon="appConfig.ui.icons.edit"
						color="neutral"
						variant="ghost"
						:aria-label="$t('common.edit')"
						@click="openEdit(key)"
					/>
				</UTooltip>
				<UTooltip :text="$t('common.delete')">
					<UButton
						:icon="appConfig.ui.icons.trash"
						color="error"
						variant="ghost"
						:aria-label="$t('common.delete')"
						@click="openDelete(key)"
					/>
				</UTooltip>
			</SettingsItem>
		</SettingsItemGroup>
		<UEmpty
			v-if="!loading && !keys.length"
			:icon="appConfig.ui.icons.key"
			:title="$t('settings.apiKeys.empty')"
			:description="$t('settings.apiKeys.description')"
		>
			<template #actions>
				<UButton
					:icon="appConfig.ui.icons.plus"
					:label="$t('settings.apiKeys.new')"
					@click="openCreate"
				/>
			</template>
		</UEmpty>
		<DialogModal
			v-model:open="dialog.create"
			:title="$t('settings.apiKeys.new')"
			:confirm-label="$t('common.create')"
			:on-confirm="create"
			@close="openCreated"
		>
			<ReuseKeyForm />
		</DialogModal>
		<DialogModal
			v-model:open="dialog.created"
			:title="$t('settings.apiKeys.created')"
			:description="$t('settings.apiKeys.createdDescription')"
			:confirm-label="$t('common.copy')"
			:cancel-label="$t('common.close')"
			:on-confirm="copyCreated"
		>
			<UFormField v-if="dialog.createdKey" :label="$t('settings.apiKeys.key')">
				<UInput
					:model-value="dialog.createdKey"
					:type="dialog.reveal ? 'text' : 'password'"
					readonly
					class="w-full font-mono"
					:ui="{ trailing: 'pe-1' }"
				>
					<template #trailing>
						<UTooltip
							:text="dialog.reveal ? $t('settings.apiKeys.hide') : $t('settings.apiKeys.show')"
						>
							<UButton
								:icon="dialog.reveal ? appConfig.ui.icons.eyeOff : appConfig.ui.icons.eye"
								color="neutral"
								variant="link"
								:aria-label="
									dialog.reveal ? $t('settings.apiKeys.hide') : $t('settings.apiKeys.show')
								"
								@click="dialog.reveal = !dialog.reveal"
							/>
						</UTooltip>
					</template>
				</UInput>
			</UFormField>
		</DialogModal>
		<DialogModal
			v-model:open="dialog.edit"
			:title="$t('settings.apiKeys.edit')"
			:confirm-label="$t('common.save')"
			:on-confirm="updateKey"
		>
			<ReuseKeyForm />
		</DialogModal>
		<DialogModal
			v-model:open="dialog.delete"
			destructive
			:title="$t('settings.apiKeys.delete')"
			:description="$t('settings.apiKeys.deleteDescription')"
			:confirm-label="$t('common.delete')"
			:on-confirm="remove"
		/>
	</NuxtLayout>
</template>
