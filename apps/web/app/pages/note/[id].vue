<script setup lang="ts">
import type { Note } from '#shared/types/note'
import { planNoteImages } from '#shared/utils/note-content'
import { cleanText } from '#shared/utils/link-preview'

definePageMeta({ layout: false })

const route = useRoute()
const appConfig = useAppConfig()
const noteId = computed(() => String(route.params.id ?? ''))
const { data: note, error } = await useFetch<Note>(
	() => `/api/notes/${encodeURIComponent(noteId.value)}`,
	{ watch: [noteId] },
)

const noteTitle = computed(() => cleanText(note.value?.content, 80) ?? $t('note.detailTitle'))
const description = computed(() => cleanText(note.value?.content, 160) ?? $t('note.detailTitle'))
const noteImage = computed(() =>
	note.value ? planNoteImages(note.value.content)[0]?.src : undefined,
)

useSeoMeta({
	title: noteTitle,
	description,
	ogType: 'article',
	ogTitle: noteTitle,
	ogDescription: description,
	ogImage: noteImage,
	twitterCard: 'summary',
	twitterTitle: noteTitle,
	twitterDescription: description,
})
</script>

<template>
	<NuxtLayout name="note" :title="$t('note.detailTitle')">
		<div v-if="note" class="mx-auto w-full max-w-2xl p-2">
			<NoteListItem :key="note.id" :note="note" detail readonly />
		</div>
		<UEmpty
			v-else-if="error"
			variant="naked"
			:icon="appConfig.ui.icons.note"
			:title="$t('note.notFoundTitle')"
			:description="$t('note.notFoundDescription')"
			class="flex min-h-0 flex-1 items-center justify-center p-6"
		/>
		<div v-else class="flex min-h-0 flex-1 items-center justify-center">
			<UIcon :name="appConfig.ui.icons.loading" class="size-6 animate-spin text-muted" />
		</div>
	</NuxtLayout>
</template>
