import type { GlobalShortcutId } from '~/utils/shortcuts'
import { openCommandPalette } from '~/utils/command-palette'
import { openEditor } from '~/utils/open-editor'
import { globalShortcutActions } from '~/utils/shortcuts'

export function useGlobalShortcuts() {
	const viewStore = useViewStore()
	const shortcutStore = useShortcutStore()
	const session = useAuthSession()
	const overlay = useOverlay()

	function hasOpenOverlay() {
		return overlay.overlays.some((item) => item.isOpen)
	}

	const handlers: Record<GlobalShortcutId, () => void> = {
		toggleSidebar: () => {
			viewStore.sidebarOpen = !viewStore.sidebarOpen
		},
		commandPalette: openCommandPalette,
		preferences: () => {
			if (hasOpenOverlay()) return
			void navigateTo({ name: 'settings-preferences' })
		},
		newNote: () => {
			if (!session.value.data?.user || hasOpenOverlay()) return
			openEditor()
		},
		inbox: () => {
			if (hasOpenOverlay()) return
			void navigateTo({ name: 'inbox' })
		},
		library: () => {
			if (hasOpenOverlay()) return
			void navigateTo({ name: 'index' })
		},
	}

	const config = computed(() =>
		Object.fromEntries(
			globalShortcutActions.map((action) => [
				shortcutStore.bindings[action.id],
				{
					usingInput: action.usingInput,
					handler: (event?: KeyboardEvent) => {
						if (!event?.repeat) handlers[action.id]()
					},
				},
			]),
		),
	)

	defineShortcuts(config)
}
