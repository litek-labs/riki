<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { LazyNoteOutboxModal } from '#components'

const { t } = useI18n()
const toast = useToast()
const appConfig = useAppConfig()
const authClient = useAuth()
const noteStore = useNoteStore()
const { outboxRows } = storeToRefs(noteStore)
const overlay = useOverlay()

const session = useAuthSession()
const user = computed(() => session.value.data?.user ?? null)
const outboxModal = overlay.create(LazyNoteOutboxModal)

async function handleSignOut() {
	const { error } = await authClient.signOut()
	if (error) {
		toast.add({
			title: t('common.actionFailed', { action: t('auth.signOut') }),
			description: error instanceof Error ? error.message : undefined,
			color: 'error',
		})
		return
	}
	await navigateTo({ name: 'auth-sign-in' })
}

function openOutbox() {
	void outboxModal.open()
}

const outboxItem = computed<DropdownMenuItem>(() => ({
	label: t('note.outbox'),
	slot: 'outbox',
	onSelect: openOutbox,
}))

const baseItems = computed<DropdownMenuItem[]>(() => [
	...(user.value?.username
		? [
				{
					label: t('profile.label'),
					icon: appConfig.ui.icons.user,
					to: {
						name: 'user-username' as const,
						params: { username: user.value.username },
					},
				},
			]
		: []),
	{
		label: t('settings.label'),
		icon: appConfig.ui.icons.settings,
		to: { name: 'settings-preferences' },
	},
])

const dropdownMenuItems = computed<DropdownMenuItem[][]>(() => {
	if (!user.value) {
		return [
			[
				{
					label: t('auth.signIn'),
					icon: appConfig.ui.icons.signIn,
					to: { name: 'auth-sign-in' },
				},
			],
			baseItems.value,
			...(outboxRows.value.length ? [[outboxItem.value]] : []),
		]
	}
	return [
		baseItems.value,
		[outboxItem.value],
		[
			{
				label: t('auth.signOut'),
				icon: appConfig.ui.icons.signOut,
				onSelect: handleSignOut,
			},
		],
	]
})
</script>

<template>
	<UDropdownMenu :items="dropdownMenuItems">
		<UButton
			v-if="user"
			:avatar="{ src: user.image ?? undefined, alt: user.name }"
			:label="user.name"
			:trailing-icon="appConfig.ui.icons.chevronUpDown"
			color="neutral"
			variant="ghost"
			class="w-full overflow-hidden px-2"
			:ui="{
				label: 'truncate',
				trailingIcon: 'text-dimmed',
			}"
		/>
		<UTooltip v-else :text="$t('header.openAppMenu')">
			<UButton :icon="appConfig.ui.icons.menu" color="neutral" variant="ghost" />
		</UTooltip>
		<template #outbox>
			<div class="flex w-full min-w-0 items-center gap-1.5">
				<UIcon
					:name="appConfig.ui.icons.cloudUpload"
					class="size-5 shrink-0 text-dimmed group-data-highlighted:text-default"
				/>
				<span class="min-w-0 truncate">{{ t('note.outbox') }}</span>
				<span
					v-if="outboxRows.length"
					class="ms-auto shrink-0 rounded-full bg-elevated px-1.5 text-[0.6875rem] font-medium text-muted tabular-nums"
					:aria-label="t('note.outboxCount', { count: outboxRows.length })"
				>
					{{ outboxRows.length }}
				</span>
			</div>
		</template>
	</UDropdownMenu>
</template>
