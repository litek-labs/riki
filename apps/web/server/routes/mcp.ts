import { defineEventHandler, useRuntimeConfig } from 'nuxt/server'
import { createNote } from '#server/services/notes/note-create'
import { deleteNote } from '#server/services/notes/note-delete'
import { listNotes } from '#server/services/notes/note-list'
import { getOwnedNote } from '#server/services/notes/note-read'
import { updateNote } from '#server/services/notes/note-update'
import { listSpaces } from '#server/services/spaces/space-list'
import { listTags } from '#server/services/tags/tag-list'
import { listViews } from '#server/services/views/view-list'
import { authenticateMcpRequest } from '#server/utils/mcp/request-auth'
import { createRikiMcpHandler, handleMcpHttpRequest } from '#server/utils/mcp/server'

export default defineEventHandler((event) => {
	const handler = createRikiMcpHandler({
		getOwnedNote,
		listNotes,
		listTags,
		listSpaces,
		listViews,
		write: {
			storage: useRuntimeConfig().s3,
			createNote,
			updateNote,
			deleteNote,
		},
	})
	return handleMcpHttpRequest(event.req, authenticateMcpRequest, handler)
})
