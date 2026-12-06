import type { Note } from '#shared/types/note'
import { LazyNoteEditorModal } from '#components'

// Single overlay instance shared by the "new note" buttons in the page and in the sidebar.
let editorOpen: ((note?: Note | null, initialContent?: string) => void) | undefined

export function openEditor(note?: Note | null, initialContent?: string) {
	if (!editorOpen) {
		const editorModal = useOverlay().create(LazyNoteEditorModal)
		editorOpen = (target?: Note | null, content?: string) =>
			editorModal.open({ note: target ?? null, initialContent: content })
	}
	editorOpen(note, initialContent)
}
