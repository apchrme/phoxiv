# Architecture

phoXiv is a SvelteKit app on a single Cloudflare Worker. Metadata lives in D1
(SQLite); olympiad files live in R2, served from `cdn.phoxiv.org`. There is no
separate backend.

## Request lifecycle

[`src/hooks.server.ts`](../src/hooks.server.ts) builds the per-request context,
typed in [`src/app.d.ts`](../src/app.d.ts):

```
request
  → hooks.server.ts
      env.DB            ──drizzle()──────────→ locals.db
      env               ──createAuth(db, env)→ locals.auth
      /api/*:  locals.user, locals.session = null  (no lookup)
      else:    locals.auth.api.getSession(headers) → locals.user, locals.session  (or null)
  → +layout.server.ts / +page.server.ts / +server.ts
  → hooks.server.ts appends any Set-Cookie the session lookup produced
```

- `env` is the Worker's bindings and secrets, imported from
  `cloudflare:workers`. Read it inside a function, never at module scope:
  outside a running server, such as when `vite build` imports the server
  modules, the adapter's stand-in throws on access.
- So `db` and `auth` cannot be module-level singletons; the hook builds both per
  request. See [auth.md](./auth.md#why-createauth-is-a-function).
- The session is resolved once, in the hook. Routes read `locals.user`; don't
  call `getSession` again.
- `/api/*` never gets a user. Its responses are shared-cached, so none may
  depend on who asked or carry `Set-Cookie`; with `locals.user` always null
  there, none can. `/api/auth/*` reads its cookie through `locals.auth.handler`.
- The hook forwards the cookie BetterAuth issues when it extends a session, and
  treats a banned user as signed out. See [auth.md](./auth.md#sessions).
- App code reads `locals.db`, never the `DB` binding.

## Caching and the route tree

The route tree is shaped by three cache policies, in
[`#lib/server/cache.ts`](../src/lib/server/cache.ts):

| Policy              | Header                                       | Used by                                           |
| ------------------- | -------------------------------------------- | ------------------------------------------------- |
| `setPrivateCache()` | `max-age=14400, must-revalidate, private`    | pages under `(reg)`                               |
| `setSharedCache()`  | `max-age=0, s-maxage=86400, must-revalidate` | `/api/*` endpoints                                |
| `setNoStore()`      | `private, no-store`                          | `/`, `/announcements`, and the per-user endpoints |

- **Private.** `(reg)` is a route group that exists only so
  [`(reg)/+layout.server.ts`](<../src/routes/(reg)/+layout.server.ts>) can call
  `setPrivateCache()`. Pages are cached for four hours in the visitor's browser;
  `private` keeps them out of shared caches because a page can show the
  signed-in user.
- **Shared.** Cloudflare keeps the body for up to a day. The browser must
  revalidate on every use, so a dashboard purge reaches everyone on their next
  request. A wrong payload persists until purged — see
  [deployment.md](./deployment.md).

About the shared cache:

- It is the Workers Cache API, `caches.default`, kept by the `sharedCache`
  handle that runs first in [`hooks.server.ts`](../src/hooks.server.ts). A hit
  returns before the `app` handle touches D1 or auth. Only a 200 whose
  `cache-control` is exactly `SHARED_CACHE_CONTROL` is stored, so calling
  `setSharedCache()` is what opts an endpoint in; `/api/auth/*` is never
  touched. A request with `Cache-Control: no-cache` skips the lookup and stores
  the fresh body.
- The adapter's Worker has no cache layer of its own (v7 had one; v8 dropped
  it). Don't remove the handle on the assumption the adapter covers it, and
  don't add a second Cache API layer. The `cf-cache-status: HIT` check in
  `specs/http/cache-headers.spec.ts` catches either mistake.
- Under `bun run preview` it persists in
  `.wrangler/state/v3/cache`; clear that if a preview serves a stale body. The
  e2e server keeps all its state, cache included, in `.wrangler/e2e/`, which
  starts empty every run ([testing.md](./testing.md#the-e2e-server)).
- The Cache API is **per data centre**. It is not tiered and does not collapse
  concurrent misses, and the zone's Tiered Cache setting does not apply to it.
  So D1 is hit up to once a day per key _per data centre that serves a
  visitor_, not once a day in total. That matters for `/api/search`, which reads
  the whole corpus on a miss.
- At this traffic level objects are evicted (LRU) long before `s-maxage`
  expires, so raising it buys little. To cut an endpoint's D1 cost, make the
  query cheaper.
- **Purge Everything** clears Cache API entries in every data centre.
  `caches.default.delete()` from the Worker would clear only the data centre it
  runs in, so the app cannot purge its own entries after an edit.

### Routes outside `(reg)`

- `/` is the landing page when signed out and the dashboard when signed in,
  and sends `no-store` either way from
  [`+page.server.ts`](../src/routes/+page.server.ts). A cached dashboard would
  lag every tracked problem. A landing page cached for four hours would still
  be served right after signing in, because the browser cache doesn't key on
  the cookie. The landing page reads nothing from D1, so not caching it costs
  only a render.
- `/admin` and `/contribute` must never be cached, so they set no header.
  SvelteKit sends no `cache-control` for a server-rendered page and Cloudflare
  does not cache HTML by default.
- The admin endpoints `reindex/` and `activity/` also set no headers. They are
  not under `/api/` because every handler there is shared-cached.
- `/progress` and `/progress/badges` are per-user and call `setNoStore()`
  themselves. See [per-user progress](#per-user-progress).
- `/notifications` (the bell's endpoint) and `/announcements` (the page that
  lists every announcement) send `no-store` too. The bell is fetched fresh on
  every page load, so a page it links to that sat in the four-hour browser cache
  would be missing what the bell already shows. See
  [announcements and the bell](#announcements-and-the-bell).

`/olympiads/[olympiad]/progress` is inside `(reg)` but is a `+server.ts`, so it
gets no layout header and sets `private, no-store` itself. `/api/auth/[...all]`
sets no cache headers, and must not: it carries `Set-Cookie` and session state.

## Route map

```
src/routes/
├── +layout.svelte              shell: sidebar, nav (with the notifications bell), footer, GlobalSearch, toaster
├── +layout.server.ts           exposes locals.user to every page
├── +layout.ts                  legacy 308 redirects; passes data through
├── +error.svelte, AppSidebar.svelte
├── +page.svelte / .server.ts   no-store; Landing.svelte signed out, Dashboard.svelte signed in
├── Landing, CorpusBand, CorpusTile, StatsBand, FeatureBlocks (.svelte), corpus.ts   landing page
├── Dashboard.svelte            the user's progress and badges; totals from /api/stats/problems
├── blog/[...rest]/             a +server.ts that 308s old blog links to /about
├── announcements/              every announcement, newest first; no-store; marks them seen
├── notifications/              the bell: newest announcements and the user's seen set (GET),
│                               marking seen (POST); private, no-store
│
├── (reg)/                      private browser cache
│   ├── olympiads/              index, and [olympiad]/ with YearPanel, ProblemCard,
│   │                           ProblemRow, ProgressControl, SignInToTrack,
│   │                           ContributorsButton, DisplayMenu, filter.ts,
│   │                           display.ts (localStorage), and progress/
│   │                           (endpoint, private, no-store)
│   ├── about/, resources/,     .svx pages
│   │   privacy/
│   ├── team/                   admins and contributors; fetches /api/team
│   ├── badges/                 every badge; fetches /api/badges and /progress/badges
│   │   └── [id=id]/            one badge and a manual badge's problems; a small load (404,
│   │                           title), then /api/badges/[id], /progress/badges and /progress
│   ├── login/                  redirects to / if signed in
│   └── profile/                redirects to /login if not
│
├── admin/                      requireAdmin in +layout.server.ts; never cached
│   ├── +page.svelte            the menu: links to the five panels below; loads nothing
│   ├── users/                  roles, assignments, bans; UsersTable, UserRowActions, columns.ts
│   ├── log/                    the activity log's first page; ActivityLogTable
│   ├── badges/                 BadgesTable, and [id]/: the editor ("new" creates); BadgeForm, ProblemPicker,
│   │                           HoldersList (who holds it: admin only)
│   ├── announcements/          AnnouncementsTable, and [id]/: the editor ("new" posts); AnnouncementForm
│   ├── search-index/           index counts and maintenance; IndexPanel
│   └── reindex/, activity/     endpoints; each calls requireAdmin itself
│
├── progress/                   GlobalProgressMap for the ⌘K dialog; private, no-store
│   └── badges/                 BadgeProgressMap for /badges; private, no-store
│
├── contribute/                 requireContributor in +layout.server.ts; never cached
│   ├── SelectYearForm.svelte, NewOlympiadForm.svelte
│   └── [olympiad]/             olympiad editor (4 colocated components)
│       ├── titles.csv/         CSV export endpoint
│       └── [year]/             year editor (metadata.ts + 6 colocated components)
│
└── api/                        shared cache
    ├── olympiads/              OlympiadEntry[]
    ├── olympiads/[olympiad]/   YearEntry[]
    ├── olympiads/[olympiad]/contributors/   Contributor[]: who uploaded its files
    ├── search/                 SearchItem[]: the whole corpus, matched in the browser
    ├── search/files/           FileSearchResponse: deep search, matched in D1 by FTS5
    ├── stats/                  landing-page counters
    ├── stats/problems/         ProblemTotals: the dashboard's denominators
    ├── badges/                 PublicBadge[]: every badge with its holder count, most held first
    ├── badges/[id=id]/         PublicBadgeDetail: one badge, with a manual badge's problems
    ├── team/                   TeamMember[]: every admin and contributor
    └── auth/[...all]/          the exception: no cache headers
```

`[id=id]` uses the `id` matcher in [`src/params.ts`](../src/params.ts): a
positive integer, passed to the route as a number. Anything else doesn't match
the route, so it 404s before a load or endpoint runs. For `/api/badges/[id]`
that matters beyond tidiness: the 404 never reaches `setSharedCache`, so it
isn't cached for a day. The admin editor's `[id]` has no matcher because it also
takes `new`.

[`+layout.ts`](../src/routes/+layout.ts) redirects legacy URLs (`/ipho/…`,
`/contests/…`, and document extensions, which go to the CDN). It must return the
server layout's `data`: SvelteKit derives `LayoutData` from a universal
`+layout.ts`'s return type, so returning nothing drops `user` from every page.

### The mdsvex pages

`about/+page.svx`, `resources/+page.svx` and `privacy/+page.svx` are markdown,
compiled by mdsvex 1.x. Since 1.0 mdsvex is a Vite plugin, not a Svelte
preprocessor: in [`vite.config.ts`](../vite.config.ts) it sits before
`sveltekit()`, and `.svx` must also stay in `sveltekit()`'s `extensions` or
SvelteKit won't find `+page.svx` routes.

Every page is wrapped in the one template,
[`prose.svelte`](../src/lib/prose.svelte), which gets the front matter as props
and renders a `PageHeader` and `SvelteSeo` from `title`, `description` and the
optional `seoTitle` / `seoDescription`, around the prose wrapper.

The pages are written in mdsvex 1.x's markdown, which is not CommonMark:
`*strong*` and `_emphasis_` (so `**x**` is wrong), `--` is an en dash and `---`
an em dash under `smart_punctuation`, and raw HTML such as `<enhanced:img>`
passes through to Svelte. 0.x put `rel="nofollow"` on external links; 1.x
writes links as they are.

## Why some pages fetch their own data

The landing page, the olympiads index, the olympiad page, `/team` and
`/badges` `fetch()` their lists from `/api/*` in the browser instead of using
a server `load`. So does the dashboard, for its archive-wide totals. A load costs
a D1 read per visit; the fetch is answered by the shared cache. The data can be
up to a day old, which is fine for an archive that changes rarely. Changing an
`/api/*` response shape needs a purge — see
[deployment.md](./deployment.md#purging-the-cache-after-an-api-change).

The olympiad page still has a small load: one read of the olympiad's own row, so
an unknown id is a real 404 and the title and description are server-rendered.
Its years, problems and files come from `/api/olympiads/[olympiad]`. Its
contributors list comes from `/api/olympiads/[olympiad]/contributors`, fetched
only when the list is first opened, so a visit that never opens it costs nothing.

A badge's page, `/badges/[id]`, does the same with the badge's row, and returns
only its name, description, icon and colour: never the criteria, which may be
hidden from the viewer. The criteria, holder count and problem list come from
`/api/badges/[id]`.

### Per-user progress

`/olympiads/[olympiad]/progress` returns the user's tracked problems in one
olympiad as a `ProgressMap`: one key per tracked problem, nothing else.

- It is outside `/api/` so nobody adds `setSharedCache()`, which would serve one
  user's answers to everyone. `no-store` is the second line of defence.
- It is a `fetch`, not a page load. `(reg)`'s layout already sets the four-hour
  header and SvelteKit won't set a header twice, so a load could not switch to
  `no-store`. A `+server.ts` runs no layout loads.
- `maxScore` is the same for everyone, so it lives on `ProblemEntry` in the
  shared payload, not here.

`?/trackProblem` resolves `problems.id` on the server from
`(olympiad, year, number)`, so no row id enters a cached payload.

`/progress` does the same for the whole archive, for the ⌘K dialog. It returns a
`GlobalProgressMap`: one `ProgressMap` per olympiad id.

- Keep the nesting. `progressKey` is `(year, number)`, so a flat map would merge
  IPhO 2019 T1 with APhO 2019 T1 and mark the wrong problems done.
- Its only input is `locals.user.id`. Don't add a `?user=` parameter.
- It lives at the root because `/olympiads/progress` would shadow an olympiad
  whose id is `progress`.

`/progress/badges` returns the user's standing on every badge as a
`BadgeProgressMap`: qualifying completions, when it was earned, and, for a
hidden badge the user holds, the requirement that `/api/badges` leaves out
(and, for a manual badge, the problem list `/api/badges/[id]` leaves out), by
badge id. Its count is `null` while the requirement is hidden from the user.
Evaluating also syncs the user's awards, so it can write, but it reads only the
user's own rows (see [data-model.md](./data-model.md#badges-badges-badge_problems-user_badges)).
`/badges` and `/badges/[id]` stay in `(reg)` and show no per-user data from
their loads. A badge's page also fetches `/progress`, only when it has a problem
list, to tick the problems the viewer has completed.

The dashboard is the exception to "fetch, don't load": `/` is outside `(reg)`
and sends `no-store`, so its load can return the user's rows and badges
directly. The archive-wide totals it divides by are the same for everyone, so
they come from the shared-cached `/api/stats/problems` instead.

`StatusFilter.svelte` (All / Done / To do) filters these maps in the browser and
shows only when signed in. It and `/badges`' `BadgeStatusFilter` are thin
wrappers over `IconFilterMenu.svelte`, which owns the dropdown. The olympiad page and the ⌘K dialog share it and
`#lib/filters.ts`, so they agree on what "Done" means — see
[search.md](./search.md#the-filters-and-why-they-vanish). Signed-out visitors see
`SignInToTrack.svelte`, a dimmed circle with a hint; it is not a guard.

### Announcements and the bell

Admins post announcements from `/admin/announcements`. The bell in the nav
(`NotificationsButton.svelte`, one in each nav pill) lists the newest five
(`BELL_LIMIT`) with a count of unseen ones, and links to `/announcements`, which
lists them all. Opening the bell, or visiting the page, marks everything shown
as seen; what was unseen stays marked "New" until the bell or page is next
opened.

- **The shell can't load it.** The nav renders on `(reg)` pages, whose HTML is
  browser-cached for four hours, so the root layout creates one
  `Notifications` (`#lib/notifications.svelte.ts`) after hydration and shares it
  with both bells and `/announcements` through context. It fetches
  `/notifications` once per full page load; client-side navigation keeps the
  layout, so it does not refetch.
- **Signed-out visitors are answered.** Unlike the progress endpoints,
  `GET /notifications` serves a signed-out visitor too, with `read: null`. The
  browser then keeps the seen set in localStorage (`phoxiv:announcements-read`),
  as `display.ts` keeps the olympiad page's layout. Signed in, the seen set is
  `announcement_reads`, and `POST /notifications` adds to it. It takes JSON:
  SvelteKit's CSRF check covers only form content types, but a cross-origin
  JSON POST needs a CORS preflight, which the endpoint never answers.
- **Signed in or not comes from the endpoint**, never `data.user`, which a cached
  page can carry across a sign-in. When the answer says signed in and the
  browser still holds a seen set, it is POSTed (the endpoint drops ids of
  deleted announcements) and removed only once every POST succeeds, so a
  browser starts afresh after signing out. The merge runs once per page load;
  a failed one stays in storage and is retried on the next.
- **One call marks things seen.** `markViewed(ids, read?)` records `ids` and
  returns those that were unseen, which the caller marks "New". The bell
  leaves `read` to the endpoint's answer.
- **`/announcements` lists everything**, so it can't rely on the bell's seen set,
  which covers only the newest five. Being `no-store`, its load returns the
  user's whole seen set itself, as the dashboard returns its rows, in the
  endpoint's `{ announcements, read }` shape. The page passes that `read` to
  `markViewed`, so it works before the bell's fetch has landed.

Bodies are Markdown, rendered once on save by `#lib/server/markdown.ts`, like an
olympiad description. An edit keeps the id, so it doesn't make an announcement
unseen again.

## The module map

Everything in `src/lib/` outside `components/`.

### `#lib/server/`

Server-only; SvelteKit refuses to bundle it into the client.

| Module            | Responsibility                                                                       |
| ----------------- | ------------------------------------------------------------------------------------ |
| `auth.ts`         | BetterAuth configuration, as a function of `(database, env)`                         |
| `auth-cli.ts`     | static auth instance for the schema generator                                        |
| `guard.ts`        | `requireAdmin`, `requireContributor`, `requireOlympiadEditor`, permission predicates |
| `cache.ts`        | the three cache policies                                                             |
| `forms.ts`        | form-field parsing and the action-result envelope                                    |
| `uploads.ts`      | server-side enforcement of `#lib/uploads.ts`                                         |
| `storage.ts`      | every R2 read and write, and the object-key layout                                   |
| `markdown.ts`     | the only place Markdown is rendered and sanitised                                    |
| `activity-log.ts` | the audit trail: `logActivity` writes, `listActivity` reads by keyset                |
| `reindex-cli.ts`  | text-index backfill (`bun run index:backfill`)                                       |
| `thumbs-cli.ts`   | landing-page thumbnail renderer (`bun run thumbs:render`)                            |
| `db/index.ts`     | re-exports the schema; aliases the `DB` handle type                                  |
| `db/schema.ts`    | the Drizzle schema, source of generated migrations                                   |
| `db/queries/`     | shared queries, by concern (below)                                                   |

The three `-cli` modules are never imported by app code. They live here, not in
a top-level `scripts/`, so `bun run check` covers them.

`db/queries/` holds the reads more than one route needs and the writes with
rules of their own. A write only one action performs, such as `saveMetadata`'s
batch or the admin panel's account updates, stays inline in that action, next
to the checks that guard it. `activity-log.ts` stays out of `db/queries/`
because its never-fail-a-write policy lives with it. The action enum itself is in
`schema.ts`, and `LogAction` is derived from it.

Drizzle's relational queries (`db.query`) are not set up: `drizzle()` gets no
`relations`, and every read uses the core query builder.

| Query module       | Reads / writes                                                               |
| ------------------ | ---------------------------------------------------------------------------- |
| `olympiads.ts`     | the olympiad list, names by id, one olympiad's row; `toOlympiadEntry`        |
| `years.ts`         | one year's row, an olympiad's year numbers, and creating a year              |
| `content.ts`       | joined reads for the public API shapes and the year editor; `getSearchIndex` |
| `progress.ts`      | a user's tracked problems, per olympiad and archive-wide                     |
| `badges.ts`        | badges, evaluating and syncing one user's awards, and the atomic `saveBadge` |
| `announcements.ts` | the announcement lists, a user's seen set, and marking announcements seen    |
| `files.ts`         | the full-text index: query sanitising, reads, writes, upkeep                 |
| `contributors.ts`  | upload counts per user, for an olympiad's contributors list and `/team`      |

### Client-safe `#lib/`

| Module                      | Responsibility                                                                                                  |
| --------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `types.ts`                  | shared types and enums, the public API shapes, `isOlympiadId`                                                   |
| `uploads.ts`                | the upload allow-list, `slugifyLabel`, `collidingLabel`, `isHttpUrl`                                            |
| `constants.ts`              | constants both sides need, including `CDN_BASE_URL`                                                             |
| `nav.ts`                    | navigation links and `secondaryNavFor(user)`                                                                    |
| `activity.ts`               | activity-log labels, and the assignable roles with their labels                                                 |
| `progress.ts`               | score rules for the editor, CSV import, `trackProblem` and problem cards                                        |
| `filters.ts`                | topic, olympiad and progress predicates for the olympiad page, ⌘K dialog and badge rules                        |
| `badges.ts`                 | what qualifies for a badge (`qualifies`), its order, colours and summary sentence, and what users may see of it |
| `badge-icons.ts`            | the badge icon keys' Lucide components                                                                          |
| `search.ts`                 | deep-search normalisation for the dialog, the endpoint and text extraction                                      |
| `pdf-text.ts`               | browser-side PDF text extraction                                                                                |
| `forms.svelte.ts`           | `formToasts`, `Pending`, and `confirmBeforeLeaving` for the editors' unsaved-changes prompt                     |
| `resource.svelte.ts`        | `Resource`: fetches a JSON endpoint, tracking value, loading and failure                                        |
| `announcements.ts`          | announcement limits and the `/notifications` payload type                                                       |
| `notifications.svelte.ts`   | `Notifications`: the bell's fetch and the seen set, on the account or in localStorage, and the sign-in merge    |
| `auth-client.ts`            | the BetterAuth browser client, for sign-in and sign-out                                                         |
| `auth-providers.ts`         | the sign-in providers, their labels and order, and sign-in error messages                                       |
| `utils.ts`                  | `cn`, and the prop-type helpers the vendored `ui/` components import                                            |
| `utils/`                    | `date`, `flag`, `fuzzy`, `json`, `plural`, `topics`                                                             |
| `hooks/is-mobile.svelte.ts` | `IsMobile`, a viewport media query                                                                              |
| `prose.svelte`              | the mdsvex template every `.svx` page is wrapped in                                                             |

`uploads.ts`, `progress.ts`, `filters.ts`, `badges.ts` and `search.ts` are
client-safe so the browser and the server apply the same rule.

Shared UI lives in `#lib/components/`, and a component used by one route lives
beside that route; see
[contributing.md](./contributing.md#colocate-page-only-components).

## The action-result envelope

Every form action returns one of two shapes, built by `ok()` and `actionFail()`
in [`#lib/server/forms.ts`](../src/lib/server/forms.ts):

```ts
{ action: 'uploadFile', success: true }                   // plus any payload
{ action: 'uploadFile', success: false, error: '…' }
```

`success` is a literal, so `form` is a discriminated union on `success`, then
`action`. Write `if (!form.success)` and narrow by `form.action`. Actions that end
in `redirect()` are not in the union.

[`#lib/forms.svelte.ts`](../src/lib/forms.svelte.ts) is the client half; change
both files together.

- `formToasts(() => form, { … })`: call once, on the component that owns `form`.
  Failures toast `form.error`; successes look up `form.action`.
- `Pending`: tracks in-flight submissions. `track()` is a drop-in `use:enhance`
  value. `has()` must read the map `track()` wrote, so a page creates one
  instance and passes it down. Separate instances leave every button enabled.

## What the Worker does not do

- **It never parses a PDF.** Text extraction runs in the contributor's browser,
  and the backfill in a local `bun` script. pdf.js is about 1.7 MB (0.5 MB
  gzipped), a third of the Worker's size again, and every route would pay for
  it at cold start. The vendored `static/vendor/pdfjs/` is loaded by a runtime string URL so
  the bundler can't pull it in; the
  [bundle check](./search.md#the-bundle-check) guards this.
- **It never matches a problem search.** `/api/search` ships the whole corpus
  once and the ⌘K dialog matches in the browser. Deep search takes one parameter
  (each extra one multiplies cache keys) and never reads a cookie, which makes it
  safe to share-cache.

Details for both are in [search.md](./search.md).
