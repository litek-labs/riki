# apps/web/server - AGENTS.md

Server-only rules for `apps/web/server`. Inherit the monorepo rules in root `AGENTS.md` and the app rules in `apps/web/AGENTS.md`. Some examples in `apps/web/AGENTS.md` predate the current server layout (`validation.ts`, `note-tags.service.ts`, `readBodyZod`, `readQueryZod`); use the current files and helpers below.

## Framework and routes

- Use `nuxt/server` for server primitives (`defineEventHandler`, `readValidatedBody`, `getValidatedQuery`, `createError`, `useRuntimeConfig`, etc.); use `#server/...` and `#shared/...` aliases.
- Nitro routes live under `server/api/**` (`/api/...`) and `server/routes/**` (special routes). `server/routes/mcp.ts` is the MCP endpoint at `/mcp`, not `/api/mcp`. Nitro plugins live under `server/plugins/**`.
- Never create a server API route only to proxy or re-expose a Better Auth endpoint under `/api/auth/*`; call it through `useAuth()` on the client. `server/api/auth/[...all].ts` already forwards the catch-all to Better Auth.
- Keep `shared/` context-free: no `#server`, Nitro, Vue, or server-only runtime imports. Server-only types belong in `server/types/`, helpers in `server/utils/`.
- Do not add comments that restate code; follow root `AGENTS.md`. Comments in server code should preserve non-obvious constraints such as idempotency, race, or SSRF protections.

## Database

- `server/utils/db.ts` currently creates one libSQL client with `drizzle('file:local.db')`; the Cloudflare `env.DB` import and `drizzle(env.DB)` lines are commented out. `wrangler.jsonc` currently declares no D1 binding. Do not silently switch the connection or deployment wiring; activating D1 requires coordinated changes to `server/utils/db.ts`, `wrangler.jsonc`, and the migration/deploy setup.
- Schemas are the source of truth in `server/db/schemas/index.ts`: auth tables in `auth-schema.ts`, content tables in `note-schema.ts`, and relation definitions in `auth-schema.ts` and `note-relations.ts`. `drizzle.config.ts` targets the SQLite schema at `./server/db/schemas/index.ts` and output `./drizzle`; no migration files are checked in yet. `db:generate` and `db:migrate*` live in `apps/web/package.json`.
- Do not modify `apps/web/local.db` manually, and do not add schema or migration changes unless the task calls for them.
- Tables:
  - Auth/Better Auth: `user`, `session`, `account`, `verification`, `apikey`. `user.role` and `user.banned`/`banExpires` are part of the auth schema.
  - Content: `notes` (source of truth for note content), `spaces`, `tags`, `noteTags`, `noteReferences`, `sidebar`, `views`, `attachments`.
  - Derived embedding data: `noteEmbeddingState` and `noteChunks`; both are reconstructible from `notes` and must never be treated as authoritative note content.
- App-generated IDs come from `newId()` in `shared/utils/id.ts`; notes also accept a validated client-minted ID (max 64 chars) for idempotent create. Timestamp columns use SQLite `timestamp_ms` milliseconds. Do not switch a column to seconds or raw strings.
- Last-write-wins is enforced on note PATCH: a client `updatedAt` is clamped to server `Date.now()`, and a stamp not newer than the stored value returns the current winning note unchanged. Do not bypass the clamp or invent a second conflict rule.
- `tags` has a case-insensitive per-user unique index on `lower(name)`; `views` has a per-user unique name index; `sidebar` has a per-user unique `(kind, targetId)` index. Preserve these constraints in new write paths.
- `sidebar.position` is a dense `0..n-1` ordering shared across kinds. Any reorder, pin, unpin, or delete must renumber through the sidebar helpers/services; never leave holes or write positions ad hoc.
- Use one `db.batch([...])` per atomic multi-statement write. Do not use `db.transaction` on libSQL. Batch helpers that loop internally can turn one logical write into many database round trips and violate D1 limits; keep multi-row writes in a single batch.
- Order batch statements defensively: insert/update the parent before dependent rows as required, and delete links/children before the parent instead of relying on foreign-key pragmas or `ON DELETE CASCADE`.
- No SQL in route handlers: route handlers parse input and authorize; services own queries and domain workflows.

## Authentication and authorization

- Better Auth is configured in `server/utils/auth.ts`: SQLite Drizzle adapter against `auth-schema.ts`, email/password, change-email and delete-user enabled, and the `admin()`, `apiKey()`, and `username()` plugins. It reads `NUXT_PUBLIC_SITE_URL` and `BETTER_AUTH_SECRET`; never expose or log either secret.
- `server/utils/session.ts` owns request auth:
  - `requireUser(event)` accepts only a Better Auth session and throws 401.
  - `requireAuth(event, requiredPermissions = {})` checks for an API key first via `apiKeyFromHeaders` (`x-api-key` or `Authorization: Bearer ...`). If a key header is present, it must verify as an API key; there is no fallback to a cookie session. With no key header, it requires a session.
  - `getOptionalUser(event, requiredPermissions = {})` uses the same precedence but returns `null` instead of throwing 401.
  - `apiKeyFromHeaders` is the single key extractor; use it instead of reading auth headers inline.
- Permission vocabulary lives in `shared/types/api-key.ts` (`general`: read/write/delete; `notes`: create/edit/organize) and is also used by the API-key settings UI. Add new scopes there, enforce them in the route/tool, and document them.
- Route permission map:
  - Notes: list `GET /api/notes` is optional auth (API key requires `general:read`); note GET/link-metadata/review/export require `general:read`; create and import `notes:create`; PATCH uses `requiredNoteUpdatePermissions(body)`; delete requires `general:delete`; embedding GET requires `general:read`, DELETE requires `general:delete`, rebuild requires `notes:edit`.
  - Spaces, views, sidebar, tags: reads `general:read`; create/update/pin/reorder `general:write`; deletes `general:delete`.
  - Attachments: create/upload `general:write`; delete `general:delete`.
- `requiredNoteUpdatePermissions` maps `content` and `attachmentIds` to `notes:edit`, and `status`/`spaceId`/`visibility` to `notes:organize`. When adding a writable note field, update this mapping alongside the Zod schema.
- `GET /api/notes` and `GET /api/notes/:id/preview` are the optional-auth reads and use `getOptionalUser`. Apart from the Better Auth catch-all and the public `GET /api/users/:username` profile, all other `/api` handlers require `requireAuth` (or session-only `requireUser`). Do not turn an ownership-scoped route into a public one accidentally.
- Scope every user-owned read and write by `userId` in the SQL condition. Missing and foreign resources both return 404 so existence is not leaked. Validate owned `spaceId` and attachment ownership before writing.
- Visibility and banning are enforced in queries, not only in the UI:
  - Use `readableNoteCondition` from `server/utils/notes/note-access.ts` for note reads. Signed-in users always see their own notes; other users' non-private notes are included only where the read path allows others; anonymous reads are public only. Visible other-user reads exclude archived notes where the helper is called with `excludeArchivedOthers`.
  - Public/readable note queries join `user` and filter `eq(user.banned, false)`. Keep that join/filter when adding a read path.
  - `GET /api/notes` is own-only by default; a `visibility` filter widens it to other users' non-private notes under the readable condition. Anonymous callers see only public notes, subject to the same filter and status rules.
  - Owners can see their own archived notes; other users cannot through note GET/preview/reference paths. Do not assume archived is globally hidden on every route; default list statuses exclude it unless explicitly selected.
- There is no admin server middleware or `requireAdmin`/`hasAdminRole` route guard. Do not restore deleted admin middleware/helpers or add a sidebar group for admin state. `/settings/ai` treats non-admin users as read-only in the UI, but UI visibility is not server authorization; server requests are authorized by `requireAuth` and API-key scopes. If real server-side admin enforcement is requested, implement it explicitly for the target endpoint.

## API and validation

- Each route file declares `defineRouteMeta({ openAPI: ... })` at module scope and default-exports a thin `defineEventHandler`. Route meta is a Nitro macro; do not import `defineRouteMeta`.
- Validate request bodies and queries with `readValidatedBody` / `getValidatedQuery` and Zod schemas from `#shared/types/*` or `server/utils/request-schemas.ts`. Validation failures become explicit 400 responses; never silently coerce invalid input.
- List query schemas in `shared/types/note.ts` and `shared/types/tag.ts` use `z.coerce` for numeric/boolean query strings and `z.preprocess` to turn a repeated query value into an array. Preserve that pattern for new query parameters. Limits are bounded (note lists max 50, tags max 50, note IDs max 64, import max 1000 notes, review max 24).
- Validate route path params before service calls; return 400 for a missing/invalid id where the route already uses that contract, otherwise 404 for missing/foreign resources. Do not let malformed ids reach Drizzle.
- Response/status conventions are per route, not one blanket rule:
  - Resource creates (`notes`, `spaces`, `views`, attachments) return 201; note/space/view creates set `Location`, while attachment create returns the upload URL wrapper. A repeated note create with the same owned client-minted id returns 200 with the existing note.
  - Note PATCH returns the updated row (or the unchanged winning row) with 200; note DELETE returns `{ id }` and is not idempotent (second delete is 404).
  - Import returns 201 with `{ imported, skipped, items }`; embedding rebuild is a POST returning 200 with a queue page; sidebar pin is a POST returning 200 with the ordered list. Do not blindly force 201 + Location onto non-create POSTs.
  - Errors use `createError({ status, statusText })` from `nuxt/server`; do not throw raw strings or expose database/provider internals in public errors.
- Note create/update behavior is contract:
  - `POST /api/notes` accepts an optional client-minted `id`; an owned existing id is idempotent and may attach requested unattached attachments, while an id owned by someone else returns 404. A newly created note sets 201 + `Location`.
  - `PATCH /api/notes/:id` validates the body before auth because the required API-key permissions depend on which fields are present. Enforce the dynamic permission and then the service's last-write-wins check.
  - `attachmentIds` on note update is the complete set, not an append list. `status: 'archived'` is the archive action; `DELETE` permanently deletes.
  - Tags, references, link previews, and embedding state are derived from stored content; never trust client-supplied derived values.
- Keep `GET /api/notes` as the single list/search endpoint; do not add a parallel search route or duplicate filtering in a handler.
- List filters are built in `server/utils/notes/note-filter.ts` using `buildListNoteFilter` and stored views normalized by `server/utils/views/view-filter.ts`. Selected `viewIds` combine with OR; each view's own conditions combine with AND; nested views resolve to depth 3. Top-level default statuses are `normal`, `later`, `pinned` (`normal`, `pinned` when `noTags` is set); view defaults are `normal`, `later`, `pinned`. An explicit `status` filter or status-filtering view controls archived inclusion. Keep the server filter and client filter semantics aligned.
- Keyword matching strips SQL wildcard characters (`%`, `_`) from user queries before `LIKE`; do not interpolate raw user query into SQL. `semantic=true` is honored only with a non-empty `q` and an authenticated user; otherwise the endpoint uses keyword search.
- Do not add private client-only endpoints for transport convenience. Fit the existing documented API contract and shared schemas.

## OpenAPI

- OpenAPI is enabled in `nuxt.config.ts` (`nitro.experimental.openAPI: true`) with global metadata in `nitro.openAPI.meta`; route contracts are declared with `defineRouteMeta({ openAPI: ... })` beside handlers.
- Every public API route needs meaningful `tags`, `description`, parameters, request bodies, and responses. Use the established `$ref: '#/components/schemas/...'` style and the standard `Error` schema for error responses. Do not document fields the handler does not return.
- Shared OpenAPI component schemas are contributed inline through `$global.components.schemas` in route meta (see `server/api/notes/index.get.ts`, `note import/export`, and embedding routes). When changing a shared schema, update all route metadata and the runtime Zod schema/service output together; there is no typed coupling between literal OpenAPI documents and Zod.
- Security metadata follows the actual auth helper: `requireAuth` accepts a cookie session when no API key header is present, even though most route metadata lists only `security: [{ apiKey: [] }]`; embedding routes also list `cookieAuth`. Optional-auth reads use `security: [{ apiKey: [] }, {}]`. Update metadata when auth behavior changes and do not imply cookie auth where it is not accepted.
- `server/api/auth/[...all].ts` intentionally documents Better Auth as an externalDocs-linked catch-all; do not enumerate or re-implement Better Auth routes here.
- `server/routes/mcp.ts` is a special non-REST endpoint and is not described by `/api` OpenAPI route metadata. Keep its contract in the MCP section below.

## Services

- Route handlers stay thin: auth, validation, status/header assignment, then a service under `server/services/**`. Services take `userId` explicitly and receive caller-provided storage config where needed; keep H3/Nitro request handling out of services.
- Domain areas are split by path: `server/services/notes/**`, `spaces/**`, `views/**`, `tags/**`, `sidebar/**`, `attachments/**`, `users/**`, and `notes/embeddings/**`. Reuse utilities in `server/utils/**` across services rather than duplicating query logic in handlers.
- Note create (`note-create.ts`): validate owned space and attachments, derive tag IDs from content, link previews, readable note references, and optional embedding state, then commit the note plus dependent rows in one `db.batch`. On the idempotent-owned-id path, attach requested unattached attachments and return the existing note. Kick the embedding worker only after the batch commits.
- Note update (`note-update.ts`): enforce last-write-wins before writes; clamp client `updatedAt`; recalculate previews only when content changes; recompute tags, references, and content hash from new content when present; plan attachment attach/detach under ownership and `isNull(noteId)` guards; put note, tag links, references, attachment sync, and index state in one batch. Delete removed stored objects only after the batch.
- Note delete (`note-delete.ts`): permanently deletes the owned note, its tag links, attachments rows, and embedding state/chunks in one batch, then best-effort deletes stored objects. Never delete only the note row and leave derived rows or storage keys behind. Archive is a PATCH status change, not DELETE.
- Notes import/export (`note-import.ts`, `note-export.ts`):
  - Import accepts 1–1000 notes, skips any requested ID that already exists anywhere (not only for the caller), derives tags from content plus optional explicit tags, ignores nonexistent/foreign spaces (stores null), clamps future timestamps to server time, imports only readable references, and does not import attachments or link previews. It batches inserts and reference inserts in chunks and kicks the worker once after indexing.
  - Export returns every owned note including archived notes, with link previews and attachment metadata, and explicitly excludes attachment `storageKey` values.
- Note reads/search (`note-read.ts`, `note-list.ts`, `note-search.ts`): use shared visibility/reference helpers; hydrate list relations in batches; keep keyword search as the default. Semantic search calls `hybridSearchNoteIds` only for authenticated `semantic=true && q` and returns keyword fallback if the provider is unavailable/fails. Semantic results have no cursor and report `total` as the returned item count; keyword results provide normal cursors and total counts.
- Link preview service (`note-link-metadata.ts`): metadata is a cache, not source of truth. Re-derive link sources from stored content; reuse unchanged previews, fetch only new or changed links, drop removed links. Fetch only public http(s) URLs, revalidate redirect targets, reject private/blocked hosts, and enforce the local timeout/redirect/size/concurrency limits. Preview failures must not fail note writes.
- Attachments/storage (`services/attachments/**`, `utils/attachments/attachment-repository.ts`, `utils/storage.ts`):
  - The attachment row is created before direct S3 upload with `noteId: null`; the client PUTs to the signed URL, then attaches by sending the id in a note body. A failed upload must DELETE the record; an orphan row is possible if a tab closes, so never assume the table is clean.
  - Attach only owned, unattached rows (`isNull(noteId)`); idempotent note create adds requested attachments without detaching existing ones; note PATCH treats `attachmentIds` as the complete set.
  - Attachment responses and exports must omit `storageKey`; only return the public/object URL and metadata. Object keys live under `users/<safeUserId>/attachments/...`.
  - Current caveat: note PATCH with `attachmentIds` and `deleteNote` call `requireObjectStorageConfig`; `deleteNote` does that after its DB batch, so missing storage configuration can return 500 after the note row is already gone. Do not assume storage is optional in these paths.
- Tags, spaces, views, sidebar:
  - Tag names are created/resolved from content; do not add a client-driven raw tag-name write path. Tag delete removes `noteTags` links before the tag in one batch.
  - Space delete clears `notes.spaceId` for its notes before deleting the space; validate ownership on create/update/delete.
  - Views persist the supplied `filter` JSON; read/evaluation paths normalize it with `normalizeViewFilter` (`listViews` and list filter loading). Do not assume create/update normalizes stored filters; normalize on evaluation and in new read paths. Updates affect only owned rows.
  - Sidebar operations must keep a dense shared order. `deleteView` removes matching sidebar rows and compacts; when changing target deletion for spaces/tags/views or any sidebar mutation, remove dangling references and renumber through `server/utils/sidebar/sidebar-order.ts` instead of writing `position` ad hoc.
- User profile service returns public fields only for existing, non-banned users; never return email/account/auth secrets on public profile endpoints.

## Utils

- Put reusable, server-only DB/domain helpers in `server/utils/**`; shared pure functions and schemas in `shared/**`; never import server code into `shared`.
- Existing key helpers to prefer over new inline code:
  - `server/utils/session.ts` for all request auth and API-key extraction.
  - `server/utils/request-schemas.ts` for server-only request bodies and `shared/types/**` for client-shared schemas/enums.
  - `server/utils/notes/note-access.ts`, `note-filter.ts`, `note-repository.ts`, `note-references.ts`, `note-tags.ts`, and `note-permissions.ts` for note invariants.
  - `server/utils/attachments/attachment-repository.ts` and `server/utils/storage.ts` for attachment ownership and S3 signing/deletion.
  - `server/utils/views/view-filter.ts`, `server/utils/sidebar/sidebar-order.ts`, and `server/utils/notes/embeddings/**` for their respective domains.
- Do not put a per-row query helper inside a loop; batch relations and use existing chunk constants (for example alias/reference chunks of 90) to avoid N+1 queries and unbounded `inArray` values.
- `server/utils/notes/note-link-metadata.ts` performs outbound network fetches; keep SSRF, redirect, timeout, and body-size guards centralized in shared/server helpers rather than weakening them in a caller.
- Keep error messages safe for clients: no provider keys, S3 credentials, raw SQL, stack traces, storage keys, or internal filesystem paths.

## MCP

- The MCP route is `server/routes/mcp.ts` (`/mcp`), implemented with `@modelcontextprotocol/server` via `createRikiMcpHandler` and `handleMcpHttpRequest` in `server/utils/mcp/server.ts`. Only `POST` is accepted; other methods return 405 with `Allow: POST`.
- Request authentication is API-key only (`authenticateMcpRequest` in `utils/mcp/request-auth.ts`, using `apiKeyFromHeaders` from session utils). Missing/invalid/expired keys return 401 with `WWW-Authenticate: Bearer`; cookies are not an MCP auth path. Verify the key with `auth.api.verifyApiKey`; carry `userId`, `apiKeyId`, permissions, and expiry in MCP `AuthInfo`.
- `McpAuthContext` must have a non-empty `userId`, a matching `clientId`/`apiKeyId`, and a non-expired key; `normalizeApiKeyPermissions` accepts only a plain object. Never bypass `readMcpAuthContext`/`requireMcpPermission`.
- Register every tool through `runAuthorizedTool(context, requiredPermissions, action)` so permission checks and MCP `CallToolResult` error translation stay consistent. Do not return raw service errors or leak whether a foreign ID exists.
- Tool permission map and contract:
  - `ping`: MCP server stays authenticated at the HTTP layer; ping itself has no tool permission check and returns `pong`.
  - `note_get`, `note_list`, `note_search`, `tag_list`, `space_list`, `view_list`: require `general:read`.
  - `note_create`: requires `notes:create`; accepts Markdown content (max 100,000 chars in MCP), never accepts an id or status (forces `status: normal`), and returns the mapped note.
  - `note_update`: requires `requiredNoteUpdatePermissions(body)` (content/attachmentIds -> `notes:edit`; status/space/visibility -> `notes:organize`); accepts existing attachment IDs but no upload/delete attachment tool; strips client `updatedAt`.
  - `note_delete`: requires `general:delete`; permanent delete, returns `{ id, deleted: true }`.
- MCP input schemas are bounded Zod schemas (`read-tools.ts`, `write-tools.ts`): IDs max 64, list limits max 50, tag IDs max 50, query max 200, `note_search` forces semantic search and defaults sort to `created-desc`. `note_list` explicitly disables semantic search. Keep MCP limits aligned with HTTP validation without loosening either side.
- MCP output schemas intentionally omit `userId`, `linkPreviews`, `references`, and attachment `storageKey`; list/search return excerpts (`cleanText(..., 200)`), while `note_get`/writes return full note content and attachment metadata. Update `mapNote`/`mapListItem` and the output schemas together.
- `toolError`/`readableMcpError`: preserve `McpToolError` messages, map HTTP 401/403 to `Permission denied.` and 404 to `Note not found.`, log unhandled errors internally, and return the generic `Tool call failed.` to the MCP client. Do not pass upstream error text through to the caller.
- MCP tool dependencies are injected in `server/routes/mcp.ts` (read services plus write services and `runtimeConfig().s3`). Add new tools to the appropriate registration file and route dependency map rather than querying the DB from the route or tool callback.

## Embeddings

- Embedding configuration is server runtime config only (`nuxt.config.ts` → `runtimeConfig.embedding`): disabled by default; providers are `openai` (OpenAI-compatible `/embeddings`, optional base URL/API key) and `workers-ai` (Cloudflare account + API key), with `model`, `dimensions`, `timeoutMs`, `maxBatchSize`, `maxInputTokens`, and query/document prefixes. Invalid/disabled config is treated as unavailable (`embeddingConfigured()` / `getEmbeddingProvider()` return false/null); never throw just because embeddings are off.
- Config validation bounds are intentional (`timeoutMs` 1,000–120,000 ms; `maxBatchSize` 1–256; `maxInputTokens` 1–32,768; `dimensions` 0–8,192; valid http/https base URL when set). Keep API keys server-only and never include them in status, errors, or logs. Changing provider config requires a server restart for startup recovery/backfill to initialize; writes after enabling still kick the worker.
- Notes are the source of truth. `noteEmbeddingState` tracks per-note status/content hash/target model/dimensions/chunker version/attempts/claim token and active generation; `noteChunks` stores float32 little-endian vector blobs keyed by `(noteId, generation, chunkIndex)`. Clearing or rebuilding embeddings must only touch these derived tables, never notes or runtime config.
- Indexing normalization/chunking lives in `embedding-normalize.ts` and `embedding-chunk.ts`: normalize Markdown into text blocks, hash them, carry heading paths, estimate tokens conservatively, target ~400 tokens/max 500 with ~15% overlap, and record `CHUNKER_VERSION`. If you change normalization, chunking, hashing, or vector layout, bump `CHUNKER_VERSION` and use the rebuild/backfill path so stale chunks are replaced; never silently reinterpret existing chunk blobs.
- Write/delete integration:
  - Create/update/import compute a content hash and upsert a pending `noteEmbeddingState` row in the same batch as content writes only when embeddings are configured, then call `kickIndexWorker()` after commit.
  - Note delete removes embedding state/chunks in its batch. `deleteUserIndex` removes all user chunks/state idempotently and returns `{ id }`; `rebuildUserIndex` queues pages of non-archived notes by ID cursor (default 50, max 50), repairs missing/out-of-date targets by default, and with `force: true` re-embeds all; returns `{ queued, nextCursor, done, target }` or 409 when unconfigured.
  - User write handlers must not call the embedding provider inline; provider work is deferred to the worker except the explicit semantic query embedding path.
- Worker (`embedding-worker.ts`, `embedding-recovery.ts`, `embedding-worker-queue.ts`, `embedding-index-task.ts`) is an in-process singleton, not a durable distributed queue. At Nitro startup, if configured, the plugin starts recovery: kick the worker and enqueue missing indexes, retrying backfill with capped backoff; cleanup runs on Nitro `close`; timers are unref'd. Claims take up to 4 tasks, use a 10-minute lease and random claim token, renew before each provider batch, cap attempts at 5, retry provider errors with exponential backoff/jitter (base 30s, max 30m), and only allow the claim-token owner to finalize/release. Stale workers must never overwrite newer claims.
- Index-task processing rechecks note ownership/content hash under the claim token; if content changed, it resets to pending instead of indexing stale text; if the existing active hash/model/dimensions/chunker target already matches, it marks indexed without provider calls. Successful embedding inserts new chunks, switches `activeGeneration`, and then deletes stale chunks in the same batch after the state switch; failure paths release only with the matching claim token.
- Retrieval (`embedding-retrieval.ts`): semantic search is opt-in via `GET /api/notes?semantic=true&q=...` for authenticated users. It embeds the query, fetches bounded keyword candidates (50) and user vector rows matching the request filter, indexed status, current model/dimensions/chunker version, and active generation, computes cosine similarity in process (best chunk per note, top 50 notes), and fuses keyword/semantic ranks with RRF (k=60). Provider failure returns `null` so `note-search.ts` falls back to keyword search; filter conditions must be applied to both keyword and vector branches and rechecked when hydrating results. Do not expose raw vectors/chunks or make semantic search the default.
- Embedding status (`getEmbeddingStatus`) returns availability, provider id/model/dimensions, chunker version, status counts, active chunk count, failure counts by safe error code, and last indexed timestamp; never return note text, vectors, API keys, or raw provider errors. `GET /api/notes/embeddings` (`general:read`), `DELETE /api/notes/embeddings` (`general:delete`), and `POST /api/notes/embeddings/rebuild` (`notes:edit`) are the API surface; all require auth and none expose secrets.
- Adding a provider requires implementing `EmbeddingProvider` (`id`, `model`, `dimensions`, token/batch limits, `embedDocuments`, `embedQuery`), validating vector length/finite values, classifying errors with `EmbeddingProviderError` retryability, and updating config validation/factory. Do not add a per-user embedding toggle or DB config table without an explicit requirement.

## Performance

- Treat Cloudflare D1 limits as hard design constraints for new server paths: on the free plan, 50 queries per Worker invocation and 100 bound parameters per query (1,000 queries on paid); the free tier also caps rows read/written and since 2026-09-01 exceeding daily limits fails queries outright. The current local libSQL database does not enforce these limits, so code passing locally can still be D1-invalid. Audit the import path's 500-statement/50-reference batches and ID chunk sizes before deploying against D1.
- Never loop a per-row query helper inside a request. Use relational batch helpers (`notesWithRelations`, `attachmentsForNotes`, `tagIdsForNotes`, `referencesForNotes`, tag/reference bulk helpers) and one `db.batch` for atomic multi-row writes. Keep query counts constant with respect to page size where possible.
- Chunk large `inArray` lists (existing `QUERY_CHUNK`/reference chunk is 90; import existing-ID checks are 90). Avoid unbounded ID lists or unbounded per-tag EXISTS clauses; request limits must cap user input.
- List/page requests are bounded to max 50 rows; review max 24; import max 1000. Use cursor pagination and only return the requested page. Never fetch all notes to filter/sort/count in JS.
- Semantic search is the one intentional scan of user chunks, still bounded to explicit `semantic=true` requests, candidate limits (50 keyword notes, 50 semantic notes), and max returned page size. Do not add a timer or default mode that scans chunks on ordinary note reads. No server polling loops; background embedding retries use the single delayed timer and startup recovery described above.
- Use `Promise.all` only for a small fixed set of independent queries in one request; do not turn it into one query per row. Prefer explicit projections that omit `storageKey` and secrets; never select sensitive columns just to discard them in the response.
- Avoid blocking note writes/requests on external provider calls. Link preview fetches are bounded/concurrent-limited and best-effort for notes; embedding work is pushed to the worker with `kickIndexWorker()` after commit. Worker batches are capped (claim 4; provider `maxBatchSize`) and must remain resumable.
