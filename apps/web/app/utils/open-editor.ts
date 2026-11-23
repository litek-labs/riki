import { LazyNoteEditorModal } from '#components'
import type { Note } from '#shared/types/note'

// Single overlay instance shared by the "new note" buttons in the page and in the sidebar.
let editorOpen: ((note?: Note) => void) | undefined

export function openEditor(note?: Note) {
	if (!editorOpen) {
		const editorModal = useOverlay().create(LazyNoteEditorModal)
		editorOpen = (target?: Note) => editorModal.open({ note: target ?? null })
	}
	editorOpen(note)
}
