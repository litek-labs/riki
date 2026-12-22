<script setup lang="ts">
import type { NoteReferencePreview, NoteReferences } from '#shared/types/note'
import { tv } from 'tailwind-variants'

const props = defineProps<{
	references?: NoteReferences
}>()

const appConfig = useAppConfig()

interface ReferenceRow {
	direction: 'outgoing' | 'incoming'
	note: NoteReferencePreview
}

const rows = computed<ReferenceRow[]>(() => [
	...(props.references?.outgoing ?? []).map((note) => ({
		direction: 'outgoing' as const,
		note,
	})),
	...(props.references?.incoming ?? []).map((note) => ({
		direction: 'incoming' as const,
		note,
	})),
])

const list = tv({
	slots: {
		root: 'flex flex-col gap-1 py-1',
		row: 'flex min-w-0 items-center gap-2 rounded-lg bg-default p-2 text-sm transition-colors hover:bg-elevated',
		icon: 'size-4 shrink-0 text-muted',
		excerpt: 'min-w-0 flex-1 truncate',
	},
})()
</script>

<template>
	<div v-if="rows.length" :class="list.root()" @click.stop>
		<NuxtLink
			v-for="row in rows"
			:key="`${row.direction}:${row.note.id}`"
			:to="{ name: 'note-id', params: { id: row.note.id } }"
			:class="list.row()"
			:aria-label="`${$t(row.direction === 'outgoing' ? 'note.references' : 'note.referencedBy')}: ${row.note.excerpt || $t('note.outboxUntitled')}`"
		>
			<UTooltip :text="$t(row.direction === 'outgoing' ? 'note.references' : 'note.referencedBy')">
				<UIcon
					:name="
						row.direction === 'outgoing'
							? appConfig.ui.icons.arrowRight
							: appConfig.ui.icons.arrowLeft
					"
					:class="list.icon()"
					aria-hidden="true"
				/>
			</UTooltip>
			<span :class="list.excerpt()">
				{{ row.note.excerpt || $t('note.outboxUntitled') }}
			</span>
		</NuxtLink>
	</div>
</template>
