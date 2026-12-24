# apps/web - AGENTS.md

## Documentation

When a task touches a library below, consult its official documentation at the point of change instead of relying on memory.

## Tech stack

- [Nuxt 4](https://nuxt.com)
- [Nuxt UI 4](https://ui.nuxt.com/docs/components)
- [better-auth](https://better-auth.com)
- [Drizzle (Cloudflare D1)](https://orm.drizzle.team/docs)
- [Tiptap](https://tiptap.dev/docs)
- [Comark](https://comark.dev/)
- [@nuxtjs/i18n (vue-i18n)](https://i18n.nuxtjs.org/docs/guide)
- [Tauri shell](https://tauri.app/)

## UI

- Icons only via `appConfig.ui.icons` (`app/theme/icons.ts`). Never hardcode icon strings in components.
- Never use the native `title` attribute in place of a tooltip. Remove `title` from links; use `UTooltip`.
- Variant classes are computed with `tv` from `tailwind-variants`; never assemble variant class strings in a computed ref.
- One component gets one `tv` const. Put additional variant groups in that `tv`'s slots and put reusable bare classes in the same slots; do not scatter several `tv` consts through one component.
- Use Tailwind `aspect-*` utilities for aspect ratios; never set `aspectRatio` inline.
- Modals only via `useOverlay` (`overlay.create(LazyXxxModal)` + `.open(props)`); dialog components expose a `close` emit. Never mount modal tags statically.
- A dropdown item that opens a popover must call `event.preventDefault()` in `onSelect`; otherwise the menu closes, restores focus, and immediately dismisses the popover.
- Should follow optimistic UI principles.
- `/settings/ai` stays available to non-admin users: show embedding status read-only and hide the index mutation controls (clear and rebuild) for them.

## Navigation

- `experimental.typedPages` is enabled. All internal navigation uses named-route objects, including `<NuxtLink>`, `ULink`/`UButton`/menu `to` props, `navigateTo`, `router.push`, and `router.replace`.
- Pass route params explicitly (`{ name: 'note-id', params: { id } }`), and include the intended route name even for query-only updates (`{ name: 'index', query }`).
- Never hardcode internal page paths in components or keep a route table in `app.config.ts`. Derive URLs with `router.resolve({ name: ... })`, and compare route state by name instead of path.

## Client state and sync

- `$fetch` deliberately does **not** forward cookies during SSR (SSRF / auth-misuse protection). Any store action hitting an auth-gated endpoint with plain `$fetch` must therefore stay client-only: wrapping it in `callOnce` or `onServerPrefetch` turns a 401 into a broken page for signed-out visitors. SSR such an action only behind `useRequestFetch()`, and only after weighing the extra D1 reads on every render.
- A preload (`load`, `pull`, background sync) swallows its failure and leaves `loaded` false so it retries; it must never reject into a render or a page setup. A user-initiated action throws so the caller can toast.
- Shared domain state lives in a Pinia store; a component that renders it must go through the store instance (`store.foo` / `storeToRefs`), never by destructuring state. Destructuring a store yields an unwrapped snapshot and loses reactivity.
- A store whose state comes from browser storage must wrap it in `skipHydrate`, or Pinia hydrates the SSR default over the stored copy on every page load.
- Writes are optimistic: apply the intended state immediately, enqueue the intent, then reconcile with the server. Roll back and rethrow on failure so the caller owns the toast.
- Offline intents queue durably and retry with exponential backoff plus jitter. Surface a "not synced" indicator only when a write has genuinely not landed (queued while offline, or failed) - never on mere queue presence, which flashes on every successful online write.
- Conflicts resolve last-write-wins on `updatedAt`, enforced on both ends: the server ignores a write older than the stored row and answers with the winning row, and the client adopts that answer. Deletion is `status: 'archived'`; there is no tombstone column.
- The timeline lists `status` `normal` **and** `pinned`; a `status` filter narrows to the selected statuses, including `archived`. A `status: 'pinned'` note is hidden from nothing. Order is pinned first, then the active sort (createdAt/id descending by default), on both ends - the note cursor carries both the sort and the position - and the client filter drops `archived` rows unless the status filter asks for them, just as the query does.
- Filtering runs twice on purpose: a client computed applies the whole active filter (spaces, views, `noSpace`, tags, visibility, status) to loaded rows for instant offline feedback, and the server does the real query. List rows carry `tagIds`, so the client narrowing matches the server's. Selected views OR together, each view's own conditions stay AND, and nested views resolve to depth 3 on both ends. Every filter property supports `is` / `is not`; negative space and tag filters also match notes with no space or no such tag. Other people's rows never reach the persisted cache - they arrive only through the `visibility` filter and live in a memory-only list - so a fetched feed cannot resurface once the filter or identity changes.
- A note list is a function of the viewer, the active filter, and the active sort, so a cursor is valid for one `(identity, filter, sort)` triple only. Reset the cursor whenever any of them changes. On an identity change, also clear the memory-only foreign list and purge foreign rows from the persisted one; a blank `userId` is an offline create and survives.
- Library and Inbox are code constants, not `views` rows: always at the head of the pinned section, never renamed, reordered, unpinned or deleted. `sidebarKind` covers only what a `sidebar` row can point at, and the API rejects anything else.
- The sidebar target is route state: `index` carries mutually exclusive `space`/`tag`/`view` query params and `inbox` is its own route; any other query param is a filter param and must survive a target change.
- `sidebar` rows are the pinned section, and `position` is a dense `0..n-1` sequence shared by views, spaces and tags. Reorder and unpin both renumber through `server/utils/sidebar.ts`; a bare delete leaves a hole and corrupts the ordering.
- The server must clamp a client `updatedAt` to server time. A user can set their device clock years ahead, which would otherwise pin a note in the future and make every later last-write-wins comparison lose.
- No polling. A retry only earns its keep once something has actually failed, so the queue is driven by user writes and by the browser's `online` event. A write that fails while online keeps its badge until the next write, the next reconnect, or a click on the badge.
- `navigator.onLine` is not a reachability probe: it stays `true` through DNS failure, an unreachable server, and captive portals. Never gate a not-synced indicator on it alone - badge a write that has actually failed to send.
- Anything keyed by user id must stay writable while the session cannot be fetched. Offline, `/api/auth/get-session` fails, so cache the last resolved id; gating a local write on a live session drops it silently.
- Deletion is `status: 'archived'`; there is no tombstone column.
- Drafts are per user and per note, written on a debounce, restored on reopen, and discarded on save. A discard must also cancel any debounced write still in flight, or unmounting resurrects the saved note as a stale draft.
- Polling pulls ask for deltas (`?since=`) and only advance the sync point past a response they know is complete.

## SSR and hydration

- Treat server HTML and the first client render as one contract. Every value that affects markup must match: session, notes, filters, sort, columns, settings, `useId` branch, note count and component order. Defer browser storage, not markup.
- Resolve auth once in `app/plugins/auth-session.ts` with `useRequestFetch()<AuthSession | null>('/api/auth/get-session')`; read it through `useAuthSession()`. Never call `useSession()` in a component. While the client atom is pending, `useAuthSession()` must keep the SSR session visible; otherwise the signed-out branch renders a different node count and `useId` sequence.
- Do not gate the identity watcher on `session.isPending`. Watch the resolved user id; a refresh with the same id must not reset the list. Skip when `hydratedKey` equals that id, or an SSR page re-fetches page 1 and races hydration. On a real identity change, clear `foreignNotes`, purge foreign rows, reset the cursor, and force a reload.
- Pinia serializes only refs returned from the store. `nextCursor`, `paginationDone`, `notesCache`, `outbox`, and `foreignNotes` are local; a page's `hydrate()` must set the cursor/done flags. Return a `hydratedKey` when the client must distinguish "SSR data already applied" from "must fetch".
- A page that SSRs notes uses `await useAsyncData(..., async () => { ... })`, `useRequestFetch`, and skips on `import.meta.client`; Nuxt 4's `watch` option is `WatchSource[]`, never `{ watch: false }`. Skip local-only view targets and let their filter watcher fetch after the persisted view is available.
- A note cursor is valid for one `(identity, filter, sort)` triple. Reset it on any change. Identity/filter watchers call `loadMore(true)`; increment a request version and ignore stale responses. The scroll path keeps the `pending` guard. An older request must never merge after a newer one.
- Browser storage is mounted state: use `useLocalStorage(..., { initOnMounted: true })` and `skipHydrate`; hydrate persisted settings after `app:mounted`; the first render uses defaults. Share render-time clocks via `useState`, never `Date.now()` in a render.
- The virtualizer needs deterministic SSR geometry: a fixed SSR width, `initialRect`, `overscan`, a content-derived `estimateSize`, `getItemKey` by note id, and an unconditional `virtualize` object; Nuxt UI ScrollArea captures that object once. Keep the estimator beside its only consumer; a one-function `utils/` module is not an abstraction.
- Lane assignments are cached by index. After any change to the ordered note ids except a tail append, call `virtualizer.measure()`, or stale lanes leave permanent gaps after pin, archive, later, and filter moves. A stable `getItemKey` alone is not enough, and append-only pagination must skip the reset.
- Comark's `post` plugin sets the link plan after the parent render, so a carded note's card is absent from the first SSR paint and its inline link is suppressed. Both first renders stay card-free; the parent re-renders after the child setup. For a non-suppressed hover preview, use `ClientOnly` with a plain `ProseA` fallback; never let a client-only popover be the only SSR representation of a link.
- Never rely on a browser-only component for text SSR needs. Wrap it in `ClientOnly` with an equivalent fallback; the default slot replaces it after mount.
- Hydration errors are usually a branch or `useId` order mismatch, not bad data. Check signed-in and signed-out SSR HTML; the same session branch and note count must produce the same component order. `console.log` reports the first divergent node.
- Verify with `pnpm --filter @riki/web typecheck`. Smoke-test signed-in `/` and `/inbox` and signed-out `/` over HTTP. Browser hydration warnings require a browser; never claim them fixed from SSR HTML alone.

## Loading states

- `NoteList` is the only list renderer; `NoteListSkeleton` is its loading state. Do not wrap `NoteList` in a second `<Suspense>` or give it a `ready` promise; let `loaded` drive the skeleton.
- `loaded` means a server/fetch page has succeeded, not that cached rows exist. Render the skeleton while `loaded` is false even when local cache already has rows; do not gate it on `notes.length`.
- NuxtPage already owns the page Suspense and awaits the page's `useAsyncData`. A second boundary around `NoteList` whose promise exists only on the client makes SSR render the internal skeleton while the client suspends into the fallback; hydration then leaves the fallback DOM around the list. Keep the single page-level boundary, and make server/client initial fetches symmetric instead of adding a client-only Suspense.

## Cloudflare

- D1 hard limits: **50 queries per Worker invocation** and **100 bound parameters per query** on the free plan (1,000 queries on paid). Free tier also caps 5M rows read and 100k rows written per day, and since 2026-09-01 exceeding the daily limits makes queries fail outright.
- Never loop a per-row query helper inside a request handler; one request handles one resource. D1 allows 100 bound parameters per query and 50 queries per Worker invocation on the free plan.
- One `db.batch([...])` per atomic multi-statement write. Helpers that loop internally break this.
- Free tier also caps 5M rows read and 100k rows written per day, and since 2026-09-01 exceeding the daily limits makes queries fail outright. Read costs count, so do not poll a full page on a timer.
- Never create tables or indexes at runtime. Embedding persistence is limited to Drizzle schema-defined `noteChunks` and `noteEmbeddingState`; local semantic retrieval scans `noteChunks` in process, while scalable D1 semantic search uses the explicit Cloudflare Vectorize external index. Detailed constraints live in `server/AGENTS.md` (`Embeddings` and `Cloudflare Vectorize derived index`).

## Reuse

- Before writing a helper, check whether the shape already exists. Identical logic in two places is a defect, not a coincidence.
- `useToast`, `useOverlay` and `$fetch` are the primitives. Do not wrap a framework primitive in a single-purpose helper - a `notifyFailure` that can only report failures is a narrowing, not a reusable abstraction, and it cannot be called from a store because it needs `useI18n`. Call the primitive directly.
- Prefer a VueUse composable over a hand-rolled browser API (`useOnline`, `useClipboard`, `useLocalStorage`, interval/media helpers). Do not copy-paste its implementation or maintain a narrower duplicate.
- Extract to `shared/utils/` only when both client and server need it; `app/utils/` is client-only, `server/utils/` is server-only.
- A helper with one caller and one function stays in that component. Extract only when a second caller or a real domain boundary appears; `app/utils/` is not a dumping ground.

## Performance

- Merging a fetched page into a reactive list is O(n) in the size of both, not O(n·m): build a `Map` by id once instead of scanning per row.
- Replace a reactive collection in one assignment after mutating a copy, rather than pushing row by row.
- Do not re-fetch a full page on a timer; every read costs against D1's daily budget.

## i18n

- Every user-facing string goes in `i18n/locales/*.json`.
- Scope search placeholders to the domain they filter; do not add a generic `common` search placeholder.
- Define state and action labels separately.
- Use one term per concept.
- Remove scope-local keys whose meaning is already covered elsewhere. If a scope has a `new` label, do not also add a `create` label for the same action; collapse fully duplicated labels into one shared key and keep redundancy to a minimum.

## Server and shared

- `shared/` must stay context-free: no Vue, Nitro, `#server` or server-only runtime imports. Drizzle-derived types are allowed; keep schema values and DB code in `server/`. Enums are const objects plus `keyof typeof`; drizzle enum columns consume pre-exported Values tuples.
- Server-only architecture and constraints live in `server/AGENTS.md`; keep this file high-level.
- Nitro Tasks are enabled (`nitro.experimental.tasks`): background embedding indexing, recovery, and rebuild work lives under `server/tasks/**` and is triggered with auto-imported `runTask`. Consult `https://nitro.build/guide/tasks` before changing task wiring, and follow the process-local task/job constraints in `server/AGENTS.md`.
- Never re-expose a Better Auth endpoint that the client can already call as a server API route. Call it through `useAuth()`; a server route is only for server-only inputs.
- Request auth uses `requireAuth` / `requireUser` from `server/utils/session.ts`: API-key-capable routes use `requireAuth`, session-only routes use `requireUser`. Scope every user-owned query by `userId`; missing and not-owned both return 404 so existence never leaks.
- `GET /api/notes` and `GET /api/notes/:id/preview` use `getOptionalUser` for signed-out access; `GET /api/users/:username` is public. Do not make other API routes anonymous accidentally.
- There is no global admin middleware or admin sidebar group; server authorization stays explicit per route and API-key permission. UI admin controls do not authorize requests.
- Validate bodies and queries with `readValidatedBody` / `getValidatedQuery` and Zod schemas from `#shared/types/*` or `server/utils/request-schemas.ts`; never silently coerce invalid input. Resolve tag names with `resolveTagIdsForNames` in `server/utils/notes/note-tags.ts`. No silent failures or inline glue duplication.
- Nuxt types `$fetch` / `useFetch` responses from server routes; do not add a shared type that only restates an endpoint response, and do not pass a redundant response generic to a literal route (it opts out of inference). A shared type earns its keep only as client state, persistence, or a transformation, or where a dynamic path or generic wrapper defeats inference.
- Request bodies, queries and headers are inferred only when `experimental.routeTypedFetch` is enabled and the handler declares its contract; this app does not enable it, so server-side validation stays authoritative and the client must not hand-maintain a second request type.
- Do not add a client compatibility layer for something the server already normalizes. Consume the server's canonical result; a client fallback is only for offline or local-first state the server cannot see.
- No `db.transaction` on libsql - one `db.batch([...])` per atomic multi-statement write. Order statements defensively (e.g. delete links before notes) instead of relying on FK pragmas.
- Preserve per-route response contracts from `server/AGENTS.md`: creates for notes/spaces/views/attachments return 201 (notes/spaces/views set `Location`), PATCH returns the winning row, and DELETE returns `{ id }`. A deleted note is archived via `PATCH { status: 'archived' }`; `DELETE` stays a hard delete.
- Every endpoint must fit that contract. An endpoint that exists only to serve one client's internal transport is not an API - build that client on the documented routes instead. `POST /api/notes` accepts an optional client-minted `id`, which is what makes a create retryable, and `PATCH /api/notes/:id` takes an optional `updatedAt` for last-write-wins.

## Attachments

- The attachment row is created before the direct PUT, with `noteId` null until attached. A failed PUT must DELETE the row; a closed tab can still leave an orphan, so never assume the table is clean.
- Attach only owned, unattached rows and keep the `isNull(noteId)` guard. An idempotent note create attaches the requested rows without removing existing ones; note PATCH treats `attachmentIds` as the complete set.
- Keep note update, tag links and attachment attach/remove in one `db.batch`. Delete stored objects only after the batch; rows are authoritative and storage cleanup is best-effort.
- Deleting a note deletes its attachment rows and then its storage keys. The attachment MIME column is `contentType`; derive the UI kind with `attachmentKindFor`, and use `attachmentMaxSize` for the 25 MiB limit.

## Link previews

- Link URLs stay in the note content; preview metadata is a cache, never a second source of truth. Re-derive links from stored content on every write and never trust a client-supplied preview URL.
- On update, compare the previous and next link sources. Reuse previews for unchanged links, fetch only newly added links and links whose URL or label changed, and drop removed links. Do not retry an unchanged link whose preview is missing.
- Preserve the raw `og:type` namespace (`music.album`, `video.movie`) and derive the base presentation type separately. Do not add an exhaustive subtype map.
- A link opts into a bottom card with the Comark `preview` attribute: `[label](url){preview}`; `{preview=false}` opts out of the automatic single-link card. Without it, cards appear only for a note with exactly one link and no title; multiple links require explicit `preview`.
- A carded link is not also rendered as a link at its original position; labeled links keep plain text, bare URLs disappear.
- Display modes are `never`, `landscape`, and `portrait`. `landscape` always wins; `portrait` applies only when there is exactly one card, and multiple cards stay landscape.
- Portrait cards use an `aspect-video` cover only when OGP reports wide, high-resolution dimensions; otherwise they fall back to a landscape card. Use `og:image:alt` when present.
- Known providers use their brand icon instead of a favicon; other sites use the favicon or a small image, then the presentation-type icon.
- Hover previews are opt-out in settings; blocked and private hosts never show hover or card previews.

## Editor vs renderer

- Tiptap `UEditor` (single modal instance) is the only writer; Comark `<Markdown>` is the reader for lists. Never mount editors in lists - ProseMirror instances are heavy, static VNodes are cheap and SSR-friendly.
- Stored note content is Markdown with MDC attributes where needed. Tags are plain `#name` text (hierarchy via `/`), never private syntax; grammar and extraction live in `shared/utils/tag.ts`, editor translation in `app/utils/tiptap-tag.ts`, list rendering in `app/utils/comark-tag.ts`. Prefer one-time data migrations over permanent runtime compat shims.
- Never hand-write MDC parsing. Register or use a Comark MDC plugin/component instead.
- Markdown images are ordinary `img` nodes. When the thumbnail gallery is enabled, cards suppress inline images and render them at the card bottom; detail keeps inline images. Uploads go directly to S3-compatible object storage (Cloudflare R2) through a server-signed PUT URL; never store image bytes locally or as data URLs. The bucket must allow PUT from the app origin.
