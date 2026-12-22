<script setup lang="ts">
import type { ListNotesResponse, NoteListItem } from '#shared/types/note'
import type { CommandPaletteGroup, CommandPaletteItem } from '@nuxt/ui'
import type { RouteLocationRaw } from 'vue-router'
import type { CommandPaletteScope } from '~/utils/command-palette'
import { LazyNoteSpaceFormModal, LazyNoteViewFormModal } from '#components'
import { noteStatus } from '#shared/types/note'
import { noteQueryFromFilter } from '~/utils/note-query'

// Keep this modal mounted after close so its child form overlays are created once.
defineOptions({ inheritAttrs: false })

const props = defineProps<{
	scope?: CommandPaletteScope
	query?: string
}>()

const open = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
	close: []
}>()

const { t } = useI18n()
const appConfig = useAppConfig()
const overlay = useOverlay()
const toast = useToast()
const session = useAuthSession()
const noteStore = useNoteStore()
const spaceStore = useSpaceStore()
const { notes, explicitFilter } = storeToRefs(noteStore)

const userId = computed(() => session.value.data?.user?.id)
const signedIn = computed(() => Boolean(userId.value))

const searchTerm = ref('')
const debouncedSearchTerm = refDebounced(searchTerm, 250)
const searching = ref(false)
const noteResults = ref<NoteListItem[]>([])
const semanticSearching = ref(false)
const semanticEnabled = ref(false)
const semanticTerm = ref('')
const semanticResults = ref<NoteListItem[]>([])
let searchId = 0
let semanticSearchId = 0

function resetSemanticSearch() {
	semanticSearchId++
	semanticSearching.value = false
	semanticTerm.value = ''
	semanticResults.value = []
}

const spaceFormModal = overlay.create(LazyNoteSpaceFormModal)
const viewFormModal = overlay.create(LazyNoteViewFormModal)

watch(userId, () => {
	searchId++
	searching.value = false
	noteResults.value = []
	resetSemanticSearch()
})

watch(
	open,
	(isOpen) => {
		searchId++
		searching.value = false
		noteResults.value = []
		resetSemanticSearch()
		if (isOpen && props.scope) applyScope(props.scope)
		searchTerm.value = props.query ?? ''
	},
	{ immediate: true },
)

function close() {
	open.value = false
	emit('close')
}

function onOpenChange(value: boolean) {
	if (!value) close()
}

function navItem(label: string, icon: string, to: RouteLocationRaw): CommandPaletteItem {
	return {
		label,
		icon,
		onSelect: () => {
			close()
			void navigateTo(to)
		},
	}
}

function noteLabel(note: NoteListItem) {
	const content = note.content.replace(/\s+/g, ' ').trim()
	return content.length > 80 ? `${content.slice(0, 80)}…` : content
}

function openNote(note: NoteListItem) {
	noteStore.remember(note)
	const current = notes.value.find((item) => item.id === note.id)
	if (!current || current.status === noteStatus.archived) return
	close()
	openEditor(current)
}

function noteItem(note: NoteListItem): CommandPaletteItem {
	return {
		label: noteLabel(note),
		suffix: spaceStore.spaces.find((space) => space.id === note.spaceId)?.name,
		icon: appConfig.ui.icons.note,
		onSelect: () => openNote(note),
	}
}

async function searchSemantically() {
	const term = searchTerm.value.trim()
	if (!term || !signedIn.value || semanticSearching.value) return
	const id = ++semanticSearchId
	semanticTerm.value = term
	semanticSearching.value = true
	semanticResults.value = []
	try {
		const data = await $fetch<ListNotesResponse>('/api/notes', {
			query: {
				limit: 8,
				...noteQueryFromFilter({ ...explicitFilter.value, q: term }),
				semantic: true,
			},
		})
		if (id !== semanticSearchId) return
		semanticResults.value = data.items.filter((note) => note.userId === userId.value)
	} catch (error) {
		if (id !== semanticSearchId) return
		semanticTerm.value = ''
		semanticResults.value = []
		toast.add({
			title: t('common.actionFailed', { action: t('settings.ai.embedding.label') }),
			description: error instanceof Error ? error.message : undefined,
			color: 'error',
		})
	} finally {
		if (id === semanticSearchId) semanticSearching.value = false
	}
}

const noteGroup = computed<CommandPaletteGroup | null>(() => {
	if (
		!signedIn.value ||
		semanticTerm.value ||
		!searchTerm.value.trim() ||
		!noteResults.value.length
	) {
		return null
	}
	return {
		id: 'notes',
		label: t('commandPalette.notes'),
		ignoreFilter: true,
		items: noteResults.value.map(noteItem),
	}
})

const semanticActionGroup = computed<CommandPaletteGroup | null>(() => {
	const term = searchTerm.value.trim()
	if (!signedIn.value || !semanticEnabled.value || !term || semanticTerm.value) return null
	return {
		id: 'semantic-action',
		label: t('settings.ai.label'),
		ignoreFilter: true,
		items: [
			{
				label: t('commandPalette.semanticSearch'),
				icon: appConfig.ui.icons.sparkles,
				onSelect: () => {
					void searchSemantically()
				},
			},
		],
	}
})

const semanticResultsGroup = computed<CommandPaletteGroup | null>(() => {
	if (!signedIn.value || !semanticTerm.value) return null
	const items: CommandPaletteItem[] = semanticSearching.value
		? [
				{
					label: t('commandPalette.semanticSearching'),
					loading: true,
					disabled: true,
				},
			]
		: semanticResults.value.length
			? semanticResults.value.map(noteItem)
			: [
					{
						label: t('common.noMatch'),
						icon: appConfig.ui.icons.search,
						disabled: true,
					},
				]
	return {
		id: 'semantic-results',
		label: t('commandPalette.semanticResults'),
		ignoreFilter: true,
		items,
	}
})

function applyScope(scope: CommandPaletteScope) {
	if (scope.kind === 'space') noteStore.explicitFilter = { spaceIds: [scope.id] }
	else if (scope.kind === 'tag') noteStore.explicitFilter = { tagIds: [scope.id] }
	else noteStore.explicitFilter = { viewIds: [scope.id] }
}

function createNote() {
	close()
	openEditor()
}

function createSpace() {
	close()
	spaceFormModal.open({ space: null })
}

function saveView() {
	const filter = { ...noteStore.activeFilter }
	close()
	viewFormModal.open({ view: null, filter, nameOnly: true })
}

const commands = computed<CommandPaletteItem[]>(() => {
	if (!signedIn.value) return []
	return [
		{
			label: t('note.newNote'),
			icon: appConfig.ui.icons.notePen,
			onSelect: createNote,
		},
		{
			label: t('space.new'),
			icon: appConfig.ui.icons.space,
			onSelect: createSpace,
		},
	]
})

const groups = computed<CommandPaletteGroup[]>(() => {
	const rows: CommandPaletteGroup[] = []
	if (commands.value.length) {
		rows.push({
			id: 'commands',
			label: t('commandPalette.commands'),
			items: commands.value,
		})
	}
	if (semanticActionGroup.value) rows.push(semanticActionGroup.value)
	if (noteGroup.value) rows.push(noteGroup.value)
	if (semanticResultsGroup.value) rows.push(semanticResultsGroup.value)
	const navigation: CommandPaletteItem[] = [
		navItem(t('note.library'), appConfig.ui.icons.note, { name: 'index' }),
		navItem(t('note.inbox'), appConfig.ui.icons.inbox, { name: 'inbox' }),
	]
	rows.push({
		id: 'navigate',
		label: t('commandPalette.navigate'),
		items: navigation,
	})
	rows.push({
		id: 'settings',
		label: t('settings.label'),
		items: [
			navItem(t('settings.preferences.label'), appConfig.ui.icons.settings, {
				name: 'settings-preferences',
			}),
			navItem(t('settings.shortcuts.label'), appConfig.ui.icons.keyboard, {
				name: 'settings-shortcuts',
			}),
			navItem(t('settings.account.label'), appConfig.ui.icons.user, { name: 'settings-account' }),
			navItem(t('settings.apiKeys.label'), appConfig.ui.icons.key, { name: 'settings-api-keys' }),
		],
	})
	return rows
})

watch(searchTerm, (value) => {
	searchId++
	noteResults.value = []
	const term = value.trim()
	searching.value = Boolean(term && signedIn.value)
	resetSemanticSearch()
})

watch(semanticEnabled, resetSemanticSearch)
watch(explicitFilter, resetSemanticSearch, { deep: true })

watch([debouncedSearchTerm, userId, explicitFilter], async ([value]) => {
	const term = value.trim()
	const id = ++searchId
	if (!term || !signedIn.value || semanticTerm.value) {
		if (id === searchId) searching.value = false
		return
	}
	searching.value = true
	try {
		const data = await $fetch<ListNotesResponse>('/api/notes', {
			query: { limit: 8, ...noteQueryFromFilter({ ...explicitFilter.value, q: term }) },
		})
		if (id !== searchId) return
		noteResults.value = data.items.filter((note) => note.userId === userId.value)
	} catch {
		if (id === searchId) noteResults.value = []
	} finally {
		if (id === searchId) searching.value = false
	}
})
</script>

<template>
	<UModal
		v-model:open="open"
		:title="t('commandPalette.label')"
		:ui="{ content: 'max-w-2xl p-0 sm:max-w-2xl' }"
		@update:open="onOpenChange"
	>
		<template #content>
			<UCommandPalette
				v-model:search-term="searchTerm"
				:groups="groups"
				:loading="searching || semanticSearching"
				:placeholder="t('commandPalette.placeholder')"
				:close="true"
				preserve-group-order
				class="h-96 max-h-[calc(100dvh-4rem)]"
				@update:open="onOpenChange"
			>
				<template #close>
					<div class="flex items-center gap-1">
						<NoteFilterMenu
							v-if="signedIn"
							:model-value="explicitFilter"
							@update:model-value="noteStore.explicitFilter = $event"
							@create-space="createSpace"
							@save-view="saveView"
						/>
						<UTooltip v-if="signedIn" :text="t('settings.ai.embedding.label')">
							<UButton
								:icon="appConfig.ui.icons.sparkles"
								:color="semanticEnabled ? 'primary' : 'neutral'"
								:variant="semanticEnabled ? 'soft' : 'ghost'"
								size="sm"
								:aria-label="t('settings.ai.embedding.label')"
								:aria-pressed="semanticEnabled"
								@click="semanticEnabled = !semanticEnabled"
							/>
						</UTooltip>
						<UButton
							:icon="appConfig.ui.icons.close"
							color="neutral"
							variant="ghost"
							size="sm"
							:aria-label="t('common.close')"
							@click="close"
						/>
					</div>
				</template>
				<template #empty>
					{{ t('common.noMatch') }}
				</template>
			</UCommandPalette>
		</template>
	</UModal>
</template>
