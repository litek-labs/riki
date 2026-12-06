<script setup lang="ts">
import type { NoteViewItem } from '#shared/types/note'
import type { NoteColumnMode } from '~/utils/note-columns'
import { attachmentKindFor } from '#shared/types/attachment'
import { normalizeNoteImageSource } from '#shared/utils/note-content'
import { resolveNoteColumnLanes } from '~/utils/note-columns'

const props = withDefaults(
	defineProps<{
		notes: NoteViewItem[]
		selectedId?: string | null
		loaded?: boolean
		showActions?: boolean
		actionsMenu?: boolean
		columns?: NoteColumnMode
	}>(),
	{ columns: 'auto' },
)

const emit = defineEmits<{
	select: [note: NoteViewItem]
	loadMore: []
}>()

const scrollArea = useTemplateRef<{
	$el: HTMLElement
	virtualizer?: {
		scrollToIndex: (index: number, options?: Record<string, unknown>) => void
		measure: () => void
	}
}>('scrollArea')

const settingsStore = useSettingsStore()
const { state: settings } = storeToRefs(settingsStore)

const SSR_LIST_WIDTH = 1024
const CHARS_PER_LINE = 44
const LINE_HEIGHT = 24
const MAX_CONTENT_HEIGHT = 500
const PREVIEW_HEIGHT = 104
const REFERENCE_ROW_HEIGHT = 40

function estimateNoteHeight(note: NoteViewItem, linkPreviews: boolean) {
	const lines = note.content.split('\n').reduce((total, line) => {
		return total + Math.max(1, Math.ceil(line.length / CHARS_PER_LINE))
	}, 0)
	const hasPreview = linkPreviews && Object.keys(note.linkPreviews).length > 0
	const attachmentHeight = note.attachments.reduce((total, attachment) => {
		const kind = attachmentKindFor(attachment.contentType)
		if (kind === 'image') {
			const source = normalizeNoteImageSource(attachment.url)
			if (source && note.content.includes(source)) return total
		}
		return total + (kind === 'audio' ? 64 : 48)
	}, 0)
	const referenceCount =
		(note.references?.outgoing.length ?? 0) + (note.references?.incoming.length ?? 0)
	return (
		96 +
		Math.min(MAX_CONTENT_HEIGHT, lines * LINE_HEIGHT) +
		attachmentHeight +
		(hasPreview ? PREVIEW_HEIGHT : 0) +
		(referenceCount ? referenceCount * REFERENCE_ROW_HEIGHT + 8 : 0)
	)
}

const { width: listWidth } = useElementSize(() => scrollArea.value?.$el)
const lanes = computed(() =>
	resolveNoteColumnLanes(props.columns, Math.max(0, (listWidth.value || SSR_LIST_WIDTH) - 16)),
)

function noteKey(index: number) {
	return props.notes[index]?.id ?? index
}

// ScrollArea captures the object once; keep it unconditional or measured mode is lost.
const virtualize = computed(() => ({
	gap: 8,
	overscan: 4,
	estimateSize: (index: number) => {
		const note = props.notes[index]
		return note ? estimateNoteHeight(note, settings.value.linkPreviewEnabled) : 200
	},
	lanes: lanes.value,
	laneAssignmentMode: 'measured' as const,
	getItemKey: noteKey,
	initialRect: { width: 0, height: 800 },
}))

const noteIds = computed(() => props.notes.map((note) => note.id))

// Lane assignments are cached by index, so reorders and removals need a full reset.
watch(
	noteIds,
	(ids, previous) => {
		if (previous.length === 0) return
		const unchanged =
			ids.length === previous.length && ids.every((id, index) => id === previous[index])
		const appended =
			ids.length > previous.length && previous.every((id, index) => ids[index] === id)
		if (!unchanged && !appended) scrollArea.value?.virtualizer?.measure()
	},
	{ flush: 'post' },
)

const scrollAreaUi = computed(() => {
	if (props.columns === 'single') return { viewport: 'mx-auto max-w-2xl' }
	if (props.columns === 'double') return { viewport: 'mx-auto max-w-4xl' }
})

function scrollToTop() {
	scrollArea.value?.virtualizer?.scrollToIndex(0, { align: 'start' })
}

function scrollToIndex(index: number) {
	scrollArea.value?.virtualizer?.scrollToIndex(index, { align: 'auto' })
}

onMounted(() => {
	useInfiniteScroll(
		() => scrollArea.value?.$el,
		() => emit('loadMore'),
		{ distance: 200 },
	)
})

defineExpose({ scrollToTop, scrollToIndex })
</script>

<template>
	<NoteListSkeleton v-if="!loaded" :columns="columns" />
	<UScrollArea
		v-else-if="notes.length"
		ref="scrollArea"
		v-slot="{ item }"
		:items="notes"
		shadow
		:virtualize="virtualize"
		:ui="scrollAreaUi"
		class="size-full p-2"
	>
		<NoteListItem
			:note="item"
			:show-actions="showActions"
			:actions-menu="actionsMenu"
			:selected="selectedId === item.id"
			@select="emit('select', $event)"
		/>
	</UScrollArea>
	<div v-else class="flex min-h-0 flex-1 items-center justify-center p-6">
		<slot name="empty" />
	</div>
</template>
