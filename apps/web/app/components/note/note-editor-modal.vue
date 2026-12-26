<script setup lang="ts">
import type { NoteAttachment } from '#shared/types/attachment'
import type { ListNotesResponse, Note, NoteVisibility } from '#shared/types/note'
import type {
	DropdownMenuItem,
	EditorCustomHandlers,
	EditorSuggestionMenuItem,
	EditorToolbarItem,
} from '@nuxt/ui'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { LazyNoteSpaceFormModal } from '#components'
import { attachmentKindFor } from '#shared/types/attachment'
import { noteSort, noteVisibility, noteVisibilityValues } from '#shared/types/note'
import { cleanText } from '#shared/utils/link-preview'
import { normalizeNoteImageSource } from '#shared/utils/note-content'
import { noteReferenceHref } from '#shared/utils/note-reference'
import { noteVisibilityMeta } from '~/utils/note-visibility'
import { tagMention } from '~/utils/tiptap-tag'

const props = defineProps<{
	note?: Note | null
	initialContent?: string | null
}>()

const open = defineModel<boolean>('open', { default: false })

const toast = useToast()
const appConfig = useAppConfig()
const headingLevels = [
	{ level: 1, icon: appConfig.ui.icons.heading1, label: 'note.heading1' },
	{ level: 2, icon: appConfig.ui.icons.heading2, label: 'note.heading2' },
	{ level: 3, icon: appConfig.ui.icons.heading3, label: 'note.heading3' },
	{ level: 4, icon: appConfig.ui.icons.heading4, label: 'note.heading4' },
] as const
const overlay = useOverlay()
const noteStore = useNoteStore()
const draftStore = useDraftStore()
const viewStore = useViewStore()
const spaceStore = useSpaceStore()

const spaceFormModal = overlay.create(LazyNoteSpaceFormModal)
const [DefineEditorBody, ReuseEditorBody] = createReusableTemplate()
const [DefineEditorFooter, ReuseEditorFooter] = createReusableTemplate()
const isDesktop = useMediaQuery('(min-width: 768px)')

const content = ref('')
const spaceId = ref<string | null>(null)
const visibility = ref<NoteVisibility>(noteVisibility.private)
const sending = ref(false)
const attachments = ref<NoteAttachment[]>([])
const { uploading, uploadAttachment } = useAttachmentUpload()
const imageUploading = ref(false)

const fileInput = useTemplateRef<HTMLInputElement>('fileInput')

const draftScope = computed(() => draftStore.scopeFor(props.note?.id))
const baseline = computed(() => props.note?.content ?? '')
const initialContent = computed(() => props.initialContent?.trim() ?? '')
const visibleAttachments = computed(() =>
	attachments.value.filter((attachment) => {
		if (attachmentKindFor(attachment.contentType) !== 'image') return true
		const source = normalizeNoteImageSource(attachment.url)
		return !source || !content.value.includes(source)
	}),
)

watch(
	() => open.value,
	(isOpen) => {
		if (!isOpen) {
			imageUploading.value = false
			return
		}
		void spaceStore.load()
		content.value = draftStore.load(draftScope.value) || baseline.value
		if (!props.note && initialContent.value && !content.value.includes(initialContent.value)) {
			content.value = content.value
				? `${content.value.trimEnd()}\n\n${initialContent.value}`
				: initialContent.value
		}
		spaceId.value = props.note ? props.note.spaceId : (viewStore.baseFilter.spaceId ?? null)
		visibility.value = props.note?.visibility ?? noteVisibility.private
		attachments.value = props.note?.attachments ?? []
		imageUploading.value = false
	},
	{ immediate: true },
)

watch(content, (value) => {
	if (!open.value) return
	if (value === baseline.value) {
		draftStore.discard(draftScope.value)
		return
	}
	draftStore.save(draftScope.value, value)
})

const editorRef = useTemplateRef<any>('editorRef')
const linkPopoverRef = useTemplateRef<{
	openAt: (position?: number, href?: string) => void
	openAtSelection: () => void
}>('linkPopoverRef')
const imagePopoverRef = useTemplateRef<{
	openAt: (position?: number) => void
	openAtSelection: () => void
}>('imagePopoverRef')

const isEmpty = computed(() => !content.value.trim() && !attachments.value.length)

function openFilePicker() {
	fileInput.value?.click()
}

function addAttachment(attachment: NoteAttachment) {
	attachments.value = [...attachments.value, attachment]
}

async function handleFiles(event: Event) {
	const input = event.target as HTMLInputElement
	const files = [...(input.files ?? [])]
	input.value = ''
	for (const file of files) {
		const attachment = await uploadAttachment(file, file.name)
		if (attachment) addAttachment(attachment)
	}
}

function removeAttachment(attachment: NoteAttachment) {
	attachments.value = attachments.value.filter((item) => item.id !== attachment.id)
	if (attachment.noteId) return
	void $fetch(`/api/attachments/${encodeURIComponent(attachment.id)}`, {
		method: 'DELETE',
	}).catch((error) => {
		toast.add({
			title: $t('common.actionFailed', { action: $t('common.delete') }),
			description: error instanceof Error ? error.message : undefined,
			color: 'error',
		})
	})
}

const toolbarItems = computed<EditorToolbarItem[]>(() => [
	{
		icon: appConfig.ui.icons.heading,
		tooltip: { text: $t('note.headings') },
		content: { align: 'start' },
		items: headingLevels.map(({ level, icon, label }) => ({
			kind: 'heading' as const,
			level,
			icon,
			label: $t(label),
		})),
	},
	{ kind: 'mark', mark: 'bold', icon: appConfig.ui.icons.bold },
	{ kind: 'mark', mark: 'italic', icon: appConfig.ui.icons.italic },
	{ kind: 'bulletList', icon: appConfig.ui.icons.bulletList },
	{ kind: 'orderedList', icon: appConfig.ui.icons.orderedList },
	{ kind: 'taskList', icon: appConfig.ui.icons.taskList },
	{ kind: 'codeBlock', icon: appConfig.ui.icons.code },
	{ kind: 'link', slot: 'link' },
	{ kind: 'image', slot: 'image' },
])

function openLinkPopover() {
	linkPopoverRef.value?.openAtSelection()
}

function openImagePopover() {
	imagePopoverRef.value?.openAtSelection()
}

function openImageFromMenu(event: Event) {
	event.preventDefault()
	openImagePopover()
}

const editorHandlers = {
	link: {
		canExecute: () => true,
		execute: (editor) => {
			openLinkPopover()
			return editor.chain()
		},
		isActive: (editor) => editor.isActive('link'),
	},
	image: {
		canExecute: () => true,
		execute: (editor) => {
			openImagePopover()
			return editor.chain()
		},
		isActive: (editor) => editor.isActive('image'),
	},
} satisfies EditorCustomHandlers

const suggestionItems = computed<EditorSuggestionMenuItem<typeof editorHandlers>[][]>(() => [
	[
		{ type: 'label', label: $t('note.text') },
		{ kind: 'paragraph', label: $t('note.paragraph'), icon: appConfig.ui.icons.paragraph },
		...headingLevels.map(({ level, icon, label }) => ({
			kind: 'heading' as const,
			level,
			icon,
			label: $t(label),
		})),
	],
	[
		{ type: 'label', label: $t('note.lists') },
		{
			kind: 'bulletList',
			label: $t('note.bulletList'),
			icon: appConfig.ui.icons.bulletList,
		},
		{
			kind: 'orderedList',
			label: $t('note.orderedList'),
			icon: appConfig.ui.icons.orderedList,
		},
		{
			kind: 'taskList',
			label: $t('note.taskList'),
			icon: appConfig.ui.icons.taskList,
		},
	],
	[
		{ type: 'label', label: $t('common.insert') },
		{ kind: 'blockquote', label: $t('note.blockquote'), icon: appConfig.ui.icons.quote },
		{ kind: 'codeBlock', label: $t('note.codeBlock'), icon: appConfig.ui.icons.code },
		{ kind: 'horizontalRule', label: $t('note.divider'), icon: appConfig.ui.icons.minus },
		{ kind: 'link', label: $t('note.link'), icon: appConfig.ui.icons.link },
		{ kind: 'image', label: $t('note.attachImage'), icon: appConfig.ui.icons.image },
	],
])

const addMenuOpen = ref(false)
const addMenuReferenceMode = ref(false)
const addMenuSearch = ref('')
const referenceResults = ref<{ id: string; excerpt: string }[]>([])
const referenceLoading = ref(false)
const referenceSearchVersion = ref(0)

const addMenuSearchFilter = computed(() => ({
	placeholder: $t('note.referenceSearchPlaceholder'),
}))
const addMenuFilter = computed(() =>
	addMenuReferenceMode.value ? addMenuSearchFilter.value : false,
)

async function searchReferences() {
	const version = ++referenceSearchVersion.value
	referenceLoading.value = true
	const q = addMenuSearch.value.trim()
	const data = await $fetch<ListNotesResponse>('/api/notes', {
		query: {
			limit: 8,
			sort: noteSort.updatedDesc,
			...(q ? { q } : {}),
		},
	}).catch(() => null)
	if (version !== referenceSearchVersion.value) return
	referenceResults.value = (data?.items ?? []).map((note) => ({
		id: note.id,
		excerpt: cleanText(note.content, 80) ?? $t('note.outboxUntitled'),
	}))
	referenceLoading.value = false
}

const debouncedReferenceSearch = useDebounceFn(searchReferences, 180)

watch(addMenuSearch, () => {
	if (addMenuOpen.value && addMenuReferenceMode.value) void debouncedReferenceSearch()
})

function onAddMenuOpen(isOpen: boolean) {
	addMenuOpen.value = isOpen
	if (isOpen) return
	addMenuReferenceMode.value = false
	addMenuSearch.value = ''
	referenceSearchVersion.value++
	referenceResults.value = []
	referenceLoading.value = false
}

function openReferenceMenu(event?: Event) {
	event?.preventDefault()
	addMenuReferenceMode.value = true
	void searchReferences()
}

function insertReference(noteId: string, event?: Event) {
	event?.preventDefault()
	const editor = editorRef.value?.editor
	if (!editor) return
	const href = noteReferenceHref(noteId)
	const { empty } = editor.state.selection
	const chain = editor.chain().focus()
	if (empty) {
		chain.insertContent({
			type: 'text',
			text: $t('note.referenceLabel'),
			marks: [{ type: 'link', attrs: { href } }],
		})
	} else {
		chain.extendMarkRange('link').setLink({ href })
	}
	chain.run()
	addMenuOpen.value = false
	void nextTick(() => editor.commands.focus())
}

const defaultAddItems = computed<DropdownMenuItem[][]>(() => [
	[
		{
			label: $t('note.attachImage'),
			icon: appConfig.ui.icons.image,
			onSelect: openImageFromMenu,
		},
		{
			label: $t('note.attachFile'),
			icon: appConfig.ui.icons.paperclip,
			onSelect: openFilePicker,
		},
		{
			label: $t('note.reference'),
			icon: appConfig.ui.icons.note,
			onSelect: openReferenceMenu,
		},
		// Location attachment is temporarily disabled.
		// { label: $t('note.attachLocation'), icon: appConfig.ui.icons.mapPin },
	],
])

const referenceItems = computed<DropdownMenuItem[][]>(() => {
	if (!referenceResults.value.length) return []
	return [
		referenceResults.value.map((note) => ({
			label: note.excerpt,
			icon: appConfig.ui.icons.note,
			onSelect: (event: Event) => insertReference(note.id, event),
		})),
	]
})

const addItems = computed<DropdownMenuItem[][]>(() =>
	addMenuReferenceMode.value ? referenceItems.value : defaultAddItems.value,
)

const visibilityItems = computed<DropdownMenuItem[][]>(() => [
	noteVisibilityValues.map((value) => {
		const option = noteVisibilityMeta[value]
		return {
			type: 'checkbox' as const,
			label: $t(option.label),
			icon: appConfig.ui.icons[option.icon],
			checked: visibility.value === value,
			onSelect: () => {
				visibility.value = value
			},
		}
	}),
])

const currentVisibility = computed(() => noteVisibilityMeta[visibility.value])

const currentSpace = computed(() => spaceStore.spaces.find((space) => space.id === spaceId.value))
const spaceLabel = computed(() => currentSpace.value?.name ?? $t('note.inbox'))
const { forSpace } = useEntityIcon()
const spaceIcon = computed(() =>
	currentSpace.value ? forSpace(currentSpace.value) : appConfig.ui.icons.inbox,
)

function openNewSpace() {
	spaceFormModal.open({ space: null })
}

const submitLabel = computed(() => {
	const publishing = visibility.value === noteVisibility.public
	if (!props.note?.id) return publishing ? $t('note.publish') : $t('note.send')
	return publishing && props.note.visibility !== noteVisibility.public
		? $t('note.publish')
		: $t('common.save')
})

async function handleSend() {
	if (isEmpty.value || sending.value || uploading.value > 0 || imageUploading.value) return
	sending.value = true
	try {
		const trimmed = content.value.trim()
		const attachmentIds = attachments.value.map((attachment) => attachment.id)
		const body = {
			content: trimmed,
			spaceId: spaceId.value,
			visibility: visibility.value,
			attachmentIds,
		}
		if (props.note?.id) await noteStore.update(props.note.id, body, attachments.value)
		else await noteStore.create(body, attachments.value)
		content.value = ''
		draftStore.discard(draftScope.value)
		open.value = false
	} catch (error) {
		toast.add({
			title: $t('common.actionFailed', { action: $t('note.send') }),
			description: error instanceof Error ? error.message : undefined,
			color: 'error',
		})
	} finally {
		sending.value = false
	}
}
</script>

<template>
	<DefineEditorBody>
		<UEditor
			ref="editorRef"
			v-slot="{ editor }"
			v-model="content"
			content-type="markdown"
			:placeholder="$t('note.editorPlaceholder')"
			:mention="false"
			:extensions="[TaskList, TaskItem, tagMention]"
			:handlers="editorHandlers"
			class="min-h-48 w-full"
		>
			<UEditorToolbar
				:editor="editor"
				:items="toolbarItems"
				layout="bubble"
				:options="{ placement: 'top', offset: 8 }"
			>
				<template #link="{ item, isActive, isDisabled }">
					<UTooltip :text="$t('note.link')" :disabled="isDisabled(item)">
						<UButton
							:icon="appConfig.ui.icons.link"
							:aria-label="$t('note.link')"
							color="neutral"
							active-color="primary"
							variant="ghost"
							active-variant="soft"
							size="sm"
							:active="isActive(item)"
							:disabled="isDisabled(item)"
							@click="openLinkPopover"
						/>
					</UTooltip>
				</template>
				<template #image="{ item, isActive, isDisabled }">
					<UTooltip :text="$t('note.attachImage')" :disabled="isDisabled(item)">
						<UButton
							:icon="appConfig.ui.icons.image"
							:aria-label="$t('note.attachImage')"
							color="neutral"
							active-color="primary"
							variant="ghost"
							active-variant="soft"
							size="sm"
							:active="isActive(item)"
							:disabled="isDisabled(item)"
							@click="openImagePopover"
						/>
					</UTooltip>
				</template>
			</UEditorToolbar>
			<UEditorSuggestionMenu :editor="editor" :items="suggestionItems" />
			<NoteLinkPopover ref="linkPopoverRef" :editor="editor" />
			<NoteImagePopover
				ref="imagePopoverRef"
				v-model:uploading="imageUploading"
				:editor="editor"
				@uploaded="addAttachment"
			/>
			<NoteTagMenu :editor="editor" />
		</UEditor>
		<input ref="fileInput" type="file" multiple class="hidden" @change="handleFiles" />
		<NoteAttachmentList
			v-if="visibleAttachments.length"
			:attachments="visibleAttachments"
			removable
			class="mt-2"
			@remove="removeAttachment"
		/>
	</DefineEditorBody>
	<DefineEditorFooter>
		<div class="flex w-full items-center gap-1">
			<UDropdownMenu
				v-model:search-term="addMenuSearch"
				:open="addMenuOpen"
				:items="addItems"
				:filter="addMenuFilter"
				:filter-fields="['label']"
				:ignore-filter="true"
				:content="{ align: 'start', side: 'top' }"
				@update:open="onAddMenuOpen"
			>
				<UButton :icon="appConfig.ui.icons.plus" color="neutral" variant="ghost" />
				<template #empty>
					<div class="flex items-center justify-center py-2 text-sm text-muted">
						<UIcon
							v-if="referenceLoading"
							:name="appConfig.ui.icons.loading"
							class="size-4 animate-spin"
						/>
						<span v-else>{{ $t('note.referenceEmpty') }}</span>
					</div>
				</template>
				<template #content-bottom>
					<div
						v-if="addMenuReferenceMode && !referenceResults.length && !addMenuSearch.trim()"
						class="px-2 py-3 text-sm text-muted"
					>
						<UIcon
							v-if="referenceLoading"
							:name="appConfig.ui.icons.loading"
							class="size-4 animate-spin"
						/>
						<span v-else>{{ $t('note.referenceEmpty') }}</span>
					</div>
				</template>
			</UDropdownMenu>
			<NoteSpacePicker
				:space-id="spaceId"
				modal
				align="start"
				@select="spaceId = $event"
				@create="openNewSpace"
			>
				<UButton
					:icon="spaceIcon"
					:label="spaceLabel"
					color="neutral"
					variant="ghost"
					:ui="{ leadingIcon: 'size-4' }"
				/>
			</NoteSpacePicker>
			<UFieldGroup class="ml-auto">
				<UButton
					:label="submitLabel"
					variant="soft"
					:loading="sending || uploading > 0 || imageUploading"
					:disabled="uploading > 0 || imageUploading"
					@click="handleSend"
				/>
				<UDropdownMenu :items="visibilityItems" :content="{ align: 'end', side: 'top' }">
					<UTooltip :text="$t(currentVisibility.label)">
						<UButton
							:icon="appConfig.ui.icons.chevronDown"
							:aria-label="$t('note.visibilityLabel')"
							variant="soft"
						/>
					</UTooltip>
				</UDropdownMenu>
			</UFieldGroup>
		</div>
	</DefineEditorFooter>
	<UModal v-if="isDesktop" v-model:open="open" :ui="{ content: 'sm:max-w-2xl' }">
		<template #body>
			<ReuseEditorBody />
		</template>
		<template #footer>
			<ReuseEditorFooter />
		</template>
	</UModal>
	<UDrawer v-else v-model:open="open" :ui="{ container: 'max-w-2xl mx-auto' }">
		<template #body>
			<ReuseEditorBody />
		</template>
		<template #footer>
			<ReuseEditorFooter />
		</template>
	</UDrawer>
</template>
