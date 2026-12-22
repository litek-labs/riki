<script setup lang="ts">
import type { NoteReferencePreview } from '#shared/types/note'
import { tv } from 'tailwind-variants'

const props = defineProps<{
	noteId: string
}>()

const appConfig = useAppConfig()
const session = useAuthSession()
const userId = computed(() => session.value.data?.user?.id ?? 'anonymous')
const { data, status } = useFetch<NoteReferencePreview>(
	() => `/api/notes/${encodeURIComponent(props.noteId)}/preview`,
	{
		server: false,
		lazy: true,
		key: () => `note-reference-preview:${userId.value}:${props.noteId}`,
	},
)

const preview = tv({
	slots: {
		root: 'w-80 p-1',
		loading: 'flex items-center gap-2 p-2 text-sm text-muted',
		unavailable: 'p-2 text-sm text-muted',
		row: 'flex flex-col gap-1 rounded-md p-2 transition-colors hover:bg-elevated',
		excerpt: 'line-clamp-3 text-sm text-default',
		meta: 'flex items-center gap-1 text-xs text-muted',
	},
})()
</script>

<template>
	<div :class="preview.root()">
		<div v-if="status === 'pending' || status === 'idle'" :class="preview.loading()">
			<UIcon :name="appConfig.ui.icons.loading" class="size-4 animate-spin" />
			<span>{{ $t('note.referenceLoading') }}</span>
		</div>
		<div v-else-if="!data" :class="preview.unavailable()">
			{{ $t('note.referenceUnavailable') }}
		</div>
		<NuxtLink
			v-else
			:to="{ name: 'note-id', params: { id: data.id } }"
			:class="preview.row()"
			@click.stop
		>
			<div :class="preview.excerpt()">
				{{ data.excerpt || $t('note.outboxUntitled') }}
			</div>
			<div :class="preview.meta()">
				<UIcon
					v-if="data.visibility !== 'public'"
					:name="data.visibility === 'private' ? appConfig.ui.icons.lock : appConfig.ui.icons.user"
					class="size-3.5 shrink-0"
				/>
				<span>
					{{
						data.visibility === 'private'
							? $t('note.visibilityPrivate')
							: data.visibility === 'protected'
								? $t('note.visibilityProtected')
								: $t('note.visibilityPublic')
					}}
				</span>
			</div>
		</NuxtLink>
	</div>
</template>
