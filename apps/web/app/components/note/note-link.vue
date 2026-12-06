<script setup lang="ts">
import type { LinkPreview } from '#shared/types/link-preview'
import type { SuppressedLinkMode } from '~/utils/note-render-context'
import {
	createFallbackLinkPreview,
	isLinkPreviewUrlBlocked,
	parseHttpUrl,
} from '#shared/utils/link-preview'
import { noteReferenceIdFromHref } from '#shared/utils/note-reference'
import { noteLinkPreviewsKey } from '~/utils/note-render-context'

const props = defineProps<{
	href?: string
	preview?: boolean | string
	suppressedLinks?: ReadonlyMap<string, SuppressedLinkMode>
}>()

const settingsStore = useSettingsStore()
const { state: settings } = storeToRefs(settingsStore)
const linkPreviews = inject(noteLinkPreviewsKey, null)

const open = ref(false)
const referenceId = computed(() => noteReferenceIdFromHref(props.href))
const linkKey = computed(() => (props.href ? (parseHttpUrl(props.href)?.href ?? props.href) : ''))
const suppressedMode = computed(() => props.suppressedLinks?.get(linkKey.value))
const canPreview = computed(() => Boolean(props.href && !isLinkPreviewUrlBlocked(props.href)))
const showPreview = computed(
	() =>
		!referenceId.value &&
		!suppressedMode.value &&
		settings.value.linkPreviewHover &&
		settings.value.linkPreviewEnabled &&
		canPreview.value,
)
const linkPreview = computed<LinkPreview | null>(() => {
	if (!canPreview.value || !props.href) return null
	return linkPreviews?.value[linkKey.value] ?? createFallbackLinkPreview(props.href)
})
</script>

<template>
	<NoteReference v-if="referenceId" :note-id="referenceId" :href="href">
		<slot />
	</NoteReference>
	<span v-else-if="suppressedMode === 'text'"><slot /></span>
	<ClientOnly v-else-if="showPreview && linkPreview">
		<UPopover
			v-model:open="open"
			mode="hover"
			:content="{ side: 'top', align: 'start', sideOffset: 6 }"
		>
			<ProseA :href="href" target="_blank" rel="noopener noreferrer" @click.stop>
				<slot />
			</ProseA>
			<template #content>
				<NoteLinkPreview :preview="linkPreview" flush class="w-95" />
			</template>
		</UPopover>
		<template #fallback>
			<ProseA :href="href" target="_blank" rel="noopener noreferrer" @click.stop>
				<slot />
			</ProseA>
		</template>
	</ClientOnly>
	<ProseA
		v-else-if="suppressedMode !== 'hide'"
		:href="href"
		target="_blank"
		rel="noopener noreferrer"
		@click.stop
	>
		<slot />
	</ProseA>
</template>
