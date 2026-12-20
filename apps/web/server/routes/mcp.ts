import { defineEventHandler } from 'nuxt/server'
import { listNotes } from '#server/services/notes/note-list'
import { getOwnedNote } from '#server/services/notes/note-read'
import { listSpaces } from '#server/services/spaces/space-list'
import { listTags } from '#server/services/tags/tag-list'
import { listViews } from '#server/services/views/view-list'
import { authenticateMcpRequest } from '#server/utils/mcp/request-auth'
import { createRikiMcpHandler, handleMcpHttpRequest } from '#server/utils/mcp/server'

const handler = createRikiMcpHandler({ getOwnedNote, listNotes, listTags, listSpaces, listViews })

export default defineEventHandler((event) =>
	handleMcpHttpRequest(event.req, authenticateMcpRequest, handler),
)
