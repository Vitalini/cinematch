---
title: Admin UI - Plan
type: feat
date: 2026-11-26
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Admin UI - Plan

## Goal Capsule

- **Objective:** a person who runs CineMatch does the routine catalog and data work from the browser: sees the state of the catalog, finds and corrects a title, hides or removes it, adds a missing film or series, refreshes and grows the catalog, manages profiles and their marks, and backs up and restores the database. No terminal is needed for any of it, and no stranger can reach it on a public deployment.
- **Means:** one `/admin` screen group in the existing design system (KD1), an overrides layer read through SQL fragments instead of edits to ingested rows (KTD2), an in-process job runner over the existing setup steps (KTD5), and fail-closed access control based on the socket peer address or an `ADMIN_TOKEN` (KTD8).
- **Authority:** the Requirements win on behaviour; the KTDs win on mechanism. The engine (`src/engine/`), the golden sets under `eval/golden/` and the taste rules in `src/server/profile.ts` are fixed.
- **Execution profile:** one pull request, branch `mvp/22-admin`, thirteen units in dependency order. Each unit ends with a checkpoint commit, so a stopped run resumes at the first unit with no commit. One review at the end.
- **Stop conditions:** stop and report if the golden-set scores on the base branch and on this branch differ with no override, hide or added title present; if a request can reach an admin page or admin API on a non-loopback peer without the token; if a backup or restore test leaves the data folder unopenable; or if `/api/v1/search` p95 exceeds 300 ms while an embedding job runs on the full catalog.

---

## Product Contract

### Summary

The admin adds seven screens under `/admin`: Overview, Titles, Add title, Jobs, Profiles, Backups and Quality. Hand edits and hides go into an overrides table, so a catalog refresh keeps them, and each field can be reset to its source value. Adding a title fetches it live from Wikidata and English Wikipedia and makes it usable in the running server. Catalog jobs run the existing setup steps inside the server, one at a time, with progress and a log tail. Profiles can be renamed, reset, deleted, exported and imported. The database can be backed up and restored from a list. The admin is on with no setup on a local run, and off on any other deployment unless `ADMIN_TOKEN` is set.

### Problem Frame

Every change to the catalog or the stored data today needs a terminal command, and most of them need the server stopped first, because PGlite accepts one client per data folder (`.docs/solutions/database-issues/pglite-single-connection-per-data-folder-2026-11-16.md`). A wrong runtime or a duplicate title can only be fixed by editing rows that the next refresh rewrites. A missing film can only be added by growing the whole catalog. There is no way to see coverage, to back up the data before a risky step, or to move a profile's marks to another install. The project is open source, so the same screens must be safe when someone deploys it on a public host.

### Requirements

**Access**
- R1. On a run where the request comes from the same machine (KTD8), every admin page and admin API call works with no setup.
- R2. On any other request, the admin is off unless `ADMIN_TOKEN` is set: admin pages and admin API calls answer 404, as if they did not exist.
- R3. When `ADMIN_TOKEN` is set, every admin page and admin API call needs it, also on a local run. The token is entered once on `/admin/login` and kept in an httpOnly cookie.
- R4. The "Admin" navigation entry shows only when the admin is available to this browser: in local mode, or in token mode with a valid admin cookie.
- R5. Every admin mutation is an admin API call (no server actions), and it is refused unless its `Origin` is the server's own origin.

**Overview**
- R6. Overview shows the counts of films, series, profiles and marks; the catalog version; the model state; coverage in percent (films: plot text, vector, mood axes, runtime, cast; series: episodes, seasons, episode runtime); the counts of hidden, edited and hand-added titles; the data folder size; and the result of the last job.

**Titles**
- R7. Titles lists films and series in one table with a name search (the in-process index, hidden titles included), filters (kind, hidden, missing plot text, missing mood axes, edited by hand, added by hand), sort (relevance, title, year, popularity, last edited) and pagination of 50 rows.
- R8. A detail panel edits title, year, runtime, genres and the four mood axes of a film; title, start year, episode runtime and genres of a series; and hides a title from picks, onboarding and public search.
- R9. Edits and hides survive every catalog job and a CLI refresh. The panel marks each overridden field, shows its source value, and offers "Reset to source" per field and for the whole title.
- R10. Delete removes a title after a confirmation that names the number of marks that go with it. A title used by a golden set cannot be deleted; the panel offers hide instead.

**Add a title**
- R11. Add title searches Wikidata by name (a live request), or takes a pasted Q-id or English Wikipedia URL.
- R12. A preview shows the facts that would be stored (kind, title, year, runtime or episodes, genres, people, Wikipedia article) and any warning (already in the catalog, runtime outside the film window, a season item, no English article).
- R13. Adding ingests that one film or series in the running server: facts, plot text from Wikipedia, an embedding with the local model and mood axes for a film. The search index is refreshed. A film is then usable in picks and search, a series in search. When the model is not available, the film is stored and searchable, and it joins the picks after the "Embed pending titles" job.

**Catalog jobs**
- R14. Jobs starts, from the UI: refresh series, refresh facts for existing films, grow the film catalog by N titles, recompute mood axes, embed pending titles, prune season items, create a backup, restore a backup, run the evaluation.
- R15. One job runs at a time. A second start is refused with the running job's name.
- R16. A running job shows its phase, progress, elapsed time and the last 200 log lines. Its state survives a page reload. A job cut off by a server stop shows as "interrupted" after the restart, with "Run again".
- R17. A running job can be cancelled; it stops at its next progress point.
- R18. While a job runs, the public app keeps answering: search p95 stays at or under 300 ms and a pick request at or under 3 s on the full catalog.

**Profiles and data**
- R19. Profiles lists every profile with its label, created and last-seen dates, and counts of film marks, ratings and series marks.
- R20. A profile can be renamed, have its marks reset, be deleted, and be opened as this browser's profile.
- R21. A profile's marks export as one JSON file and import back into the same or another profile, or into a new one. Import merges by time (the newest mark wins) and reports skipped unknown titles.
- R22. Backups creates a database backup, lists backups (name, kind, created, catalog version, size), downloads and deletes them, and restores one after a confirmation. Restore keeps the replaced data folder until it is deleted by hand.

**Quality (cut first if the pull request grows too large)**
- R23. Quality shows the stored evaluation scores (Precision@5 and coverage) per golden set for the engine and both baselines, with the catalog each was measured on, and runs the evaluation read-only.

**Invariants**
- R24. The ranking, the golden labels and the stored scores do not move because of the admin. Hides and edits change results only through the overrides layer, and the evaluation never reads that layer or hand-added titles (KTD4).
- R25. All admin copy is English and lives in `src/i18n/en.ts`. The screens use the existing tokens, components and icon set in light and dark themes, with no new runtime dependency.

### Key Decisions

- KD1. **One screen group under `/admin`, the same design system, English only, no new heavy dependency.** Settled before planning. Governs R25.
- KD2. **Safe by default:** off on non-local requests unless `ADMIN_TOKEN` is set; the token, when set, is needed everywhere. Settled before planning. Governs R1–R5.
- KD3. **The full scope ships in one pull request, with one review at the end;** the Quality tab is the first cut. Settled before planning. Governs R23.
- KD4. **Hides and edits are overrides, never edits to ingested rows.** Settled before planning. Governs R9, R24.
- KD5. **Delete is allowed but secondary to hide.** A delete cascades to marks (`reaction.film_id` and `tv_series_watch.series_id` cascade) and a later grow can add the title back; hide is the durable action. Governs R10.

### Scope Boundaries

**In:** everything under Requirements.

**Stays a CLI step (with the reason):**
- Full rebuild into a new data folder (`npm run setup` from scratch). It runs for about an hour, needs a second PGlite instance and a folder swap, and doubles memory. Restore already covers "go back to a known good state".
- `npm run setup -- --prune` and any film deletion outside the selection. It cascades to every profile's marks and can drop golden-labelled films. The prune job in the UI removes season items only and reports how many stored films fall outside the current selection.
- `npm run model:fetch`. It downloads the weights under a model the server has loaded.
- `npm run tag:haiku`. It spends money on a paid API and has its own cost caps.
- `npm run tmdb:enrich` and `tmdb:purge`. They need a token and carry the TMDB display licence rules.
- `bash scripts/gate.sh --full`, `npm run eval:gate`, `eval:tune`, `eval:movielens`, `golden:label`, `catalog:reconcile` and the fixture scripts. They are development tools; the gate needs the server stopped.

**Deferred:** upload of a backup file made elsewhere; admin accounts, roles and an audit log; scheduled jobs; a live log stream (SSE); editing cast, directors, description and age rating; mood axes for series; restore and backup on a Postgres `DATABASE_URL` (the UI says to use `pg_dump`).

### Assumptions

- A deployment that sits behind a reverse proxy on the same machine sets `ADMIN_TOKEN` (KTD8, limit 1). The README says so in the admin section.
- The person at the machine of a local run is trusted with all data on it, including other profiles.
- `@electric-sql/pglite` 0.5 `dumpDataDir('gzip')` works on a NodeFS data folder while the instance is open, and `new PGlite({ dataDir, loadDataDir })` restores into an empty folder. U7 proves both on a temporary folder before anything depends on them.

---

## Planning Contract

### Current State

- `src/server/runtime.ts` keeps one `Runtime` per process on `globalThis`: the Drizzle `db`, the candidate source, `catalogVersion` (read once at open), the lazy embedder and the lazy search index. Nothing can refresh them today, because the catalog changes only through scripts that need the server stopped.
- `src/db/client.ts` `openDb` returns `{ db, close }` and hides the PGlite instance, so the server cannot dump or swap its folder.
- Every setup step in `src/data/setup.ts` is a function of `db` plus a client and a `log` callback. None holds a transaction across a network call (the only `db.transaction` is in `src/db/load-fixture.ts`). `derive` deletes and re-inserts `mood_centroid` in two statements with no transaction.
- `ingest` keeps stored films outside its selection unless `prune` is set; `tagCatalog` places films in quintiles over the films it is given; `deriveSignals` turns raw counts into percentiles over the films it is given. A per-title run of either needs the catalog as the reference set.
- The Wikidata client caches every response by query hash under `data/cache/wikidata`, so a second run of a step replays the cache and fetches nothing new.
- The evaluation (`src/eval/run.ts` `loadEvalCatalog`) reads candidates through `loadCatalog` in `src/server/candidates.ts`, not through the pg source. Reports go to `eval/reports/*.json` (ignored by git) with `catalogVersion` and one row per system.
- `profile` has no name column. `reaction` is an append-only log; the latest row per film is the mark.
- Next.js route handlers do not expose the socket peer address, and Next.js itself fills `x-forwarded-for` only when the client did not send one, so that header can be forged.

### Key Technical Decisions

- KTD1. **Three new tables, one migration.** `drizzle/0003_admin.sql` is generated with `npm run db:generate` from `src/db/schema.ts`, as `drizzle/0002_tv_series.sql` was. It adds `title_override`, `admin_title` and `admin_job`, and a nullable `profile.label`. No existing column changes. Reason: the overrides and the job state must live in the same database as the catalog, so a backup holds them and a restore brings them back.
- KTD2. **Overrides are read through SQL fragments, not views.** `src/server/overrides.ts` exports `filmEffective`, `moodEffective` and `seriesEffective`: subqueries that left-join `title_override` and return the source columns under their usual names with the override applied by `coalesce`, plus `hidden` and `edited` columns. The pg candidate source, `filmViews`, `seriesViews`, `onboardingFilms`, `loadIndex` and `loadStats` select `from` these fragments with the aliases they use today (`f`, `m`), so `filterSql` and `targetMatchSql` work unchanged. Reason: one definition next to its readers, no view for drizzle-kit to keep in step with `film`. Rejected: database views (column lists duplicated in SQL, every later `film` column change also edits the view); writing edits into `film` (a refresh rewrites them).
- KTD3. **Override semantics.** A null column means "not overridden". Genres override as a non-empty list of genre buckets; the primary genre becomes its first entry. Mood axes override per axis (integers 1–5) and only where a `film_mood` row exists; `mood_fits` stay as derived from the embedding, so an axis edit moves the axis half of the mood score only. Hidden titles are left out of `candidates()`, onboarding, `/api/v1/search` and `/api/v1/films/search`; `films(ids)` still resolves them, so an old seed or a marked film keeps working. Similarity scales keep reading every embedding. Title, year and runtime overrides feed the display, the search index and the hard filters (`runtime_min`, `year`).
- KTD4. **The evaluation stays reproducible.** `loadCatalog(db)` keeps reading the raw tables and gains an `{ effective: boolean, excludeAdded: boolean }` option, default `{ effective: false, excludeAdded: false }`. The memory-backed server source passes `effective: true`; `loadEvalCatalog` passes `excludeAdded: true`, so the evaluation ignores overrides and hand-added titles on every path (CLI and UI). Each report gains `catalogChecksum`, an md5 over the raw film, text, embedding and mood rows of the evaluated films (the same check the series step test runs). Catalog jobs (refresh, grow, recompute) do change the evaluated catalog, exactly as the CLI steps do; the Quality tab shows when the current checksum differs from a report's, so a score change traces to a catalog change. A unit test proves that writing overrides, hides and an added title leaves `loadEvalCatalog` output byte-identical.
- KTD5. **Catalog jobs run in the server process; one at a time.** `src/server/admin/jobs.ts` is a runner on `globalThis` (beside the runtime) with one active slot. A job is a row in `admin_job` plus an in-memory record. Steps receive a job context with `log`, `progress`, `signal` and `yieldToLoop`. Reason: the server holds the only PGlite client, so a job must use the server's `db`; a child process cannot open the folder. All steps except `model:fetch` and a rebuild with prune are safe in-process (table in "Job runner design").
- KTD6. **Chunked yielding, no worker thread.** Embedding stays on the server's embedder: inference is an async ONNX call per text that runs on native threads, so requests interleave between texts. The runner adds `await setImmediate` between batches of every step and keeps each SQL statement to at most 1,000 rows, because PGlite executes on the main thread. Reason: a worker cannot share the PGlite client and would load a second copy of the model. Rejected: a worker thread with message-passed vectors (the main thread still does every insert, and memory doubles).
- KTD7. **Per-title ingest reuses the batch code and the catalog as reference.** Adding a film runs the same `detailRows` path as `ingest` for one pool entry, the plot and text builders for one title, `embedFilms` (which already embeds only pending texts), then tags and places signals for that film against the stored catalog (computed over catalog plus the film, written for the film only). No other film's axes, percentiles or centroids change. Series reuse `seriesCoreQuery`, `seriesRelationsQuery` and `seriesRow`.
- KTD8. **Local means "the socket peer is loopback", taken from the socket itself.** `src/server/admin/peer.ts` `installPeerTag()` wraps `emit` on `http.Server.prototype` and `https.Server.prototype`; on each `request` event it sets `req.headers['x-cinematch-peer']` to `req.socket.remoteAddress`, replacing any value the client sent. `src/instrumentation.ts` installs it before `warmUp()`. A request is local only when all hold: the tagged peer is loopback (`127.0.0.0/8`, `::1`, `::ffff:127.*`); the `Host` hostname is `localhost`, `127.0.0.1` or `[::1]` (blocks DNS rebinding); there is no `Forwarded` header and every `X-Forwarded-For` entry is loopback (catches a local proxy that reports its client). A missing tag means "not local". Reason: the only peer address a client cannot forge is the socket's, and Next.js does not pass it on. Rejected: the `Host` header alone (forgeable from the LAN with `npm start` binding all interfaces); the bind address (`npm start` binds all interfaces, and the API to read it is private).
- KTD9. **Token mode.** `ADMIN_TOKEN` (at least 24 characters; a shorter value logs a warning and leaves the admin off) turns on token mode for every request. `POST /api/admin/session` compares SHA-256 digests with `timingSafeEqual`, then sets `cm_admin=<expiry>.<hmac>` where the HMAC covers the expiry and the token digest with the cookie secret (`HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000`, plus `Secure` when the request is HTTPS). Changing the token or `COOKIE_SECRET` voids every cookie. Five failed logins per minute per peer answer 429.
- KTD10. **The navigation asks; the layout stays static.** `SiteHeader` calls `GET /api/admin/status` once per tab session (kept in `sessionStorage`) and adds "Admin" under "More" when it answers `{ available: true }`. Reason: reading headers in the root layout would make every public page dynamic. The admin pages themselves are dynamic and guarded in their own layout.
- KTD11. **A data swap behind a maintenance gate.** Restore closes the PGlite client and reopens on the restored folder inside the process. `route()` and `adminRoute()` count requests in flight; during a swap, new API requests answer 503 `maintenance` (the job status call is served from memory) and page renders wait on the next runtime. Reason: restore must not need a terminal, and the runtime is already one swappable object on `globalThis`.
- KTD12. **Backups use `dumpDataDir('gzip')`.** A backup is a `.tar.gz` plus a `.json` sidecar (kind `manual`, `auto` or `pre-restore`, catalog version, counts, size) in `BACKUP_DIR`, default `<data folder>-backups` (for `pglite:data/pglite`, `data/pglite-backups`; ignored by git through `/data/`). Catalog jobs offer "Back up first" (on by default); the five newest `auto` backups are kept. Fallback if U7 measures a memory peak above twice the folder size on the full catalog: `CHECKPOINT`, then a file copy of the folder behind the maintenance gate.
- KTD13. **Network in tests is fixtures.** Unit tests inject `fetch` into the Wikidata, Wikidata-search and Wikipedia clients. The e2e server sets `CINEMATCH_HTTP_FIXTURES=e2e/fixtures/admin-http.json`; `src/data/fixture-fetch.ts` answers recorded requests by method, URL and body hash and throws `fixture_missing` for any other, so a spec never reaches the network.
- KTD14. **Polling, not streaming.** The Jobs screen polls `GET /api/admin/jobs/current` every 1.5 s while a job runs and every 10 s otherwise. Reason: the job state is in the database and in memory, so a reload or a second tab sees the same state with no connection to keep.

### Data Model (`drizzle/0003_admin.sql`)

| Table | Columns | Notes |
|---|---|---|
| `title_override` | `kind` (`film`/`series`), `title_id`, `title`, `year`, `runtime_min`, `genre_buckets text[]`, `tone`, `pace`, `intensity`, `complexity`, `hidden boolean not null default false`, `updated_at` | PK (`kind`, `title_id`); no foreign key, so an override outlives a prune and applies again when the title returns. Checks: axes 1–5, `cardinality(genre_buckets) > 0` when set. Delete of a title deletes its row. |
| `admin_title` | `kind`, `title_id`, `added_at`, `input` (`search`/`qid`/`wikipedia_url`) | PK (`kind`, `title_id`). Marks hand-added titles for the filter and the evaluation exclusion. |
| `admin_job` | `id uuid`, `kind`, `params jsonb`, `status` (`running`/`done`/`failed`/`cancelled`/`interrupted`), `progress jsonb` (`phase`, `done`, `total`), `log text[]` (last 200 lines), `result jsonb`, `error`, `created_at`, `started_at`, `finished_at`, `heartbeat_at` | Partial unique index on `((1)) where status = 'running'`: the database refuses a second running job. Index on `created_at desc`. |
| `profile` | `label text` (new, nullable, at most 60 characters) | Shown as "Profile <first 8 of id>" when null. |

### Job Runner Design

**Lifecycle.** `startJob(kind, params)` validates params with the kind's zod schema, inserts the `running` row (the unique index turns a race into 409 `job_running`), and starts the run without awaiting it. The in-memory record holds the log ring buffer and progress; it is flushed to the row at most every 2 s and at the end. On success: `done` with `result` (the step summaries); on throw: `failed` with the first error line, and the step's `setup_step` row is set to `failed` as the CLI does; on cancel: `cancelled`. After any catalog-changing job the runner calls `rt.refreshCatalog()` (new catalog version, a fresh search index, a rebuilt memory source when `VECTOR_BACKEND=memory`).

**Restart.** `openRuntime()` sets every `running` row to `interrupted` ("The server stopped during this job"). "Run again" starts a new job with the same params; steps resume cheaply because their HTTP responses are cached (refresh jobs keep their per-job cache folder until they finish, so "Run again" passes the same folder).

**Cancel.** `POST /api/admin/jobs/:id/cancel` aborts the job's `AbortController`. The job context's `log`, `progress` and `yieldToLoop` throw `JobCancelled` when the signal is aborted, so every step stops at its next progress line without new parameters. A cancelled step leaves `setup_step` as `failed`, so the CLI and the next job rerun it.

**Job kinds** (`src/server/admin/job-kinds.ts`):

| Kind | Runs | Changes the evaluated catalog | Network | Model |
|---|---|---|---|---|
| `series-refresh` | `ingestSeries` with the stored series target and a fresh cache folder `data/cache/wikidata-refresh/<job id>` | no (series are not ranked) | yes | no |
| `facts-refresh` | new `refreshFacts` (detail queries for stored film ids, fresh cache folder) → `buildText` → `embedFilms` → `tagCatalog` stale only → `derive` | yes | yes | yes |
| `grow` (param `n`, 1–2,000) | `ingest` with target = stored ingest target + n (regular cache) → plot → text → embed → `tagCatalog` stale only → `derive` | yes | yes | yes |
| `axes-recompute` | `tagCatalog` (Haiku tags kept) → `derive` | yes, when inputs changed | no | yes (prompts) |
| `embed-pending` | `embedFilms` → tag and place signals for the new vectors only | no for ingested films | no | yes |
| `prune` | `pruneSeasonItems`; reports the number of stored films outside the current selection | no | no | no |
| `add-title` | KTD7 for one Q-id | no (excluded by KTD4) | yes | when available |
| `backup` / `restore` | KTD11, KTD12 | restore replaces it | no | no |
| `evaluate` | the three golden sets through `openGoldenRun` and `summarize`; result in the job row, no file | no (read-only) | no | yes |
| `sleep` | test-only, present when `ADMIN_TEST_JOBS=1`: logs a line per second for `seconds` | no | no | no |

"Stale only" is a new `tagCatalog` option: the quintiles are computed over every embedded film as today, and rows are written only for films whose `film_mood.text_hash` differs from their embedding's (or that have no row). `derive` wraps the centroid delete and insert in one transaction.

**Which setup steps can run in-process:** `ingest` without prune, `plot`, `text`, `embed`, `axes`, `derive` and `series` can; each writes in bounded batches and holds no transaction across a network call. `model:fetch` cannot (it replaces files under a loaded model). A rebuild from scratch and `--prune` stay CLI (Scope Boundaries).

**Failure cases.**

| Case | Behaviour |
|---|---|
| Two starts race (two tabs) | The partial unique index refuses the second insert → 409 `job_running` with the running job's kind. |
| Server stops mid-job | Row becomes `interrupted` at the next start; cached HTTP responses make "Run again" cheap. |
| Wikidata 429 or timeout | The client's existing retry and window split apply; a persistent failure ends the job `failed` with the message. |
| Model not cached | Jobs that need the model are disabled in the UI with "Run `npm run model:fetch`"; `add-title` stores the film without a vector. |
| A step throws halfway | Rows already upserted stay (every write is an upsert); `setup_step` is `failed`, so the next run repeats the step. |
| Event loop held by one big query | `tagCatalog`'s single read of every vector (about 37 MB as text) holds the loop for about 1–2 s; U5 measures it and splits the read by id range if it exceeds 2 s. |
| Backup memory | `dumpDataDir` holds the archive in memory; U7 measures the peak on the full catalog and applies the KTD12 fallback above twice the folder size. |

### Access-Control Design

| Mode | When | Admin pages | Admin API | Nav entry |
|---|---|---|---|---|
| `local` | no `ADMIN_TOKEN`, request is local (KTD8) | open | open, same-origin mutations | shown |
| `token` | `ADMIN_TOKEN` set (any request) | redirect to `/admin/login` without a valid cookie | 401 without a valid cookie | shown only with a valid cookie |
| `off` | no `ADMIN_TOKEN`, request not local | 404 | 404 | hidden |

Every admin API handler runs through `adminRoute()` in `src/server/admin/http.ts`: mode check, then for `POST`, `PATCH`, `DELETE` an exact `Origin` match against the request's own scheme and host and `content-type: application/json`, then the maintenance gate, then the handler, with JSON errors `{ error: { code, message } }`. The console layout `src/app/admin/(console)/layout.tsx` applies the same mode check with `headers()` and `cookies()` and calls `notFound()` or `redirect('/admin/login')`. Downloads (profile export, backup) are `GET` with no side effect.

**Failure cases and limits.**

| Case | Behaviour |
|---|---|
| LAN client sends `Host: localhost` to a server bound to all interfaces | Peer is not loopback → `off`. |
| Client forges `x-cinematch-peer` or `X-Forwarded-For: 127.0.0.1` | The peer header is overwritten from the socket; a non-loopback socket stays non-local. |
| DNS rebinding (`evil.example` resolving to 127.0.0.1) | `Host` is not a loopback name → `off`. |
| A page on another site posts to the local admin | `Origin` mismatch → 403 `cross_origin`; the JSON content type forces a CORS preflight that the server never approves. |
| Peer tagging not installed (instrumentation failed, a Next.js change) | No tag → `off`. The admin fails closed, and the e2e access spec fails. |
| Limit 1: a reverse proxy on the same machine that sends no forwarding header and rewrites `Host` to localhost (for example a tunnel that forwards raw TCP) | Its remote users look local. The README tells every proxied or tunnelled deployment to set `ADMIN_TOKEN`. |
| Limit 2: other users and processes on the same machine | Trusted, as with every local service on a loopback port. |
| Limit 3: requests that arrive before instrumentation ran | Treated as non-local. |
| Wrong token | 401, counted; the sixth failure in a minute from one peer → 429. |

### API Routes (all `runtime = 'nodejs'`, `dynamic = 'force-dynamic'`, under `src/app/api/admin/`)

| Route | Methods | Purpose |
|---|---|---|
| `status/route.ts` | GET | `{ available, mode }`; `mode` only when available |
| `session/route.ts` | POST, DELETE | Log in with the token; log out |
| `overview/route.ts` | GET | R6 |
| `titles/route.ts` | GET, POST | List (R7); add a title, returns the `add-title` job (R13) |
| `titles/[kind]/[id]/route.ts` | GET, PATCH, DELETE | Detail with `source`, `override`, `effective`, coverage flags, mark count, golden-set use; patch overrides (`null` resets a field, `{ reset: true }` resets all); delete (R8–R10) |
| `titles/lookup/route.ts` | GET | `?q=` Wikidata search, `?qid=` or `?url=` resolve (R11) |
| `titles/preview/route.ts` | GET | `?qid=` facts and warnings (R12) |
| `jobs/route.ts` | GET, POST | Last 20 jobs; start a job (R14, R15) |
| `jobs/current/route.ts` | GET | Running job or the last finished one, from memory (R16) |
| `jobs/[id]/route.ts` | GET | One job with its log tail |
| `jobs/[id]/cancel/route.ts` | POST | R17 |
| `profiles/route.ts` | GET, POST | List (R19); import into a new profile (R21) |
| `profiles/[id]/route.ts` | PATCH, DELETE | Rename; delete (R20) |
| `profiles/[id]/marks/route.ts` | GET, POST, DELETE | Export download; import into this profile; reset (R20, R21) |
| `profiles/[id]/device/route.ts` | POST | Set this browser's `cm_device` cookie to the profile (R20) |
| `backups/route.ts` | GET, POST | List; create (job) (R22) |
| `backups/[name]/route.ts` | GET, DELETE | Download; delete |
| `backups/[name]/restore/route.ts` | POST | Restore (job) |
| `quality/route.ts` | GET | Stored reports and the current catalog checksum (R23) |

Request bodies are zod schemas in the server modules. Limits: title length 1–300; year 1888 to the current year + 5; runtime 1–1,000 minutes; genres from `GENRE_BUCKETS`; import files at most 5 MB and 100,000 marks; backup names match `^[\w.-]+\.tar\.gz$` and resolve inside `BACKUP_DIR` (no path traversal).

### Marks Export Format

```json
{ "format": "cinematch-profile-marks", "version": 1, "exportedAt": "…", "label": "…",
  "reactions": [{ "filmId": "Q…", "kind": "love", "rating": 9, "createdAt": "…" }],
  "series": [{ "seriesId": "Q…", "seasonsSeen": null, "rating": 8, "markedAt": "…", "updatedAt": "…" }] }
```

The export holds the whole reaction log, so undo and history behave the same after import. Import skips rows identical in `(filmId, kind, rating, createdAt)`, skips unknown titles and counts them, keeps the newer series mark per series, then runs `rebuildTaste`. Request ids are not exported (they point at a log of another install).

### Pages and Components

- `src/app/admin/layout.tsx` (title and the admin tab bar), `src/app/admin/login/page.tsx`, and the guarded group `src/app/admin/(console)/layout.tsx` with `page.tsx` (Overview), `titles/page.tsx`, `add/page.tsx`, `jobs/page.tsx`, `profiles/page.tsx`, `backups/page.tsx`, `quality/page.tsx`.
- `src/components/admin/`: `AdminTabs.tsx`, `admin-client.ts` (fetch wrapper: JSON, error codes, 503 `maintenance` retry), `Overview.tsx`, `TitlesTable.tsx`, `TitleEditor.tsx`, `AddTitle.tsx`, `JobsPanel.tsx`, `JobProgress.tsx` (progress bar, log tail, cancel; also shown as a slim banner on every admin screen while a job runs), `ProfilesTable.tsx`, `BackupsPanel.tsx`, `QualityPanel.tsx`, `ConfirmDialog.tsx` (native `<dialog>`; typing the title is required for delete and restore).
- `src/styles/admin.css`, imported from `src/app/globals.css`: tables, the editor panel and the log tail from tokens in `src/styles/tokens.css` only; both themes; the table becomes a card list below 640 px.
- Icons from `lucide-react` (already a dependency): `Wrench` for the nav entry, and existing patterns for the rest.

### Coverage Definitions (Overview)

Plot text: `film_text.text_quality = 'full'`. Vector: a `film_embedding` row for the current model. Mood axes: a `film_mood` row. Runtime: `runtime_min` not null. Cast: `cardinality(cast_qids) > 0`. Series episodes, seasons and episode runtime: the column is not null. Marks: distinct (profile, film) pairs in `reaction` plus `tv_series_watch` rows. Data folder size: the sum of file sizes under the PGlite folder, cached for 60 s.

---

## Implementation Units

| U-ID | Title | Key files | Depends on |
|---|---|---|---|
| U1 | Schema, migration, env | `src/db/schema.ts`, `drizzle/0003_admin.sql`, `src/config/env.ts`, `src/db/client.ts` | — |
| U2 | Overrides layer in every read path | `src/server/overrides.ts`, `candidates.ts`, `films.ts`, `series.ts`, `search.ts`, `stats.ts`, `src/eval/run.ts` | U1 |
| U3 | Runtime refresh, in-flight count, maintenance gate | `src/server/runtime.ts`, `src/server/api.ts` | U1 |
| U4 | Access control | `src/server/admin/peer.ts`, `access.ts`, `http.ts`, `src/instrumentation.ts`, `status`/`session` routes | U3 |
| U5 | Job runner and catalog job kinds | `src/server/admin/jobs.ts`, `job-kinds.ts`, `src/data/wikidata/refresh.ts`, step options | U3, U4 |
| U6 | Titles and overrides API | `src/server/admin/titles.ts`, `overview.ts`, titles and overview routes | U2, U4 |
| U7 | Backups and restore | `src/server/admin/backups.ts`, `src/db/client.ts`, backups routes | U5 |
| U8 | Add a title | `src/data/wikidata/one-title.ts`, `search.ts`, `src/data/wikipedia/qid.ts`, `src/server/admin/add-title.ts` | U5, U6 |
| U9 | Profiles and marks API | `src/server/admin/profiles.ts`, `marks-io.ts`, profiles routes | U4 |
| U10 | Admin shell, nav entry, login, Overview screen | `src/app/admin/**`, `SiteHeader.tsx`, `admin.css`, `en.ts` | U4, U6 |
| U11 | Titles and Add title screens | `TitlesTable.tsx`, `TitleEditor.tsx`, `AddTitle.tsx` | U8, U10 |
| U12 | Jobs, Profiles and Backups screens | `JobsPanel.tsx`, `JobProgress.tsx`, `ProfilesTable.tsx`, `BackupsPanel.tsx` | U7, U9, U10 |
| U13 | Quality tab; e2e specs and fixtures; README | `quality.ts`, `QualityPanel.tsx`, `e2e/admin-*.spec.ts`, `playwright.config.ts`, `scripts/e2e.sh`, `README.md` | U11, U12 |

Each unit ends with `bash scripts/gate.sh` printing `PASS`, then one checkpoint commit `feat(admin): U<n> <title>`. A resumed run reads `git log --oneline mvp/21-open-source..` and starts at the first unit with no commit.

### U1. Schema, migration, env

- **Goal:** the tables of KTD1, a database handle that can dump, and the new settings.
- **Requirements:** R9, R16, R20 (storage).
- **Files:** `src/db/schema.ts` (`titleOverride`, `adminTitle`, `adminJob`, `profile.label`), `drizzle/0003_admin.sql` and `drizzle/meta/*` (generated), `src/db/client.ts` (`DbHandle` gains `dataDir: string | null` and `dump(): Promise<Blob> | null`; `openDb` accepts `{ loadDataDir }`), `src/config/env.ts` (`ADMIN_TOKEN`, `BACKUP_DIR`, `CINEMATCH_HTTP_FIXTURES`, `ADMIN_TEST_JOBS`), `.env.example`.
- **Approach:** generate the migration; if drizzle-kit cannot express the `((1))` partial unique index, keep the generated file and add the index as a hand-written statement at its end, with a comment naming the reason. `dump` is null for Postgres URLs.
- **Tests:** `src/db/__tests__/admin-schema.test.ts`: the migration applies on `memory:` over a database migrated to 0002 with the fixture catalog, and every fixture row is unchanged (checksum); a second `running` job insert fails; an axis override of 6 fails; an empty genre override fails. `src/config/__tests__/env.test.ts`: a 10-character `ADMIN_TOKEN` is reported as too short.
- **Verification:** gate PASS; `drizzle/0000`–`0002` unchanged.

### U2. Overrides layer in every read path

- **Goal:** hides and edits reach picks, search, onboarding, cards and stats; the evaluation never sees them (KTD2–KTD4).
- **Requirements:** R8, R9, R24.
- **Files:** `src/server/overrides.ts` (new: fragments, `writeOverride`, `resetOverride`), `src/server/candidates.ts` (pg source from the fragments, `not f.hidden` in `candidates()`; `loadCatalog` options), `src/server/films.ts` (`filmViews`, `onboardingFilms`), `src/server/series.ts` (`seriesViews` through `seriesEffective`), `src/server/search.ts` (`TitleRow.hidden`, `loadIndex` from the fragments, `queryIndex` option `includeHidden`, default false), `src/server/api.ts` (`searchTitles` and `handleSearch` leave hidden titles out), `src/server/stats.ts` (effective genres and runtime), `src/eval/run.ts` (`excludeAdded`, `catalogChecksum` in reports).
- **Approach:** the fragments return the same column names as the tables, so the existing SQL keeps its aliases. The memory-backed source loads with `effective: true`.
- **Tests:** `src/server/__tests__/overrides.test.ts`: a hidden film never appears in `candidates()`, onboarding, `/search` or `/films/search`, but `films([id])` returns it; a runtime override of 80 on a 140-minute film lets it pass `maxRuntimeMin: 90`; a genre override changes `genre_buckets` and the primary genre; an axis override changes the axis match and leaves `mood_fits`; reset of one field restores the source value and keeps the others; an override for an unknown id changes nothing. `src/server/__tests__/candidates.test.ts`: with overrides present, the pg source and the memory source return the same candidates for the existing parity queries. `src/eval/__tests__/override-invariance.test.ts`: `loadEvalCatalog` output and `catalogChecksum` are identical before and after writing overrides, a hide and an `admin_title` film. Existing search ranking tests still pass with `hidden: false` rows.
- **Verification:** gate PASS.

### U3. Runtime refresh, in-flight count, maintenance gate

- **Goal:** the runtime can follow catalog changes and be swapped safely (KTD11).
- **Requirements:** R13, R16, R22.
- **Files:** `src/server/runtime.ts` (`catalogVersion` as a getter; `refreshCatalog()`; `invalidateIndex()` with a 500 ms debounce; the handle kept on `shared`; `swapDatabase(fn)` that sets maintenance, waits up to 15 s for in-flight requests to reach zero, runs `fn`, reopens; `openRuntime` marks `running` jobs `interrupted`), `src/server/api.ts` (`route()` counts in-flight requests and answers 503 `maintenance` while the gate is up; new error code `maintenance`).
- **Tests:** `src/server/__tests__/runtime.test.ts`: `refreshCatalog` picks up a new `catalog_version`; the index rebuilds after `invalidateIndex` and finds a newly inserted title; a request started before the gate finishes before `fn` runs; a request during the gate gets 503; a drain timeout cancels the swap and lowers the gate; a `running` job row becomes `interrupted` on open.
- **Verification:** gate PASS.

### U4. Access control

- **Goal:** KTD8–KTD10 and the table in "Access-Control Design".
- **Requirements:** R1–R5.
- **Files:** `src/server/admin/peer.ts`, `src/server/admin/access.ts` (`adminMode(headers, cookie, env)`, `isLocal`, cookie sign and verify, login limiter), `src/server/admin/http.ts` (`adminRoute`, `json`, `fail`), `src/instrumentation.ts` (install before `warmUp`), `src/app/api/admin/status/route.ts`, `src/app/api/admin/session/route.ts`.
- **Tests:** `src/server/admin/__tests__/peer.test.ts`: a real `http.createServer` on 127.0.0.1 sees the tag as the socket address even when the client sends a forged `x-cinematch-peer`. `src/server/admin/__tests__/access.test.ts`: every row of both failure tables (loopback IPv4, IPv6 and mapped forms; LAN peer with `Host: localhost`; forged `X-Forwarded-For`; `Forwarded` present; rebinding host; missing tag; token set and local request without cookie; valid, expired, tampered cookie; cookie after a token change; wrong token five times then 429; short token keeps the admin off); `adminRoute` refuses a `POST` with a foreign or missing `Origin` and a non-JSON body, and answers 404 in `off` mode for every method.
- **Verification:** gate PASS.

### U5. Job runner and catalog job kinds

- **Goal:** KTD5, KTD6 and the "Job Runner Design" table, except `add-title`, `backup`, `restore` and `evaluate` (U7, U8, U13).
- **Requirements:** R14–R18.
- **Files:** `src/server/admin/jobs.ts` (runner, context, flush, cancel), `src/server/admin/job-kinds.ts` (registry: label, params schema, `needsModel`, `changesCatalog`, `run`), `src/data/wikidata/refresh.ts` (new `refreshFacts(db, client, ids, ctx)` in batches over `detailRows`, plus a `sitelinksQuery(qids)` in `src/data/wikidata/queries.ts`), `src/data/wikidata/ingest.ts` (export `detailRows`, `upsertFilms`, `writePeople`, `writeGenres`), `src/data/axes/zero-shot.ts` (`staleOnly` option), `src/data/derive.ts` (centroid delete and insert in one transaction), `src/data/setup.ts` (the step table reused by job kinds, no behaviour change for the CLI), routes `src/app/api/admin/jobs/route.ts`, `jobs/current/route.ts`, `jobs/[id]/route.ts`, `jobs/[id]/cancel/route.ts`.
- **Approach:** every job kind is a thin sequence of existing step functions with the job context's `log`. Catalog-changing kinds take `backupFirst` (default true) and call the U7 backup when it lands; until then the flag is accepted and ignored.
- **Tests:** `src/server/admin/__tests__/jobs.test.ts` with the `sleep` kind: start returns the row; a second start answers `job_running`; progress and the log tail reach the row within 2 s; the tail keeps the last 200 lines; cancel ends `cancelled` at the next log line; a throw ends `failed` with the message and sets `setup_step` to `failed`; `refreshCatalog` runs after a catalog job. `src/server/admin/__tests__/job-kinds.test.ts` on the fixture catalog with recorded WDQS fixtures and the stub embedder: `prune` removes a seeded season item and reports the outside count; `series-refresh` uses a fresh cache folder and removes it on success; `axes-recompute` keeps Haiku rows; `tagCatalog` stale only writes rows for changed films only and leaves the others byte-identical; `facts-refresh` updates a changed runtime and keeps the override on that film; a film checksum test proves `prune` and `series-refresh` leave every film row unchanged. Event loop: a timer scheduled during a 500-text stub embedding run fires within 50 ms.
- **Verification:** gate PASS.

### U6. Titles and overrides API

- **Goal:** the server side of Titles and Overview.
- **Requirements:** R6–R10.
- **Files:** `src/server/admin/titles.ts` (list query over the film and series fragments with filters, sort and paging; `q` resolved through the index with `includeHidden`, then the same query restricted to those ids in relevance order; detail; patch; delete with golden-set check), `src/server/admin/golden-use.ts` (ids referenced by `eval/golden/*.jsonl`, read once and cached), `src/server/admin/overview.ts`, routes `titles/route.ts` (GET), `titles/[kind]/[id]/route.ts`, `overview/route.ts`.
- **Tests:** `src/server/admin/__tests__/titles.test.ts`: each filter alone and combined; sort by each key with stable ties by id; page 2 has the next 50; a search finds a hidden title by name; patch with `null` resets one field; patch with `{ reset: true }` deletes the override row; patch validation (year 1700, runtime 0, unknown genre, axis 6) → 400; delete of a golden-set film → 409 `golden_title`; delete of another film removes its marks and override and invalidates the index. `src/server/admin/__tests__/overview.test.ts`: counts and every coverage percentage on the fixture catalog match direct SQL counts.
- **Verification:** gate PASS.

### U7. Backups and restore

- **Goal:** KTD11 and KTD12.
- **Requirements:** R22.
- **Files:** `src/server/admin/backups.ts` (create, list from sidecars, delete, download stream, restore through `swapDatabase`, rotation of `auto` backups, `pre-restore` folder listing and delete), `src/db/client.ts` (restore helper: rename the live folder to `<dir>.pre-restore-<UTC stamp>`, create the folder from the archive, migrate, close), job kinds `backup` and `restore`, routes `backups/route.ts`, `backups/[name]/route.ts`, `backups/[name]/restore/route.ts`.
- **Approach:** restore order: safety backup (`pre-restore`, unless unticked), gate up, drain, close, rename, load, migrate, reopen, gate down, then write the restore job's final row into the restored database and mark any `running` row copied from the archive as `interrupted`. On any failure after the rename: remove the new folder, rename back, reopen, job `failed`.
- **Tests:** `src/server/admin/__tests__/backups.test.ts` on a temporary PGlite folder under the OS temp directory: backup, change a profile label, restore → the old label is back and the pre-restore folder holds the new one; a failing load (truncated archive) leaves the original folder open with its data; a restored archive from before migration 0003 is migrated; names with `..` or a slash are refused; rotation keeps five `auto` backups; `dump` on a Postgres handle reports "not available". The test logs the peak resident memory of a backup of the fixture folder.
- **Verification:** gate PASS; the measured peak memory and archive size are noted in the commit message body.

### U8. Add a title

- **Goal:** KTD7 for films and series, with live lookup.
- **Requirements:** R11–R13.
- **Files:** `src/data/wikidata/search.ts` (new: `wbsearchentities` client on `https://www.wikidata.org/w/api.php`, the existing User-Agent, one request per second per process), `src/data/wikidata/one-title.ts` (new: `entryQuery(qids)` returning pool-shaped entries, `kindQuery(qids)` using the film classes of `poolQuery` and `SERIES_CLASSES`, `fetchFilmRow`, `fetchSeriesRow`), `src/data/wikidata/series.ts` (export `seriesRow`, `upsertSeries`, `addPeople`, `addGenres`), `src/data/wikipedia/qid.ts` (new: parse an `en.wikipedia.org` or `en.m.wikipedia.org` URL, `pageprops` lookup with redirects), `src/data/wikipedia/text.ts` (`buildText` option `ids`), `src/data/derive.ts` (`placeSignals(db, ids)`: signals over catalog plus the ids, written for the ids only; mood fits from the stored centroids), `src/data/fixture-fetch.ts` (KTD13), `src/server/admin/add-title.ts`, job kind `add-title`, routes `titles/lookup/route.ts`, `titles/preview/route.ts`, `titles/route.ts` (POST).
- **Approach:** facts are fetched with the cache off; the genre closure uses the regular cache. An `admin_title` row is written last, then `invalidateIndex()`.
- **Tests:** `src/data/wikidata/__tests__/one-title.test.ts` with recorded fixtures: a film Q-id yields a row equal to what `detailRows` builds for the same entry; a series Q-id yields the `seriesRow`; a season item is refused; a non-film, non-series item is refused with its class. `src/data/wikipedia/__tests__/qid.test.ts`: desktop, mobile, percent-encoded and redirected URLs; a non-English URL is refused. `src/server/admin/__tests__/add-title.test.ts`: after adding a film with the stub embedder it appears in `/api/v1/search`, has text, vector and axes, and is a candidate; every other film's `film_mood`, `quality_pct` and `pop_pct` and every centroid are unchanged; adding an existing id answers `already_in_catalog`; with the embedder unavailable the film is searchable, not a candidate, and `embed-pending` later makes it one; `fixture-fetch` throws `fixture_missing` for an unknown request.
- **Verification:** gate PASS.

### U9. Profiles and marks API

- **Goal:** R19–R21.
- **Files:** `src/server/admin/profiles.ts` (list with counts, rename, reset: delete reactions, series marks and taste; delete; device cookie through `signProfileId` and `cookieHeader`), `src/server/admin/marks-io.ts` (format schema, export, import merge), routes `profiles/route.ts`, `profiles/[id]/route.ts`, `profiles/[id]/marks/route.ts`, `profiles/[id]/device/route.ts`.
- **Tests:** `src/server/admin/__tests__/profiles.test.ts`: counts match the reaction log's latest marks; rename trims and refuses 61 characters; reset keeps the profile row and empties its marks and taste; delete also removes its request log as `handleProfileDelete` does. `src/server/admin/__tests__/marks-io.test.ts`: export then import into an empty profile gives the same latest marks, ratings, lists and taste; import twice adds nothing; an import with an older mark does not replace a newer local one; unknown ids are skipped and counted; a wrong `format` or `version`, a 6 MB file or 100,001 marks → 400; property test (fast-check): export → import → export is stable apart from `exportedAt`.
- **Verification:** gate PASS.

### U10. Admin shell, nav entry, login, Overview screen

- **Goal:** the frame of every screen and the first screen.
- **Requirements:** R1–R4, R6, R25.
- **Files:** `src/app/admin/layout.tsx`, `src/app/admin/login/page.tsx`, `src/app/admin/(console)/layout.tsx`, `src/app/admin/(console)/page.tsx`, `src/components/admin/AdminTabs.tsx`, `admin-client.ts`, `Overview.tsx`, `JobProgress.tsx` (banner variant), `src/components/SiteHeader.tsx` (entry under `MORE`), `src/styles/admin.css`, `src/app/globals.css`, `src/i18n/en.ts` (`t.admin`, `t.nav.admin`).
- **Tests:** `src/components/__tests__/admin-client.test.ts`: error codes map to messages from `en.ts`; 503 `maintenance` retries with back-off and then reports. `src/i18n/__tests__` existing checks cover the new keys.
- **Verification:** gate PASS.

### U11. Titles and Add title screens

- **Goal:** R7–R13 in the browser.
- **Files:** `src/app/admin/(console)/titles/page.tsx`, `src/app/admin/(console)/add/page.tsx`, `src/components/admin/TitlesTable.tsx` (search field, filter chips, sort select, pager, row badges: hidden, edited, added, missing data), `TitleEditor.tsx` (side panel on desktop, full screen below 640 px; per-field "overridden" marker with the source value and reset; hide switch; delete through `ConfirmDialog`), `AddTitle.tsx` (one input that detects a Q-id or a URL; debounced search at 400 ms; preview card with warnings; add, then the job banner, then a link to the title), `src/i18n/en.ts`.
- **Tests:** `src/components/__tests__/add-title-input.test.ts`: the input classifier for names, Q-ids (`Q42`, `q42`, `wd:Q42`), desktop and mobile Wikipedia URLs.
- **Verification:** gate PASS.

### U12. Jobs, Profiles and Backups screens

- **Goal:** R14–R22 in the browser.
- **Files:** `src/app/admin/(console)/jobs/page.tsx`, `profiles/page.tsx`, `backups/page.tsx`, `src/components/admin/JobsPanel.tsx` (job cards with what each changes, whether it needs the network or the model, "Back up first"; N for grow; history list; "Run again" for interrupted and failed jobs), `JobProgress.tsx` (full variant: phase, progress bar, elapsed, log tail with follow, cancel), `ProfilesTable.tsx` (rename inline, export download, import file picker with a dry-run summary, reset and delete through `ConfirmDialog`, "Use on this device"), `BackupsPanel.tsx` (create, list, download, delete, restore with typed confirmation, the maintenance notice, pre-restore folders), `src/i18n/en.ts`.
- **Tests:** `src/components/__tests__/job-format.test.ts`: elapsed and ETA formatting, progress percentages with zero totals.
- **Verification:** gate PASS.

### U13. Quality tab; e2e specs and fixtures; README

- **Goal:** R23, the written browser specs, and the documentation. Quality is the first cut: if the pull request is too large at this point, drop `quality.ts`, `QualityPanel.tsx`, the `evaluate` kind and `admin-quality.spec.ts`, and list the tab under Deferred in the README.
- **Files:** `src/server/admin/quality.ts` (read `eval/reports/golden.json`, `golden-relevance.json`, `golden-mood.json` when present; current checksum), job kind `evaluate`, `src/app/api/admin/quality/route.ts`, `src/app/admin/(console)/quality/page.tsx`, `src/components/admin/QualityPanel.tsx`, `e2e/admin-*.spec.ts` (list below), `e2e/fixtures/admin-http.json` (recorded Wikidata search, entity and Wikipedia responses for one film and one series), `e2e/tap-targets.spec.ts` (admin routes added), `playwright.config.ts` (a second web server on `PW_PORT + 1` with `ADMIN_TOKEN` and its own folder `data/pglite-e2e-token`; `ADMIN_TEST_JOBS=1` and `CINEMATCH_HTTP_FIXTURES` on both; projects that bind specs to servers), `scripts/e2e.sh` (build both fixture folders, check both ports), `README.md` ("Admin" section: modes, `ADMIN_TOKEN`, the proxy warning, what stays CLI; "Project layout"; environment table).
- **Tests:** `src/server/admin/__tests__/quality.test.ts`: reports are parsed per set with engine minus each baseline; a missing report gives an empty state; a checksum mismatch is flagged; the `evaluate` kind on the fixture catalog with the stub embedder returns one row per system per set and writes nothing to the database (row counts and checksum unchanged).
- **Verification:** gate PASS. The specs are written and type-checked by the gate; they run once in the final browser pass.

---

## Playwright Specs (written in U13, run once at the end)

| Spec | Server | Checks |
|---|---|---|
| `e2e/admin-access.spec.ts` | local | The "Admin" entry is under More; `/admin` opens Overview; an API `POST` with `Origin: https://evil.example` → 403; `/admin/login` redirects to `/admin`. |
| `e2e/admin-token.spec.ts` | token | No "Admin" entry; `/admin` → login; a wrong token shows the error; the right token opens Overview and the entry appears; log out hides it again; an API call without the cookie → 401. |
| `e2e/admin-overview.spec.ts` | local | Counts equal the fixture catalog; every coverage figure is a percentage; the page renders in light and dark themes with no horizontal scroll at 390 px. |
| `e2e/admin-titles.spec.ts` | local | Search by name, filter by kind and "missing axes", sort and page; edit a film's runtime → "overridden" marker with the source value; hide it → gone from `/search` and from picks; reset to source → back; delete a non-golden film after typing its title; a golden film shows "hide instead". |
| `e2e/admin-add-title.spec.ts` | local | Search Wikidata (fixture), open the preview, add the film → job banner → done → found in `/search`; paste a Wikipedia URL for the series → preview shows kind "series" → add → found in `/search`. |
| `e2e/admin-jobs.spec.ts` | local | Start a 20 s `sleep` job → progress and log tail grow; reload mid-run → the same job and log; a second start is refused with its name; cancel → "cancelled"; "prune" runs to "done" with its summary. |
| `e2e/admin-profiles.spec.ts` | local | After onboarding marks the profile is listed with counts; rename; export downloads JSON; reset → zero marks; import the file → counts return; "Use on this device" switches `/history`; delete removes the row. |
| `e2e/admin-backups.spec.ts` | local | Create a backup → listed with size; rename a profile; restore the backup → maintenance notice → the old name is back; the pre-restore folder is listed and can be deleted. |
| `e2e/admin-quality.spec.ts` | local | With no report: the empty state and the run button; run → result rows for engine and both baselines per set. |
| `e2e/tap-targets.spec.ts` (changed) | local | Every control on each admin screen is at least 44 px. |

---

## Verification Contract

| Check | Command | Applies to |
|---|---|---|
| Quiet gate (secrets, PII, types, lint, unit tests) | `bash scripts/gate.sh`, which must print `PASS` | every unit |
| Engine unchanged | `bash scripts/gate.sh --full` on a copy of a full catalog with no override, hide or added title: golden-set scores and coverage equal the base branch's | end, once |
| Browser specs | `bash scripts/e2e.sh` (ports `PW_PORT` and `PW_PORT + 1`) | end, once |
| Server stays responsive | On a full-catalog copy served by `npm run start` with its own `PORT`, `NEXT_DIST_DIR` and `DATABASE_URL`: during `axes-recompute` and an `embed-pending` run over 500 cleared vectors, 20 `/api/v1/search` calls p95 ≤ 300 ms and 5 `/api/v1/recommend` calls ≤ 3 s each, from `curl -w '%{time_total}'` | end, once |
| Backup cost | Peak resident memory and wall time of a backup and a restore on the full-catalog copy | end, once |

**Data rule.** Development, tests and measurements never open or copy the data folder a running server holds (`data/pglite`). Unit tests use `memory:` and temporary folders. Measurements use a separate copy made with the server stopped, or a fresh `npm run setup` into a new folder. Network calls in tests are fixtures (KTD13).

**Proof each unit returns:** the `PASS` line, the new and changed test names, and for U5 and U7 the measured numbers named in the unit.

---

## Definition of Done

Screen by screen, on the e2e fixture server and on a full-catalog copy:

- **Access:** on loopback the entry shows and every screen opens with no setup; from another machine on the LAN, `/admin` and `/api/admin/overview` answer 404; with `ADMIN_TOKEN` set, both need the login, also on loopback.
- **Overview:** every figure in R6 is present and matches `npm run db:count` and direct SQL counts.
- **Titles:** search, every filter, every sort and paging work; an edit shows its source value and survives a `facts-refresh` job; a hide removes the title from picks, onboarding and public search; reset restores the source; delete asks first and refuses golden titles.
- **Add title:** a film added by name is in search and in picks within one job; a series added by URL is in search; nothing else in the catalog changed (checksum of the other rows).
- **Jobs:** each kind in the table starts, shows progress and a log tail, survives a reload, refuses a second start, can be cancelled, and shows "interrupted" after a server restart.
- **Profiles:** rename, reset, delete, export, import and "Use on this device" work; export → import round-trips.
- **Backups:** create, list, download, delete and restore work; a failed restore leaves the previous data open.
- **Quality** (unless cut): stored scores per set against both baselines, the checksum notice, and a read-only run.
- **Global:** the golden-set scores are unchanged with no admin data present; all copy is in `src/i18n/en.ts`; both themes; 44 px targets; no new runtime dependency in `package.json`; no abandoned-attempt code, unused exports or commented-out code in the diff.

---

## Risks and Decisions

| # | Risk (ranked) | Decision taken |
|---|---|---|
| 1 | The local check is bypassed and a stranger edits or deletes data. | The peer comes from the socket, `Host` and forwarding headers are checked, every gap fails closed, `ADMIN_TOKEN` overrides everything, and the README names the proxy limit (KTD8, KTD9). U4 tests every row of the failure table. |
| 2 | In-process work stalls the live app (PGlite on the main thread, CPU embedding, a whole-catalog read). | One job at a time, bounded statements, a yield between batches, a measured latency budget (R18) and a split read if one query holds the loop over 2 s (KTD6). |
| 3 | A restore loses or corrupts data. | A safety backup first, rename instead of delete, a rollback path, a drained gate, and tests on temporary folders including a truncated archive (KTD11, U7). |
| 4 | Overrides leak into the evaluation, or pg and memory sources drift apart. | The evaluation reads raw tables and excludes added titles; an invariance test and a parity test with overrides (KTD4, U2). |
| 5 | `dumpDataDir` holds a 400+ MB folder in memory. | Measure in U7; above twice the folder size, switch to `CHECKPOINT` plus a folder copy behind the gate (KTD12). |
| 6 | A Next.js upgrade changes how request headers reach route handlers, so peer tagging stops working. | It fails closed (admin off), and the e2e access spec catches it. |
| 7 | Live Wikidata search hits rate limits or the Wikimedia User-Agent policy. | The existing User-Agent, one request per second, a 400 ms debounce, and errors shown in the UI (U8). |
| 8 | Catalog jobs change scores and the change looks like a regression. | Each report carries its catalog checksum; the Quality tab and the job card say which jobs change the evaluated catalog. |
| 9 | Delete removes profiles' marks. | The confirmation names the count; golden titles cannot be deleted; hide is offered first (KD5). |
| 10 | drizzle-kit cannot generate the expression index. | A hand-written statement at the end of the generated migration (U1). |
| 11 | The pull request grows past a reviewable size. | Cut order: the Quality tab, then "Use on this device", then the `embed-pending` kind (the model-off path of R13 then shows "run the CLI embed step"). |
| 12 | A grow job tags new films only, so the axes of old films are not re-quantiled as a full `npm run setup` would. | Accepted: stable axes for marked films matter more; "Recompute mood axes" re-tags everything on request. |

---

## Sources

- `.docs/solutions/database-issues/pglite-single-connection-per-data-folder-2026-11-16.md` — one client per folder; why jobs run in-process.
- `.docs/solutions/build-errors/next-build-overwrites-served-build-folder-2026-11-25.md` — separate `NEXT_DIST_DIR` for any build beside a running server.
- `.docs/solutions/logic-errors/title-search-without-a-database-extension-2026-11-25.md` — the index reused for admin search.
- `.docs/solutions/best-practices/add-a-new-title-kind-without-moving-scores-2026-11-25.md` — the checksum test pattern reused in U2, U5 and U8.
- `.docs/solutions/integration-issues/response-cache-key-must-not-depend-on-local-state-2026-11-25.md` — refresh jobs use a fresh cache folder instead of a different request.
- `.docs/solutions/best-practices/golden-set-discipline-2026-11-16.md` — why golden titles cannot be deleted.

---

## Deviations

- Backups (KTD12): `dumpDataDir('gzip')` on the full catalog (442 MB folder) took 9.0 s and grew resident memory by 1.5 GB, above twice the folder size. The fallback is used: `CHECKPOINT`, then a synchronous folder copy behind the maintenance gate (1.0 s, no memory growth). A backup is a folder `<BACKUP_DIR>/<name>` plus `<name>.json`; names match `^[\w.-]+$` (not `.tar.gz`). The download streams a `.tar.gz` made by the system `tar`. `DbHandle.dump` and `openDb({ loadDataDir })` were dropped.
- Restore: the renamed live folder (`<folder>.pre-restore-<stamp>`) is the safety copy; no separate `pre-restore` backup kind.
- Index refresh (U3): `invalidateIndex()` marks the index stale and the next search rebuilds it, so many changes in a row cost one rebuild; no 500 ms timer.
- Event-loop test (U5): asserts that timers run between embedding batches (fails without the yield), not a 50 ms wall-clock bound, which a loaded test machine breaks.
- Not built in this run: the `series-refresh` unit test with recorded WDQS fixtures (the kind was smoke-tested against Wikidata instead); `catalogChecksum` is computed but no Quality code reads it yet.
- Vitest `hookTimeout` raised to 60 s: opening an in-memory PGlite took over 10 s at machine load 30.

## API as built

All routes are under `/api/admin`, `runtime = 'nodejs'`, `dynamic = 'force-dynamic'`, and go through `adminRoute` in `src/server/admin/http.ts` unless noted.

Common rules:
- Admin off (no `ADMIN_TOKEN` and the request is not local, or local mode is not allowed: a production server without `ADMIN_LOCAL=1`; or an `ADMIN_TOKEN` under 24 characters): every route answers `404` with a plain `Not Found` body.
- Any method with `Sec-Fetch-Site: cross-site`: `403 cross_origin`, `/status` included. A request without the header is not refused by this rule.
- Token mode without a valid `cm_admin` cookie: `401 unauthorized`.
- `POST`, `PATCH`, `DELETE`: `Origin` must equal the server's own origin (`403 cross_origin`) and `content-type` must be `application/json` (`415 unsupported_media_type`), also when there is no body (send `{}`).
- While a restore swaps the database: `503 maintenance` with `retry-after: 5` (except `jobs/current`).
- Errors: `{ "error": { "code": string, "message": string, ...extra } }`. Codes: `invalid_json`, `invalid_request` (with `issues: [{ path, message }]`), `unauthorized`, `cross_origin`, `unsupported_media_type`, `too_many_attempts`, `not_found`, `job_running` (with `running: <kind>`), `golden_title` (with `golden: string[]`), `not_available`, `model_unavailable`, `maintenance`, `server_error`.

| Method | Path | Request | Response | Errors |
|---|---|---|---|---|
| GET | `/status` (cross-site rule only) | — | `{ available: false }` or `{ available: true, mode: 'local' \| 'token' }` | — |
| POST | `/session` (token mode only, else 404) | `{ token }` | `200 { ok: true }` + `Set-Cookie: cm_admin=…; HttpOnly; SameSite=Strict` | 400, 401 wrong token, 403, 415, 429 after 5 failures a minute per peer |
| DELETE | `/session` | `{}` | `{ ok: true }`, cookie cleared | 403, 404, 415 |
| GET | `/overview` | — | `Overview`: `{ counts: { films, series, profiles, marks }, catalogVersion, model, coverage: { films: { plot, vector, axes, runtime, cast }, series: { episodes, seasons, episodeRuntime } }` (percent, one decimal)`, admin: { hidden, edited, added }, dataBytes \| null, lastJob: JobView \| null }` | — |
| GET | `/titles?q=&kind=film\|series&hidden=&missingPlot=&missingAxes=&edited=&added=&sort=relevance\|title\|year\|popularity\|edited&page=` (flags `true`/`false`) | — | `{ total, page, pageSize: 50, rows: TitleRowView[] }`; row: `{ kind, id, title, year, runtimeMin, genres, popularity, hidden, edited, added, hasPlot, hasAxes, hasVector, editedAt }` (the three `has*` are null for a series) | 400 |
| GET | `/titles/<kind>/<id>` | — | `TitleDetail`: `{ kind, id, source, override \| null, effective, coverage, added, marks, golden: string[] }`; `source`/`effective`: `{ title, year, runtimeMin, genres, tone?, pace?, intensity?, complexity? }` (axes for films, null without a mood row); `effective.hidden`; `override` fields null when not overridden, plus `hidden`, `updatedAt`; `coverage` film `{ plot, vector, axes, runtime, cast }`, series `{ episodes, seasons, episodeRuntime, cast }` | 400, 404 |
| PATCH | `/titles/<kind>/<id>` | `{ reset: true }`, or any of `{ title, year, runtimeMin, genres, tone, pace, intensity, complexity }` (value sets, `null` resets that field) and `hidden: boolean` | the new `TitleDetail` | 400 (limits: title 1–300, year 1888 to now + 5, runtime 1–1,000, genres from `GENRE_BUCKETS`, axes 1–5; axes on a series or a film with no mood row), 404 |
| DELETE | `/titles/<kind>/<id>` | `{}` | `{ deleted: true, marks }` | 404, 409 `golden_title` (offer hide) |
| GET | `/titles/lookup?q=` or `?qid=` or `?url=` (exactly one; `url` an English Wikipedia URL, desktop or mobile) | — | `{ results: [{ id, label, description \| null }] }`: Wikidata name search (live, at most one request a second per process); `qid`/`url` give that one item or `[]` | 400, 502 `lookup_failed` |
| GET | `/titles/preview?qid=` | — | `TitlePreview`: `{ id, kind: 'film' \| 'series' \| 'season' \| 'other', title, description, year, runtimeMin, seasons, episodes, episodeRuntimeMin, genres (buckets), people (directors then cast, names), article (URL \| null), classLabels, warnings, addable }`; warnings `already_in_catalog`, `season_item`, `not_a_title`, `no_article`, `no_facts` block the add (`addable: false`), `runtime_outside_window` (outside 60–300 min) only warns | 400, 502 `lookup_failed` |
| POST | `/titles` | `{ qid, input: 'search' \| 'qid' \| 'wikipedia_url' }` | `202 { job }` (kind `add-title`); the job result is `{ kind, id, title, embedded: boolean \| null }` (`embedded: false` = stored and searchable, joins the picks after `embed-pending`; null for a series) | 400, 409 `already_in_catalog` (with `kind`), 409 `job_running` |
| GET | `/jobs` | — | `{ kinds: [{ kind, label, needsModel, network, changesCatalog }], jobs: JobView[] }` (last 20, newest first) | — |
| POST | `/jobs` | `{ kind, params? }`; kinds: `prune`, `series-refresh`, `facts-refresh`, `axes-recompute`, `embed-pending` (params `{ backupFirst?: boolean = true }`), `grow` (`{ n: 1–2000, backupFirst? }`), `backup` (`{}`), `restore` (`{ name }`), `sleep` with `ADMIN_TEST_JOBS=1` (`{ seconds?: 0–600, fail?: boolean }`) | `202 { job: JobView }` | 400, 409 `job_running`, 409 `model_unavailable` |
| GET | `/jobs/current` (`adminMemoryRoute`: no gate, served during a restore) | — | `{ job: JobView \| null }`: the running job, else the last one finished in this process | — |
| GET | `/jobs/<id>` | — | `{ job: JobView }` | 404 |
| POST | `/jobs/<id>/cancel` | `{}` | `202 { cancelling: true }` | 409 not running |
| GET | `/backups` | — | `{ backups: [{ name, kind: 'manual' \| 'auto', createdAt, catalogVersion, counts: { films, series, profiles }, bytes }], preRestore: [{ name, createdAt, bytes }] }` (newest first) | 409 `not_available` on Postgres |
| POST | `/backups` | `{}` | `202 { job }` (kind `backup`) | 409 |
| GET | `/backups/<name>` | — | `application/gzip` download `<name>.tar.gz` | 400, 404 |
| DELETE | `/backups/<name>` | `{}` | `{ deleted: true }`; a `<folder>.pre-restore-<stamp>` name deletes that kept folder | 400, 404 |
| POST | `/backups/<name>/restore` | `{}` | `202 { job }` (kind `restore`); the job result is `{ restored, kept }` | 400, 404, 409 |


| GET | `/profiles` | — | `{ profiles: [{ id, label: string \| null, createdAt, lastSeenAt, filmMarks, ratings, seriesMarks }] }`; film counts and ratings use the latest reaction per film | — |
| POST | `/profiles` | Marks export JSON (format below); at most 5 MB and 100,000 total film and series marks | `201 { profileId, imported, skipped, unknown }`; creates a profile with the file's label | 400 `invalid_json`, `invalid_request` |
| PATCH | `/profiles/<id>` | `{ label }` (trimmed, 1–60 characters) | `{ profile: { id, label, createdAt, lastSeenAt } }` | 400 `invalid_json`, `invalid_request`, 404 `not_found` |
| DELETE | `/profiles/<id>` | `{}` | `{ deleted: true }`; deletes marks, taste and the request log | 400 `invalid_request`, 404 `not_found` |
| GET | `/profiles/<id>/marks` | — | JSON attachment `cinematch-profile-<id>.json`: `{ format: 'cinematch-profile-marks', version: 1, exportedAt, label, reactions: [{ filmId, kind, rating, createdAt }], series: [{ seriesId, seasonsSeen, rating, markedAt, updatedAt }] }` | 400 `invalid_request`, 404 `not_found` |
| POST | `/profiles/<id>/marks` | Marks export JSON; same limits as `POST /profiles` | `{ profileId, imported, skipped, unknown }`; merges the whole log, keeps newer series marks and rebuilds taste; does not rename the target | 400 `invalid_json`, `invalid_request`, 404 `not_found` |
| DELETE | `/profiles/<id>/marks` | `{}` | `{ reset: true }`; deletes film reactions, series marks and taste, keeps the profile and request log | 400 `invalid_request`, 404 `not_found` |
| POST | `/profiles/<id>/device` | `{}` | `{ profileId }` + signed `Set-Cookie: cm_device=…; Path=/; Max-Age=34560000; HttpOnly; SameSite=Lax` | 400 `invalid_request`, 404 `not_found` |

Marks import counts are row counts: `imported` counts inserted film events and inserted/updated series marks; `skipped` counts duplicate film events and series marks no newer than the stored mark; `unknown` counts rows whose title is absent. UTC timestamps retain up to six fractional digits. Equal-time film events retain their input order; an imported event follows existing events at the same time. Equal-time series marks keep the stored value. All imports are transactional.

`JobView`: `{ id, kind, label, params, status: 'running' | 'done' | 'failed' | 'cancelled' | 'interrupted', progress: { phase, done, total \| null } | null, log: string[] (last 200), result, error: string | null, createdAt, startedAt, finishedAt }`.

**Polling contract.** Poll `GET /jobs/current` every 1.5 s while `job.status === 'running'`, every 10 s otherwise. The in-memory record is the source while a job runs; the database row is flushed at most every 2 s and at the end, so `GET /jobs` and `GET /jobs/<id>` can lag the log by up to 2 s. After a server restart `jobs/current` is null until a job runs; `GET /jobs` shows the cut-off job as `interrupted` ("Run again" = `POST /jobs` with the same `kind` and `params`). During a restore every other admin call answers 503 `maintenance`: retry with back-off until `jobs/current` shows the restore `done` or `failed`. A catalog job with `backupFirst` logs `backup: <name>` first.

**Client helper.** None was written; `src/components/admin/admin-client.ts` (planned for the screens) should send `credentials: 'same-origin'`, `content-type: application/json` and a JSON body (`{}` when empty) on every mutation, map `error.code` to messages in `en.ts`, and retry 503 `maintenance`.

**Add a title.** The `add-title` job fetches facts with the Wikidata cache off (genre closures and labels from the regular cache), stores the film or series, adds missing people and genres, then for a film: lead and plot from Wikipedia, a vector, mood axes from the catalog quintiles and signals and mood fits against the stored catalog, all written for that film only. A refused item (season, not a title, no article) fails the job with a message; a failure after the film row was written removes it. `CINEMATCH_HTTP_FIXTURES=<file>` (`src/data/fixture-fetch.ts`) answers every admin network request from recorded `{ method, url, bodyHash, status, body }` entries and throws `fixture_missing` for any other.

## UI as built

Pages (all under `src/app/admin/`, dynamic, `robots: noindex`):

| Path | File | Notes |
|---|---|---|
| `/admin/login` | `login/page.tsx` → `AdminLogin` | 404 when the admin is off; redirects to `/admin` when already allowed (local mode, or a valid cookie) |
| `/admin` | `(console)/page.tsx` → `Overview` | |
| `/admin/titles` | `(console)/titles/page.tsx` → `TitlesScreen` | `?q=<text>&open=<film\|series>:<Q-id>` opens a title in the editor |
| `/admin/add` | `(console)/add/page.tsx` → `AddTitle` | |

`(console)/layout.tsx` is the guard (`pageAccess()` in `src/server/admin/page-access.ts`, the same rules as `adminRoute`): off → `notFound()`, token mode without a valid cookie → `redirect('/admin/login')`, else `AdminShell`. A new screen is a `(console)/<name>/page.tsx` that renders one client component, plus an entry in `ADMIN_TABS`.

Reusable pieces in `src/components/admin/`:

- `admin-client.ts`: `admin.get/post/patch/del(path, body?)` against `/api/admin<path>`; mutations always send JSON (`{}` when empty) with `credentials: 'same-origin'`; 503 `maintenance` retried after 1, 2, 4, 8 s; failures throw `AdminApiError { status, code, extra }`. `errorMessage(err)` gives the `t.admin.errors[code]` text. `query({...})` builds a query string from set values only. `rememberAdminAvailable(bool)` updates the nav entry after login or logout.
- `hooks.ts`: `useAdminData<T>(path | null)` → `{ data, error, loading, reload, setData }` (refetches when `path` changes; `setData` takes a mutation's answer); `useCurrentJob()` → the running or last job from one shared poller (1.5 s while running, 10 s otherwise); `refreshJob()` polls at once after a start or cancel; `useDebounced(value, ms)`.
- `AdminShell.tsx`: `ADMIN_TABS` (add `{ href, label, Icon }` per new screen), the running-job strip on every screen, log out in token mode.
- `ui.tsx`: `AdminHeader({ title, lead, actions })` for every screen title; `LoadingState`, `ErrorState({ error, onRetry })`, `EmptyState({ Icon, title, text, action })`; `Pill({ tone: quiet|accent|danger|ok })`, `JobStatusPill({ status })`; `Field({ label, help, error, aside, children: (id) => control })`; `Switch({ checked, onChange, label, help })`; `MeterRow({ label, value })` for a labelled percent bar inside `ul.bar-list.admin-meters`.
- `DataTable.tsx`: `DataTable({ caption, columns: Column<T>[], rows, rowKey, onOpen?, openLabel?, selectedKey?, busy? })` — own scroll box, sticky header, the first column is the row name (a button with `onOpen`), cards below 640 px (`numeric` right-aligns, `wideOnly` hides a column on phones); `Pager({ page, pageSize, total, onPage })`.
- `ConfirmDialog.tsx`: native `<dialog>`; `requireText` keeps the confirm button off until that text is typed (use it for delete and restore); `busy`, `error` props.
- `JobProgress.tsx`: `JobProgress({ job, showLog?, showResult? })` — status pill, progress bar (indeterminate without a total), finished time and plain result values, log tail kept scrolled to the end, cancel while running; `JobBanner({ job })` is the strip the shell shows.
- Notices: the app's `Toast` with `toastOf({ text, tone? })` (see `TitleEditor.tsx`).
- `add-title-input.ts`: `classifyAddInput(text)` (name, Q-id, URL) and `inputSource()`.

Styles: `src/styles/admin.css` (imported last in `globals.css`), tokens only, both themes; class prefix `admin-`. Reused app classes: `panel`, `stat-tiles`/`stat-tile`, `bar-list`, `progress-bar`, `state`, `button` (`-ghost`, `-small`, `-danger`), `text-input`, `search-input`, `select`, `field-label`, `help`, `note`, `note-error`, `eyebrow`, `section-title`.

Strings: `t.admin.*` in `src/i18n/en.ts` (`t.admin.errors`, `t.admin.job`, `t.admin.overview`, `t.admin.titles`, `t.admin.editor`, `t.admin.add`, `t.admin.login`), `t.nav.admin`, `t.meta.adminTitle`. `t.admin.tabs` already names Jobs, Profiles and Backups.

Nav entry: `SiteHeader` adds Admin under "More" (and in line on a desktop) when `GET /api/admin/status` answers `available: true`; asked once per tab session from the client and kept in `sessionStorage` (`cm-admin-available`), so public pages stay static.

For U12 (Jobs, Profiles, Backups):
- Each screen: `AdminHeader`, then `useAdminData` for the list, `DataTable` for the rows (profiles, backups, job history), `ErrorState`/`EmptyState`/`LoadingState` for the three states; add the three `ADMIN_TABS` entries (the labels exist in `t.admin.tabs`).
- Jobs: start with `admin.post('/jobs', { kind, params })` then `refreshJob()`; show the running job with `JobProgress` from `useCurrentJob()`; history from `GET /jobs`; "Run again" posts the same `kind` and `params`; a 409 `job_running` / `model_unavailable` message comes from `errorMessage`.
- Backups and profiles: delete, restore and reset through `ConfirmDialog` with `requireText`; downloads are plain links to the GET routes; rename through `Field` + `admin.patch`; feedback through `Toast`.


### U12 — Jobs, Profiles and Backups

| Path | File | Notes |
|---|---|---|
| `/admin/jobs` | `(console)/jobs/page.tsx` → `JobsPanel` | Six catalog job cards; default-on backup option; grow count 1–2,000; network/model/catalog-change badges; current job, history details and failed/interrupted reruns with original params |
| `/admin/profiles` | `(console)/profiles/page.tsx` → `ProfilesTable` | Counts and dates; inline rename; typed reset/delete; marks download; local file preview, destination picker (existing/new), import result counts; device cookie switch |
| `/admin/backups` | `(console)/backups/page.tsx` → `BackupsPanel` | Create/download/delete/typed restore; size, date, kind and catalog version; kept pre-restore folders and typed deletion; maintenance waiting state and automatic retries |

- All three tabs added to `ADMIN_TABS`. Screens reuse `AdminHeader`, `DataTable`, states, `Field`, `Switch`, `ConfirmDialog`, `Toast`, `admin` and the shared job poller. Mutations stay disabled during submission; job starts also stay disabled while a job runs.
- `JobProgress`: elapsed time, estimated remaining time, optional log following (including when the capped 200-line tail changes), clamped percentages and indeterminate zero totals; cancel still posts `/jobs/<id>/cancel`. `job-format.ts` contains duration/progress/ETA and grow validation helpers.
- `ProfilesTable`: imports use `POST /profiles` for a new profile or `POST /profiles/<id>/marks` for an existing profile. The dry-run preview reads only the file locally: envelope, byte/row limits and counts. It does not claim merge results; individual mark validation, duplicate detection, unknown-title counts and transactional merging remain on the server. Exports use the plain GET download link. Rename/reset/delete/device use their documented PATCH/DELETE/POST routes.
- `BackupsPanel`: creates through `POST /backups`; restore through `POST /backups/<name>/restore`; deletes backups and kept folders through `DELETE /backups/<name>`; downloads use the plain GET link. Uses `jobs/current` through maintenance and reloads lists on job transitions. `useAdminData` now retries reads again after 5 seconds if the client's 1/2/4/8-second maintenance retries are exhausted; unmount clears the retry timer.
- Strings: `t.admin.jobs`, `t.admin.profiles`, `t.admin.backups`, plus timing/follow labels under `t.admin.job`. Styles: `admin-management`, `admin-job-cards`, `admin-actions`, `admin-import`, `admin-inline-form`; token colours, 44 px controls and existing narrow-screen table cards.
- Tests: 6 job formatter/option tests and 5 local import preview tests. The U12 screens were not checked in a browser when they were built; the Playwright specs cover them.
