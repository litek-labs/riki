<script setup lang="ts">
import type { NoteAttachment } from '#shared/types/attachment'
import { attachmentKindFor } from '#shared/types/attachment'
import { tv } from 'tailwind-variants'

const props = withDefaults(
	defineProps<{
		attachments: NoteAttachment[]
		removable?: boolean
	}>(),
	{ removable: false },
)

const emit = defineEmits<{
	remove: [attachment: NoteAttachment]
}>()

const appConfig = useAppConfig()

const ui = tv({
	slots: {
		root: 'flex flex-col gap-1',
		item: 'flex min-w-0 items-center gap-2 rounded-lg bg-muted/60 p-2',
		audioMeta: 'flex min-w-0 items-center gap-1 text-xs text-muted',
		size: 'shrink-0 text-xs text-muted',
		image: 'size-10 shrink-0 overflow-hidden rounded-md bg-muted',
		imageBody: 'min-w-0 flex-1',
		link: 'truncate text-sm hover:underline',
		fileLink: 'min-w-0 flex-1 truncate text-sm hover:underline',
		fileIcon: 'size-5 shrink-0 text-muted',
	},
})()

function formatSize(size: number) {
	if (!size) return ''
	if (size < 1024) return `${size} B`
	const units = ['KB', 'MB', 'GB']
	const unit = Math.min(Math.floor(Math.log(size) / Math.log(1024)), units.length - 1)
	const value = size / 1024 ** unit
	return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`
}

function iconFor(attachment: NoteAttachment) {
	switch (attachmentKindFor(attachment.type)) {
		case 'audio':
			return appConfig.ui.icons.waveform
		case 'image':
			return appConfig.ui.icons.image
		case 'video':
			return appConfig.ui.icons.video
		default:
			return appConfig.ui.icons.file
	}
}
</script>

<template>
	<div :class="ui.root()">
		<div v-for="attachment in attachments" :key="attachment.id" :class="ui.item()" @click.stop>
			<template v-if="attachmentKindFor(attachment.type) === 'audio'">
				<div class="flex min-w-0 flex-1 flex-col gap-1">
					<div :class="ui.audioMeta()">
						<UIcon :name="iconFor(attachment)" class="size-4 shrink-0" />
						<span class="truncate">{{ attachment.filename }}</span>
						<span v-if="formatSize(attachment.size)" :class="ui.size()">
							{{ formatSize(attachment.size) }}
						</span>
					</div>
					<audio :src="attachment.url" controls preload="metadata" class="h-9 w-full" />
				</div>
			</template>
			<template v-else-if="attachmentKindFor(attachment.type) === 'image'">
				<a
					:href="attachment.url"
					target="_blank"
					rel="noopener noreferrer"
					:class="ui.image()"
				>
					<img
						:src="attachment.url"
						:alt="attachment.filename"
						class="size-full object-cover"
						loading="lazy"
						decoding="async"
						referrerpolicy="no-referrer"
					/>
				</a>
				<div :class="ui.imageBody()">
					<a
						:href="attachment.url"
						target="_blank"
						rel="noopener noreferrer"
						:class="ui.link()"
					>
						{{ attachment.filename }}
					</a>
					<span v-if="formatSize(attachment.size)" :class="ui.size()">
						{{ formatSize(attachment.size) }}
					</span>
				</div>
			</template>
			<template v-else>
				<UIcon :name="iconFor(attachment)" :class="ui.fileIcon()" />
				<a
					:href="attachment.url"
					:download="attachment.filename"
					target="_blank"
					rel="noopener noreferrer"
					:class="ui.fileLink()"
				>
					{{ attachment.filename }}
				</a>
				<span v-if="formatSize(attachment.size)" :class="ui.size()">
					{{ formatSize(attachment.size) }}
				</span>
			</template>
			<UTooltip v-if="removable" :text="$t('note.removeAttachment')">
				<UButton
					:icon="appConfig.ui.icons.close"
					:aria-label="$t('note.removeAttachment')"
					color="neutral"
					variant="ghost"
					size="xs"
					@click="emit('remove', attachment)"
				/>
			</UTooltip>
		</div>
	</div>
</template>
