---
title: Public API and MCP Server - Plan
type: feat
date: 2026-12-24
origin: .docs/brainstorms/2026-12-22-fresh-films-and-gamification.md
artifact_contract: ce-unified-plan/v1
product_contract_source: legacy-requirements
execution: code
---

# Public API and MCP Server - Plan

## Goal Capsule

- **Objective:** a developer gets film picks, each with its reason, inside their own application or assistant, and the person who runs CineMatch gives away none of their own data.
- **Means:** a stateless HTTP surface on its own path (KTD1) over a shared ranking core (KTD3), cut off from the local profile (KTD2), and a thin stdio MCP server that calls it (KTD11).
- **Authority:** the origin file for R28 to R38, "Refinements of the origin" where this plan narrows them, this file for method.
- **Shape:** two pull requests, six units. PR A (`feat/public-api`): U1 to U3. PR B (`feat/mcp-server`): U4 to U6. One review at the end of each.
- **Stop conditions:** a public answer that depends on a profile table; a film outside the band in any public field; a changed engine snapshot or evaluation number; a TMDB value in a public answer.
- **Finish:** two green pull requests with the reviews done. The merge and the rollout wait for an explicit instruction.

## Product Contract

### Summary

The ranking engine is the main thing of the product. Today only the app's own screens can use it. This plan opens it in two forms: five stateless operations under `/api/public/v1/`, and an MCP server with five tools that return the same answers.

### Problem Frame

The routes under `/api/v1/` are made for the screens. Almost all of them read a cookie and create a profile row for a caller without one. A developer who calls them leaves rows behind, cannot send a taste, and gets fields that only the screens can use.

### Decisions already taken

These are closed. A unit does not reopen them.

- The public API is stateless: the taste comes in the request, and no stored profile is read or written.
- The limit is 60 requests per minute per caller. There are no API keys: a key needs an account, and the product has none.
- The MCP server runs over standard input and output, with the tools `recommend`, `search_films`, `similar_films`, `film_facts`, `fresh_films`.
- The app API under `/api/v1/` stays as it is, bound to the profile and to the same origin.
- No LLM at request time.
- The year of birth, the About-you answers, the ratings, the lists and the request log of the local profile are out of reach of the public surface.

### Requirements

The text of each requirement and its acceptance is in the origin. This plan carries all of these.

| Concern | Requirements | Units |
|---|---|---|
| Stateless calls, no stored trace | R29, AE8 | U1, U2, U6 |
| Film facts and the fresh list as calls | R31 | U2, U6 |
| Other origins, limit per address | R30, R32 | U3 |
| Description, contract test, growth rule | R28, R33 | U4 |
| Licences and attribution | R34, R38 (API part) | U2, U4 |
| MCP server | R35, R36, R37 | U5, U6 |

### Refinements of the origin

- R28 and R33 say `api/v1`. The described and frozen surface is `/api/public/v1/` (KTD1). `/api/v1/` keeps no promise to outside callers.
- R29 asks for the same picks as a cookie profile with the same ratings. This holds for `ageBand: "adult"` against a profile with no year of birth and no About-you answers. With no band, the safe default of KTD8 applies.
- R30 says "open to other origins". This holds when the operator sets `PUBLIC_API=open`. The default answers this machine only (KTD6).
- R32 counts per caller. The count is per observed address or IPv6 /64, per process: people behind one address share it, and a restart clears it (KTD7).
- R36 asks for equal answers. This holds for the same input, the same day and the same catalogue.
- R37 asks that the documented command starts on a fresh clone with no key. It needs the app running beside it (KTD11).

### Acceptance Examples

- AE-a. Given a local profile with ratings, a year of birth and a watchlist, when the same public request runs before and after those rows exist, then the two answers are byte-identical.
- AE-b. Given no `ageBand`, when a caller asks for a horror mood, then no pick is rated NC-17, no unrated pick is a horror film, no pick is an untagged film of the last two years, and the answer says `"audience": {"ageBand": "16_17", "assumed": true}`.
- AE-c. Given 60 calls in one minute from one address, when the 61st arrives, then it answers 429 `rate_limited` with `Retry-After`, and a call from another address answers 200.
- AE-d. Given a web page on another site and the default settings, when it calls the API in the owner's browser, then it gets 403 and no engine work runs.
- AE-e. Given the app is not running, when an MCP client calls `recommend`, then the tool result has `isError: true` and says how to start the app.
- AE-f. Given a film that the band keeps out, when a caller searches its title, asks for its facts by id, or uses it as the seed of `similar` with that band, then no answer names it, and a direct lookup answers the same 404 as an unknown id.

### Scope Boundaries

**In scope:** the six operations of "API shapes", access modes, the limiter, cost caps, the OpenAPI description, the MCP server, README and CHANGELOG.

**Deferred:** API keys, a hosted instance, a remote MCP endpoint, a developer page inside the app, series in the public API, publishing the MCP server as a separate npm package.

**Out of scope:** any change to a ranking weight, to `/api/v1/` answers, or to a screen.

## Planning Contract

### Key Technical Decisions

**KTD1. The public surface has its own path, `/api/public/v1/`, and its own handlers in `src/server/public/`.** A cookie-bound handler and a stateless one never share a branch, so no flag can turn one into the other. Rejected: a `taste` field on `/api/v1/recommend`. One missed branch would create a row or read the cookie, and R33 would freeze fields that the screens still change.

**KTD2. The public path cannot reach the local profile, by construction and by test.** Five layers hold it:

1. The handlers receive a `PublicRuntime` with bound catalogue functions only. It has no `db`, `llm`, `answered` or `cookieSecret` property.
2. An ESLint `no-restricted-imports` block for `src/server/public/**`, `src/app/api/public/**` and `src/server/recommend-core.ts` bans `src/server/api.ts`, `src/server/recommend-service.ts`, `src/server/profile.ts`, `src/server/themes.ts`, `src/server/films.ts`, `src/server/admin/**`, the session, reaction, About-you, stats and series-watch modules, and the names of the profile tables in the schema. U3 allows two files of `admin/` by name: `access.ts` and `peer.ts`. A lint rule sees direct imports only, so a test walks the value imports (not `import type`) from each public route and fails on the same list. The walk stops at one file: `src/server/runtime.ts` loads the profile readers for the start, and only `src/server/public/runtime.ts` may import it.
3. All public operations answer on a database whose profile tables are dropped. This is the strongest proof that no read exists.
4. A test records every request-time SQL text with its parameters and fails when one names a profile table. The SQL of the start is recorded apart.
5. A test dumps the full content of every profile table before and after, and compares answers across two installs with different profiles (AE-a). Row counts are not enough: the session code updates `last_seen_at`, and that changes no count.

One side channel needs its own fix. The app keeps similarity scales in a shared cache, and it fills that cache at start with the films the stored profiles like. A public caller could time a request and learn which films are liked. The public path therefore has its own source and its own cache, for the text lookup and for the ranking. With pgvector it never falls back to the shared source, also not after a refresh. The public cache keeps the scales of films only. The scales of a text and of a taste vector live for one request, so one caller cannot time what another one typed. There is no shared response cache, and every answer has `Cache-Control: no-store`.

Logs are part of the separation. A failed query prints its parameters, and the present `route()` logs the raw error. The public path logs the operation, the status and the error class, and nothing else.

- *Claim:* no public answer, request-time SQL text, public cache entry or log line depends on a profile table, and no public call changes one.
- *Evidence:* `likedFilmIds` and `warmScales` fill `scaleCache` from stored profiles; `createPgSource(db, cache)` takes any cache; every other input of the ranking comes from the request or the catalogue.
- *What would prove it wrong:* a module reached from `src/server/public/` that reads a profile table; a second shared cache whose content depends on a profile; an engine input with a default taken from stored rows.
- *Accepted remainder:* the separation is logical, not constant in time. The database has one connection, and the work at start grows with the number of liked films, so a caller can notice load. A shared service runs on its own catalogue-only install, never on a personal folder.

**KTD3. One ranking core, two callers.** `recommendForProfile` splits into a core and a wrapper. The core takes the body, an engine profile, the day and its dependencies, and returns picks, card lines and `understood`. The wrapper loads the profile, marks the watchlist, runs the optional LLM and writes the log. The public path calls the core with a profile that `buildProfile` makes from the request: `loved` is a love reaction, `disliked` a dislike, `seen` a seen film without a rating. `unreadText` reads the database today; it takes a bound word lookup instead, so the core needs no `db`. `buildProfile` is pure but shares a file with the profile readers, so it moves to its own module. The watchlist marks, the replay map and both LLM hooks stay in the wrapper. Rejected: a second ranking path for the public API. It would drift, and R29 asks for equal picks.

**KTD4. The public film id is the Wikidata QID.** It is already `film.id`, it is stable, it has no licence duty, and callers can join it with other open data. A caller finds it with the search operation. Rejected: an internal number (it means nothing outside), a TMDB or IMDb id (a licence or a mapping table that we do not own).

**KTD5. The response carries only what a stranger can use, and `v1` only grows.** A field that is missing can be added later. A field that is present can never leave. "Left out on purpose" lists the omissions.

**KTD6. `PUBLIC_API` is `off`, `local` or `open`, and the default is `local`.**

- `local` answers only when `isLocal` passes: a signed loopback peer, a loopback `Host`, no foreign forwarding header. A missing stamp is refused. The MCP server works with no setup, and a neighbour on the same network gets nothing.
- A web page in the owner's browser is also a loopback caller. So `local` also refuses `Sec-Fetch-Site: cross-site` and any `Origin` that is not a loopback origin. An allowed loopback origin is echoed in `Access-Control-Allow-Origin`.
- `open` answers any address and sends `Access-Control-Allow-Origin: *`. It is anonymous access, not a login. `off` closes this surface only. No mode ever sends `Access-Control-Allow-Credentials`.
- An echoed origin comes with `Vary: Origin`. `OPTIONS` names the methods and headers it allows. An allowed caller gets the CORS headers on error answers too, and `Access-Control-Expose-Headers: Retry-After`, because a browser hides that header otherwise.
- `open` needs an explicit `PUBLIC_API_TRUST_PROXY`, `0` or `1`. Without it the server stops at start with a message that names both values.
- An unknown value stops the server at start, as the other settings do.

`local` is no barrier behind a proxy or a tunnel on the same machine: a plain proxy sends a loopback `Host` and no forwarding header. README and `.env.example` say: before any proxy or tunnel stands in front of the port, set `off`, or `open` on purpose.

Rejected: `open` by default (the server listens on every interface, so an install would publish itself); `off` by default (the MCP server would need a setting before its first answer, for no gain in safety); keys issued in Admin (a closed decision, above).

**KTD7. The limiter lives in the process, per address and in total.** A sliding window of 60 seconds per address, held on `globalThis` because route bundles do not share modules.

- *Address:* the signed socket peer in one canonical form. `::ffff:a.b.c.d` becomes the IPv4 address first; without that step all IPv4 callers fall into one /64. Any other IPv6 address counts by its /64.
- *Behind a proxy:* `PUBLIC_API_TRUST_PROXY=1` takes the last `X-Forwarded-For` entry, which the operator's own proxy wrote. A peer that is not loopback then gets 403, so nobody goes past the proxy. A missing or invalid entry counts for the shared loopback address, which can only be stricter.
- *Total:* `PUBLIC_API_TOTAL_PER_MIN` (default 600) bounds the admitted calls of all addresses together. Over it, the answer is 503 `busy` with `Retry-After`.
- *Memory:* only an admitted call opens a window, and an ended window is dropped. So the map never holds more addresses than the total, and no live window is thrown away.

Rejected: a map that drops its oldest address (a caller with many addresses would erase the windows of others); a fixed window (it lets 120 calls pass around the edge); an outside store (a new service); 403 for a missing proxy entry (it would lock out the MCP server on the same machine).

**KTD8. With no age band the rule of `16_17` applies, in every operation.** The API cannot know who reads the answer. `ageBand` maps to the rules the engine already has:

| `ageBand` | Engine rule |
|---|---|
| `under_10` | `kids: true` (the With-kids rule) |
| `10_12` | `childAge: 10` |
| `13_15` | `teenAge: 13` |
| `16_17` | `teenAge: 16` |
| `adult` | none |
| absent | the rule of `16_17`, reported as `16_17` with `assumed: true` |

A named band from `10_12` up uses its lowest age. `under_10` is the app's With-kids rule, which can admit a PG film. The band filters and never ranks. It must not become an invented year of birth, because a viewer also triggers the era boost and private reasons. So the engine profile takes an optional `suitability`, and `buildFilters` takes `rule = profile.suitability ?? minorRule(profile.viewer)` with `kids: rule.kids || requestCompany(request, profile.stated) === 'kids'`. Today `kids` comes from the company alone, so without the second part `under_10` would filter nothing. Rejected: no rule by default (an anonymous caller would get NC-17 films); the child rule by default (it empties most moods). The default is cheap to change before the first `open` instance and a break of `v1` after it.

*One predicate for every field.* `PublicRuntime.admitted(band, day)` gives the ids that are visible, have an embedding and pass the rule in `suitabilitySql`. One catalogue query fills it per band; it stays until the catalogue or the day changes. The search filters with it before its limit. The facts, the seed by id or title, `alternatives`, `didYouMean`, a seed named in the text, and `onlyIds` use it too. With the company `kids`, a film must also be in the set of `under_10`. A direct lookup outside the set answers 404 `unknown_film` with one fixed message: "No such film, or not for this age band." A film named in the text that is outside the set gives `unclear: true` and no title.

*The untagged gap.* The engine's rule for a fresh film reads the `fresh` lane, not the date. A new film that came in through the main build or Admin has no lane, so an untagged one can pass. `Suitability` gets an optional `untaggedBefore` day that only the public path sets, to the start of the two-year window. Under any band, and with the company `kids`, an untagged film released on or after that day is out. A film known only by its year counts with the last day of that year. Without the field, the app, its input hash and its snapshots stay as they are.

*Taste ids are not filtered by band.* The caller sent them, and a reason may name them. They must be visible and embedded.

Bands are declared by the caller, and an estimated age is an estimate. The documentation says that this is no parental control. Rejected: the band on picks only (search and facts would show what the picks keep out).

**KTD9. One slot, small scans and rest time bound the cost of a request.** The database runs in the process, and a scan blocks every screen. A loved film that is not cached costs about 0.1 s: 30 rated films took 2,932 ms without a cache and 165 ms with one.

- The order of checks is: access, limit, body size, schema, slot, maintenance gate, engine. The queue stands outside the gate, because the gate waits only 15 s for running calls before a restore. A call reads the gate again when its turn comes.
- One public engine or embedding call runs at a time. Four wait, for at most 10 s. The next one gets 503 `busy` with `Retry-After: 5`.
- In `open` mode one address has at most one call that runs and one that waits, so one caller cannot fill the queue. `local` has no such rule: one person's assistant may send several calls at once.
- Search and film facts have a second slot: 2 run, 20 wait for at most 5 s. A search reads every title on the main thread; a local one took between 0.02 s and 0.33 s.
- The public cache measures at most 5 references per query, and rests after each query as long as the query took. The candidate query, the mood fill and the text rules have no such rest. So the slot stays closed after a call until the rests are as long as the work. Over time, public engine calls then take at most half of the database.
- The public cache keeps at most 20,000 entries, about 6 MB.
- A body must arrive within 5 s. A call may work for 10 s. The deadline and a caller that hung up are checked between queries. The slot is free only when the last query has really ended.
- After a failed model load, the public path does not try again for 60 s. Today each call would try.
- Limits on connections, processor time and memory of the process belong to the proxy or the host. The app does not claim them.
- Both slots live on `globalThis`, as the limiter does.

Rejected: a worker thread for the public path (one process may open the folder, and one connection serves it).

**KTD10. The OpenAPI document is generated from the zod schemas that validate the calls.** `npm run openapi` writes `docs/openapi/public-v1.json`, and the app serves the same document. A unit test fails when the committed file is stale. Rejected: a hand-written file (it drifts, and the test would need a second description of the truth).

**KTD11. The MCP server is a client of the local HTTP API. It never opens the data folder.** It lives in `mcp/`, starts with `npm run --silent mcp`, and reads its base URL from `CINEMATCH_URL` (default `http://localhost:4310`).

- *Claim:* the thin client is the only form that keeps the one-process rule and gives equal answers (R36) at no extra cost.
- *Evidence:* a PGlite folder takes one process, and an MCP client starts a server process per session, often several at once. An engine in the MCP process would fail while the app runs, or would need its own copy of the catalogue and the model in memory. Each tool maps to one HTTP call with the same input, so R36 holds on the same day and the same catalogue.
- *What would prove it wrong:* a common need to use the tools with no app running; a supported way for two processes to read one folder; a tool that needs data the HTTP API must not serve.
- *Price:* one app must run. AE-e covers the case when it does not.
- *Where it works:* `localhost` is the machine or container of the MCP process. A bridge in another container or on another machine cannot reach the app this way, and a changed URL does not pass the `local` check. It needs the same network namespace, or a published `open` instance with HTTPS. A host that runs only remote MCP servers cannot start this one.
- *What it sends:* taste and text never go over plain `http` to an address that is not loopback.

**KTD12. The MCP server uses the version 2 SDK.** `@modelcontextprotocol/server` 2.6.0 at an exact version, and `@modelcontextprotocol/client` 2.6.0 for tests only. It serves protocol revision 2026-07-28 and the older handshake from one server factory, and it takes the zod 4 schemas the repository already has. Rejected: `@modelcontextprotocol/sdk` 1.32.3 (version 1 gets fixes only, and only for a limited time); a hand-written JSON-RPC loop (two protocol eras to maintain).

**KTD13. Licences travel with the data.** Every answer has an `attribution` string. Wikidata facts and the project's tags are CC0; the credit to Wikidata is a courtesy. The article lead is CC BY-SA 4.0, so it appears in one place only, the film facts. It carries the credit "English Wikipedia contributors", the licence with its URL, the article link, the link of the stored revision when there is one, and the note "cleaned and shortened". The README says what a caller who shows it must keep: the credit, the notice, the changes, and the same licence for an adapted text. The excerpt comes from `lead_excerpt` only and is null without it. `description` is no substitute, because the fixture and an admin edit store project text there. Each answer is built from an explicit list of fields. Plot texts and the embedding text are never returned. No TMDB value is served: the public film query does not join `tmdb_display`, and it leaves out `film.tmdb_id`.

### High-Level Technical Design

```mermaid
flowchart LR
  A[MCP client] -- stdio --> M[mcp/server.ts]
  D[Developer's application] -- HTTP --> P
  M -- HTTP, one call per tool --> P
  subgraph app[CineMatch process]
    P["/api/public/v1/*"] --> G[access, limits, size, schema, slots, gate]
    G --> H[src/server/public handlers]
    H --> R[PublicRuntime: catalogue functions, own film cache, admitted ids]
    R --> C[recommend core]
    S["/api/v1/* for the screens"] --> W[profile wrapper: cookie, log, lists]
    W --> C
    C --> E[src/engine]
  end
  R --> K[(catalogue tables)]
  W --> K
  W --> L[(profile tables)]
```

There is no arrow from the public side to the profile tables. KTD2 guards that gap.

### API shapes

All bodies are JSON. Request objects are strict: an unknown field answers 400, so a year of birth cannot be sent by mistake. Response objects are open in the description, so a new field is not a break.

**Operations**

| Operation | Input | Output |
|---|---|---|
| `POST /api/public/v1/recommend` | `mood?`, `text?`, `maxRuntimeMin?`, `company?`, `years?`, `released?`, `ageBand?`, `taste?`, `exclude?`, `k?` | `items: Pick[]`, `understood`, common fields |
| `POST /api/public/v1/similar` | `film` (QID or title), `modifiers?`, `ageBand?`, `taste?`, `exclude?`, `k?` | `seed: Film`, `alternatives: Film[]`, `items: Pick[]`, common fields |
| `GET /api/public/v1/films/search?q=&limit=&ageBand=` | `q`, `limit?`, `ageBand?` | `items: Film[]`, common fields |
| `GET /api/public/v1/films/{id}?ageBand=` | QID, `ageBand?` | `film: FilmFacts`, common fields |
| `POST /api/public/v1/fresh` | `cinemaRelease?` (U6), `mood?`, `ageBand?`, `taste?`, `exclude?`, `k?` | `items: Pick[]`, `window: {from, to}`, common fields |
| `GET /api/public/v1/openapi.json` | none | the description |

**Common fields:** `engineVersion`, `catalogVersion`, `attribution`, `audience: {ageBand, assumed}`. The three ranking operations add `ignoredIds`: taste ids that are unknown, hidden or not embedded. They are no error, because the catalogue changes, and the answer does not say which case applies. `catalogVersion` names the data build. A title edit in Admin does not change it.

**Input limits**

| Field | Limit |
|---|---|
| Body | 16 KB, counted while it streams |
| `text` | 1 to 300 characters |
| `q`, `film` | 2 to 100 characters (the title search reads nothing shorter) |
| `mood` | one of the mood ids of the app |
| `maxRuntimeMin` | 30 to 400; the smaller of the field and the text wins |
| `years` | `{from, to}`, whole years, `from` not after `to` |
| `released` | `{from, to}`, days as `YYYY-MM-DD`, both included; a film known only by its year is outside every range |
| `company` | `solo`, `couple`, `kids` |
| `modifiers` | at most 4 of `lighter`, `darker`, `shorter`, `faster`, `newer` |
| `taste.loved`, `taste.disliked` | at most 20 QIDs each |
| `taste.seen` | at most 200 QIDs |
| `exclude` | at most 100 QIDs |
| `k` | 1 to 10, default 5 |
| `limit` | 1 to 30, default 20 |

A QID in two taste lists answers 400. An explicit `years` or `released` wins over the text. For the company the stricter value wins: when the field or the text says kids, the With-kids rule applies; otherwise the field wins over the text. An empty `recommend` body is valid and gives general picks.

**Shapes**

```text
Film       { id, title, year, releaseDate, runtimeMin, genres[], fresh, minAge, wikipediaUrl }
Pick       Film + { reason, reasons[] }
FilmFacts  Film + { directors[], cast[], moods[], axes: { tone, pace, intensity, complexity } | null,
                    excerpt: { text, source, credit, licence, licenceUrl, url, revisionUrl | null, changes } | null }
minAge     { value, basis: "rating" | "estimate" } | null     null = unknown, treat as not checked
understood { mood?, company?, maxRuntimeMin?, genres?, withoutGenres?, years?, released?,
             person?: { id, name, role }, series?: { id, title }, didYouMean?: { phrase, id, title, year },
             moodFill?: { fit, moods[] }, dropped?: string[], unclear? }
error      { error: { code, message, issues? } }
```

- `reason` is the line of the card. `reasons` holds the other sentences in the engine's order.
- `minAge.value` is the higher of the age from the rating and the age from the tag.
- `year`, `releaseDate` and `runtimeMin` can be null.
- `similar` with a title takes the best match of the search as `seed`. `alternatives` holds up to 4 other matches, so a caller can correct a remake.
- `moodFill` says that a children's rule left fewer than five films for the mood: `fit` picks fit it, the rest fit the close `moods`.
- The band holds for every film in an answer: `items`, `seed`, `alternatives`, `didYouMean` and the facts (KTD8). A caller sends the same `ageBand` on every call.
- A hidden film, and a film without an embedding, answer as an unknown film everywhere, also as a taste id or a seed.

**Paging:** `recommend`, `similar` and `fresh` go on by sending the shown ids in `exclude`. This ends when `exclude` holds 100 ids. Search has a limit and no next page.

**Errors:** the envelope that `/api/v1/` already uses.

| Status | Code | When |
|---|---|---|
| 400 | `invalid_json`, `invalid_request` | the body does not parse or does not fit; `issues` names the fields |
| 403 | `forbidden` | `PUBLIC_API` does not allow this caller; the message names the setting |
| 404 | `unknown_film` | no such film, or not for this age band; one fixed message for both |
| 408 | `request_timeout` | the body did not arrive within 5 s |
| 413 | `body_too_large` | over 16 KB |
| 415 | `unsupported_media_type` | a POST that is not `application/json` |
| 429 | `rate_limited` | over the limit, with `Retry-After` |
| 503 | `busy`, `maintenance` | a slot, the queue, the work deadline or the total limit; a restore; both with `Retry-After` |
| 503 | `model_unavailable` | typed text needs the model, a mood does not; a fixed message, because the loader's own message can hold a file path |
| 500 | `server_error` | a fixed message; the server log gets the operation and the error class only |

**Left out on purpose**

| Field | Why |
|---|---|
| `requestId` | it would promise a log, and there is none |
| `onList` | it is the local watchlist |
| `score`, `weights` | they change with every tuning, and a caller would build on them |
| `whyKey`, `whyTitle`, `taken`, axis targets in `understood` | screen mechanics |
| critic score and awards | not needed for the first version; can be added |
| every TMDB field, also the TMDB id | licence (KTD13) |
| plot texts, embeddings | licence and size |

### MCP tools

Each tool sends its input to one operation and returns that JSON as `structuredContent`. All five carry `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`. Field notes come from `.describe()` on the shared schemas.

| Tool | Operation | Description for the model |
|---|---|---|
| `recommend` | `POST recommend` | "Pick films for a mood or a typed wish. Use it when the person wants something to watch. Give `mood` or `text`. Add film ids the person loved or disliked in `taste` for better picks; get ids from `search_films`. Send the same `ageBand` on every call. Each pick has a `reason` you can show as it is. Without `ageBand`, picks are limited to films suitable for `16_17`; send `adult` only when the person is an adult." |
| `search_films` | `GET films/search` | "Find films by title, also with a spelling mistake. Returns ids that the other tools take. It does not search by mood or topic; use `recommend` for that. Without `ageBand`, films not suitable for `16_17` are left out." |
| `similar_films` | `POST similar` | "Pick films like one film. `film` is an id or a title. Check `seed` in the answer: it is the film that was used. When it is the wrong one, call again with an id from `alternatives`. `ageBand` works as in `recommend`." |
| `film_facts` | `GET films/{id}` | "Facts about one film by id: release, runtime, genres, directors, cast, moods, minimum age and a short excerpt. When you show the excerpt, show its credit, link, licence link and changes. `ageBand` works as in `recommend`." |
| `fresh_films` | `POST fresh` | "Pick films released in the last two years, optionally for a mood. Use it when the person asks for something new." |

A failed call returns `isError: true` with one text: what happened and what to do next.

| Cause | Text says |
|---|---|
| no connection | start the app and keep it running with `npm run start`, or set `CINEMATCH_URL` |
| 403 | the operator sets `PUBLIC_API` |
| 404 `unknown_film` | find the id with `search_films`, or check `ageBand` |
| 429, 503 `busy`, 503 `maintenance` | wait the seconds of `Retry-After` |
| no answer in 30 s | the app is busy; try again later |
| another 5xx | the app failed; its log has the error class |
| a 404 without our envelope, no JSON, or a body that does not fit the schema | `CINEMATCH_URL` points at another service or another version |
| 503 `model_unavailable` | use `mood` instead of `text`, or run `npm run model:fetch` |
| 400 | the field names and messages of `issues` |

### Assumptions

- The work starts from `main` after the open redesign branch is merged. That branch changes screens and not `recommendForProfile`. U1 checks this first and reports a difference.
- The route `GET /api/v1/fresh` does not exist today. The plan "New releases" (`2026-12-24-new-releases-plan.md`) adds it with the service `releaseList` in `src/server/releases.ts`. U6 works with or without it.
- Separate work on one extra fresh pick also changes `src/server/recommend-service.ts`. U1 and that work do not run at the same time. If it lands first, its extra fresh pick stays in the app wrapper and out of the public answer.
- The fixture catalogue has no film of the last two years. Tests of the fresh list set the clock to 2024-06-01, where the window holds exactly one fixture film, "Perfect Days".
- The SDK behaves as its documentation of 2026-12-24 says. U5 is the first unit that runs it.

### Sequencing

```mermaid
flowchart LR
  U1 --> U2 --> U3 --> U4 --> U5 --> U6
  F["Plan 'New releases' (optional)"] -.-> U6
```

U1 answers this machine only, with a fixed check. Nothing can be opened to others before U3 brings the limiter, the origin rules and the cost caps.

## Implementation Units

Each unit ends with one commit on its branch (U1 with two) and `PASS` from `bash scripts/gate.sh`.

### PR A: `feat/public-api`

Waits on: the redesign branch in `main`.

### U1. Stateless recommend core

- **Goal:** `POST /api/public/v1/recommend` answers a request from this machine with no trace in the database.
- **Requirements:** R29, AE8, AE-a, AE-b, AE-f (text). KTD1, KTD2, KTD3, KTD5, KTD8.
- **Dependencies:** none.
- **Files:**
  - Add this plan as `.docs/plans/2026-12-24-public-api-mcp-plan.md`.
  - Add `src/server/recommend-core.ts`, `src/server/build-profile.ts`, `src/server/public/runtime.ts`, `src/server/public/schemas.ts`, `src/server/public/respond.ts`, `src/server/public/films.ts`, `src/server/public/recommend.ts`, `src/server/route.ts`, `src/app/api/public/v1/recommend/route.ts`.
  - Change `src/server/recommend-service.ts`, `src/server/profile.ts`, `src/server/parse-text.ts`, `src/server/scale-cache.ts`, `src/server/candidates.ts` (`suitabilitySql`), `src/server/api.ts`, `src/engine/filters.ts`, `src/engine/age.ts`, the `RecommendProfile` type in `src/engine/types.ts`, `eslint.config.mjs`.
  - Tests: `src/server/public/__tests__/recommend.test.ts`, `src/server/public/__tests__/separation.test.ts`, a case in the tests of `src/engine/filters.ts`.
- **Approach:**
  1. Move the ranking part of `recommendForProfile` into the core with no change in behaviour. Its dependencies are `source`, `catalogVersion`, `embedder`, `searchIndex`, `films(ids)` (the fields the card lines read), `knowsWord(words)` for `unreadText`, and an optional text parser that the wrapper fills with the LLM. Move `buildProfile` out of `src/server/profile.ts`. Run the existing tests and commit this step alone before going on.
  2. The core builds `understood`. The wrapper adds the parts that come from the stored answers. The public handler maps the rest to the public shape.
  3. The core input takes optional `years` and `released`, which replace the parsed values after `withReleaseBound`, and the company rule of "Input limits". The app wrapper sends neither, so its answers do not change.
  4. Add `suitability` with `untaggedBefore` to the engine profile, and the `kids` line of KTD8. Both the SQL rule and `passesFilters` read `untaggedBefore`.
  5. Move `route()` with its maintenance gate and its 500 answer from `src/server/api.ts` to `src/server/route.ts`, which imports no profile module. It takes the runtime getter and the log function as parameters, so it does not import `src/server/runtime.ts`, and the public path passes the safe log of KTD2. The fixed `model_unavailable` message is for the public path only.
  6. Build `PublicRuntime` from the shared runtime: bound functions, `admitted(band, day)`, an own `createPgSource` with an own scale cache that keeps film references only. Text and taste scales are kept for one request, because `unreadText` and the ranking measure the same text. With the memory backend, read the shared source through a getter; it has no cache. With pgvector, never read it. Keep one `PublicRuntime` per `Runtime` in a `WeakMap` on `globalThis`, and read `catalogVersion` through a getter. A restore replaces the runtime. A refresh replaces the version and clears the admitted ids.
  7. `schemas.ts` imports zod and constant lists only, so `mcp/` can use it later. Make response objects loose: a plain zod object is closed in a generated output schema, and R33 needs it open.
  8. The public film query reads the effective film columns with the hidden flag and does not call `filmViews`.
  9. Taste ids go through `admitted("adult", day)` before any vector is built. `candidates.ts` resolves hidden films on purpose, so the check must come first.
  10. The route checks `isLocal` and answers 403 otherwise. U3 replaces this check.
- **Patterns to follow:** `src/server/__tests__/api.test.ts` for a runtime over the fixture; the TMDB block in `eslint.config.mjs`.
- **Test scenarios:**
  - 100 calls, one with ten loved ids: all answer 200 (after U3 the test moves the limiter's clock); the full content of `profile`, `reaction`, `profile_taste`, `recommendation_log` and `tv_series_watch` is the same before and after; no answer has `set-cookie`.
  - The profile tables are dropped: a mood call, a text call and a call with taste answer 200, with pgvector and with the memory backend.
  - The import graph of the public route reaches no module of the ban list, and only `src/server/public/runtime.ts` imports `src/server/runtime.ts`.
  - The app's replay map holds 20 entries: its keys, values and order are the same after public calls.
  - A valid, an invalid and an absent profile cookie give the same answer.
  - AE-a, with two installs that differ in ratings, year of birth, About-you answers, watchlist and series watches. The cases: picks, an empty result, a 400, a typed text, and both again after `refreshCatalog`.
  - The recorded SQL and its parameters of a mood call and of a text call name no profile table.
  - Marker words in the text, the ids, the cookie and a thrown engine error appear in no captured `console` call.
  - `warmScales` runs for a planted profile: the public cache still has size 0. The list of measured references of a public call is the same with the app cache cold and warm. A public call leaves the app cache's size and order as they were.
  - The same text sent twice is measured in both calls; the same loved film is measured once.
  - Parity: `ageBand: "adult"` with 3 loved, 2 disliked and 2 seen films gives the ids and reason lines of a cookie profile with the same reactions.
  - Each band and the default on a planted R film, an NC-17 film, an unrated horror film, and an untagged new film in the `fresh` lane and in no lane; `company: "kids"` with `adult` keeps the untagged film out.
  - `untaggedBefore`: one day before, the day itself, a year-only film, a future date and a tagged film; without the field the input hash and the picks are unchanged.
  - A text that names a film outside the band, exactly and with one wrong letter: no field of the answer holds its title.
  - A hidden film and an unknown id in `taste` give the same answer, apart from the echoed id in `ignoredIds`.
  - Engine: `suitability.kids` with company `solo` and with no company keeps out a planted R film.
  - `company: "kids"` with a text for a date night keeps out the planted R film; `company: "solo"` with a text that names children does too.
  - Explicit `years` and `released` win over a decade in the text.
  - A failing embedder whose error holds a path: 503 `model_unavailable` without that path.
  - A second `Runtime` gets its own `PublicRuntime`; after a title edit and `refreshCatalog` the answer shows the edit; after a planted newer build it has the new `catalogVersion`.
  - Engine, with one fixed set of candidates: a film that passes with and without `suitability` has the same `score`. The test makes no claim about the final order, because the filter changes the pool that the variety rule works on.
  - `birthYear` in the body answers 400. The same id in two taste lists answers 400. An unknown id comes back in `ignoredIds`.
  - A runtime with an LLM stub: the stub gets no call.
  - A caller with no peer stamp, and one with a LAN address, get 403.
- **Verification:** the gate prints `PASS`; no engine snapshot changed; the public import of `src/server/session.ts` in a scratch file makes `eslint` fail.
- **Next unit needs:** `PublicRuntime` with `admitted`, the `Film` and `Pick` schemas, the error helper.

**Deviations of U1 from this plan:**

| Planned | Built | Reason |
|---|---|---|
| The import rule allows `admin/access.ts` in U3 | `admin/access.ts` and `admin/peer.ts` are allowed now | The fixed check for this machine needs them |
| No separate file for the route wrapper | `src/server/public/route.ts` | The app wrapper prints the error message; the public one prints its class only |
| `wikipediaUrl` stays in `films.ts` | `src/server/wikipedia-url.ts` | `films.ts` reads profiles, so the public code cannot import it |
| `releaseDate` is the stored day | Null when only the year is known | The stored day is then a placeholder, 1 January |
| `untaggedBefore` for a film with a date or a year | A film with neither counts as new | Its age is unknown, so the safe side holds |
| `Runtime` unchanged | `sourceInMemory` and `revision` | The public runtime must know the backend and when the catalogue changed |
| `understood.dropped` always | Left out when the text names a known film outside the band | The answer must not repeat that title |
| `unclear` for a film outside the band that the text names | Also for its other title, for a title that holds a year or a "new" of the text, and for a person with no film in the band; `understood` then holds only the fields of the request | Genres, dates and a company could come from the title |
| A text is known by any film of the catalogue | In the public API only a film of the band makes a text known, by its words or by its meaning | A hidden film or a film outside the band showed through `unclear` |

### U2. Search, similar films and film facts

- **Goal:** a caller can find an id, get films like it, and read its facts with the licences.
- **Requirements:** R29, R31, R34, AE-f. KTD4, KTD8, KTD13.
- **Dependencies:** U1.
- **Files:**
  - Add `src/server/public/search.ts`, `src/server/public/similar.ts`, `src/server/public/facts.ts`, and the routes `films/search`, `films/[id]` and `similar` under `src/app/api/public/v1/`.
  - Change `src/server/public/films.ts`, `src/server/public/schemas.ts`, `src/server/search.ts` (an optional id filter for `queryIndex`, applied before the limit).
  - Tests: `src/server/public/__tests__/films.test.ts`; more cases in `separation.test.ts`.
- **Approach:** search calls `queryIndex` of `src/server/search.ts` with `embeddedOnly: true`, and with the ids of `admitted(band, day)`, so series, hidden films, films without an embedding and films outside the band stay out before the limit counts. It does not use the handlers of `src/server/api.ts`, which add profile state. `similar` calls the core with a `seed`. The excerpt is `lead_excerpt`, cut at a sentence end at 300 characters, with the fields of KTD13. The revision link uses `wp_revid`. The fixture stores no lead, so the tests plant one.
- **Test scenarios:**
  - Search finds "Paddington"; a query with one wrong letter finds it too; 101 characters, 1 character and an empty `q` answer 400; `limit=31` answers 400.
  - AE-f by title and by id, for `under_10`, `13_15` and the default; `limit=1` still gives an allowed film when the best match is outside the band.
  - The 404 of an unknown id, a hidden film and a film outside the band are byte-identical.
  - The excerpt has every field of KTD13; without a stored revision `revisionUrl` is null; a film with a `description` and no lead has `excerpt: null`.
  - Facts of one fixture film match every field of R31 against the fixture row.
  - `Q1` and a hidden film answer 404 `unknown_film`; `abc` answers 400.
  - `similar` by id and by title give the same picks; the seed is never in `items`; a title with two matches fills `alternatives`; an unknown title answers 404.
  - `minAge`: rating only, tag only, both (the higher wins), none (null).
  - Marked values in `tmdb_display` (id, poster, votes) and in `film.tmdb_id`: no public answer contains one, nor `tmdb` or `image.tmdb.org`.
  - Marked plot and embedding texts do not appear in any answer.
  - The separation tests of U1 (dropped tables, content, SQL, logs, import graph) cover the three new operations.
- **Verification:** the gate prints `PASS`; four operations answer on the fixture.
- **Next unit needs:** the list of routes, for one shared wrapper.

**Deviations of U2 from this plan:**

| Planned | Built | Reason |
|---|---|---|
| Changes only in the named files | `src/server/public/rank.ts` | `recommend` and `similar` share the taste, the band and the picks |
| The excerpt is cut in the public code | `src/data/wikipedia/sentences.ts`, taken out of `text.ts` | One sentence splitter; `text.ts` loads the import code |
| The modifiers stay in `request-parts.ts` | `src/engine/modifiers.ts` | The schemas import only zod and constant lists |
| An excerpt for every stored lead | None without an article title | The credit needs the link to the article |
| One attribution text | With an excerpt it also names Wikipedia and CC BY-SA 4.0 | "CC0" alone would be wrong for that answer |

### U3. Access, limit and cost

- **Goal:** the surface is safe to open, and one caller cannot stop the app.
- **Requirements:** R30, R32, AE-c, AE-d. KTD6, KTD7, KTD9.
- **Dependencies:** U1, U2.
- **Files:**
  - Add `src/server/public/access.ts`, `src/server/public/limiter.ts`, `src/server/public/slot.ts`, `src/server/public/route.ts`.
  - Change the four route files (one wrapper and `OPTIONS`), `src/server/public/runtime.ts` (chunks, rest, deadline, model cooldown), `src/config/env.ts`, `.env.example`, `src/server/public/respond.ts`.
  - Tests: `access.test.ts`, `limiter.test.ts`, `slot.test.ts` in `src/server/public/__tests__/`.
- **Approach:** one `publicRoute(handler)` wrapper runs the checks in the order of KTD9 around the existing `route()`; the slots stand outside its gate. Settings: `PUBLIC_API`, `PUBLIC_API_RATE_PER_MIN` (default 60, 1 to 10,000), `PUBLIC_API_TOTAL_PER_MIN` (default 600, 1 to 100,000), `PUBLIC_API_TRUST_PROXY` (`0` or `1`, required with `open`). One slot class serves both slots. The limiter and the slots take a clock and a sleep function, so no test waits. A preflight does not count against the limit. Every other admitted call counts, also one with a refused body.
- **Patterns to follow:** `src/server/admin/access.ts` and `src/server/admin/peer.ts`.
- **Test scenarios:**
  - Limiter: 60 pass, the 61st answers 429 with a `Retry-After` that is right for the oldest call; one second after that time one call passes; 60 calls at second 59 and one at second 61 answer 429; two addresses do not share; two addresses of one /64 share; `::ffff:192.0.2.1` and `192.0.2.1` share, and `::ffff:192.0.2.2` does not.
  - Total: with 600 admitted calls from many addresses the next one answers 503 `busy`, also from a new address; refused calls do not grow the map; after 60 s the map is empty; no live window is lost.
  - A forged `X-Forwarded-For` or `x-cinematch-peer` does not change the counted address; with the proxy setting and a loopback peer the last entry counts and the first does not; with the proxy setting and another peer the answer is 403; a missing or invalid entry counts for the loopback address.
  - `open` without `PUBLIC_API_TRUST_PROXY` stops the server at start.
  - `off`: every operation 403. `local`: loopback 200; LAN peer, missing stamp, foreign `Host`, foreign `Origin` and `Sec-Fetch-Site: cross-site` each 403; `Origin: http://localhost:3000` 200 with that origin echoed. `open`: LAN peer 200 with `*`.
  - An echoed origin has `Vary: Origin`; a 429 to an allowed origin has the CORS headers and exposes `Retry-After`; `OPTIONS` names the methods and headers.
  - No mode sends `Access-Control-Allow-Credentials`; `/api/v1/profile` sends no CORS header in any mode.
  - A body of 16 KB plus one byte answers 413, with a true, a false and an absent `Content-Length`. A `text/plain` POST answers 415. A body that stops halfway answers 408 after 5 s of the set clock. In all cases the engine stub gets no call.
  - Slot: 1 runs, 4 wait, the 6th answers 503 `busy`; a wait over 10 s answers 503; a handler that throws frees the slot; a caller that hangs up while it waits leaves the queue; two route modules loaded apart share the slots and the limiter.
  - Fairness: in `open`, the third call of one address at once answers 503 while another address still gets a place; in `local`, five calls at once are served.
  - Search slot: 2 run, 20 wait, the 23rd answers 503; an engine call that runs does not block a search.
  - Deadline and hang-up during the work: no further query starts, and the slot is free only after the running query ends.
  - The slot stays closed after a call for its work time less the rests it took.
  - Maintenance starts while a call waits: the call answers 503 `maintenance`, and the drain does not wait for the queue.
  - A failed model load: a second text call within 60 s answers 503 with no new load; one after 60 s tries again.
  - 20 uncached loved films and the taste vector are 21 references: 5 queries of at most 5, with a rest after each.
  - An error inside the engine answers 500 with the fixed message and no path, SQL or stack; the log line has the operation, the status and the error class only.
- **Verification:** the gate prints `PASS`; a table-driven test reads the route files under `src/app/api/public/` and fails when one does not use `publicRoute`.
- **Next unit needs:** the final list of error codes and settings.

**Deviations of U3 from this plan:**

| Planned | Built | Reason |
|---|---|---|
| No band means the teen rule at 17 (KTD8) | No band means exactly `16_17`, in every operation | The answer said `16_17` and still let films rated 17 pass, so the label and the filter did not agree |
| `publicRoute(handler)` around `route()` | `publicRoute(method, operation)` gives the method and `OPTIONS`; the operation names its schema, its slot and its answer | The input is checked before the slot, so the wrapper reads the body |
| The limiter and the slots take a clock and a sleep function | They use the timers of the platform | The fake timers of vitest cover them, with less code |
| Chunks, rest and deadline inside `runtime.ts` | `src/server/public/work.ts`, one work object per call | The deadline and the rest belong to one call; the shared part is plain state, because each route bundle has its own error classes |
| A rest after every call | After engine calls only | A search or the facts of a film cost no scan |
| Fairness for the engine slot | In `open`, for both slots | One address could fill the search queue too |
| `PUBLIC_API_TRUST_PROXY` required with `open` | `0` says "no proxy", `1` says "my proxy on this machine" | The operator states it in both cases |
| `open` without the proxy setting stops the server | Every request answers 500 and the log names the setting | This is what `next start` does with any wrong setting; no call is served |

### PR B: `feat/mcp-server`

Waits on: PR A in `main`.

### U4. OpenAPI description, contract test and API documentation

- **Goal:** a developer can use the API from its description alone, and the description cannot drift.
- **Requirements:** R28, R33, R34, R38 (API part). KTD10.
- **Dependencies:** U3.
- **Files:**
  - Add `src/server/public/openapi.ts`, `scripts/openapi.ts`, `docs/openapi/public-v1.json`, `src/app/api/public/v1/openapi.json/route.ts`, `src/server/public/__tests__/contract.test.ts`.
  - Change `package.json` (`openapi` script), `README.md`, `CHANGELOG.md`, the About page (one link to the README section), `NOTICE` if it lacks the excerpt licence.
- **Approach:** one table lists each operation with its method, path, request schema, response schema, error codes and example. The routes, the generator and the contract test read that table. Use OpenAPI 3.1 and `z.toJSONSchema`. Each response field has a description, and its licence where it is not CC0.
- **README section "Use CineMatch in your own application":** three `curl` examples (a mood; a typed wish with taste; search, then facts), the limits and what they do not promise (KTD7, KTD9), the errors, the settings, the age bands with "no parental control", the paging end, what `catalogVersion` means, the licence duties of KTD13, the rule "`v1` only grows", and one warning: `PUBLIC_API=open` opens the public path only, but the screens and `/api/v1/` share the port, so a proxy in front must pass `/api/public/v1/` alone, with the settings of "Owner steps".
- **Test scenarios:**
  - The generated document equals the committed file.
  - Each route file under `src/app/api/public/v1/` has a table row with the same method, and each row has a file.
  - Each real answer on the fixture fits its schema and has no key that the schema does not name.
  - Each documented error code of each operation is produced once by a real call, and no undocumented code appears.
  - The comparison of a frozen copy of the description with a changed one: a removed field, a renamed field, a changed type, a new required request field and a removed error code each fail; an added response field passes. The frozen copy lives in the test folder and changes only by addition.
- **Verification:** the gate prints `PASS`; `GET openapi.json` on the fixture equals the file; the three `curl` bodies of the README are read from the file and run by the contract test.
- **Next unit needs:** the operation table.

**Deviations of U4 from this plan:**

| Planned | Built | Reason |
|---|---|---|
| Routes read the operation table | Each route file still names its operation; a test compares the files with the table | The import check of the route files stays simple |
| Error codes in `respond.ts` | `src/server/public/errors.ts` holds code, status and text; `fail(code, …)` takes the status from it | One source for the answers, the description and the README |
| Contract test only | Also `e2e/public-api.spec.ts` | It runs the description and every documented call against a real server |

### U5. MCP server with four tools

- **Goal:** an MCP client can search, recommend, find similar films and read facts.
- **Requirements:** R35 (four of five), R36, AE-e. KTD11, KTD12.
- **Dependencies:** U4.
- **Files:**
  - Add `mcp/server.ts`, `mcp/tools.ts`, `mcp/api-client.ts`, `mcp/__tests__/stdio.test.ts`, `mcp/__tests__/fixture-app.ts`.
  - Change `package.json` (`mcp` script with `tsx`, the two SDK packages at exact version 2.6.0, the client as a dev dependency), `package-lock.json`, `tsconfig.json` and `vitest.config.ts` (include `mcp`), `eslint.config.mjs`.
- **Approach:** `McpServer` comes from `@modelcontextprotocol/server` and `serveStdio` from `@modelcontextprotocol/server/stdio`. The factory for `serveStdio` creates the server, calls `registerTool` for each row of "MCP tools", and returns it. With an output schema, the SDK writes the text block from `structuredContent`. Input and output schemas come from `src/server/public/schemas.ts`. An ESLint block lets `mcp/`, except `mcp/__tests__/`, import only that file, the SDK, zod and `node:` modules, and bans `console.log`: standard output is the protocol channel. The HTTP client accepts an `https` base URL, or `http` to a loopback host, without user info. It refuses redirects, reads at most 1 MB, stops after 30 s, and stops when the tool call is cancelled. It checks the status, the content type and the schema before it returns a result. The fixture app is a plain `node:http` server on a free port that runs the real public routes over the in-memory fixture, with the peer stamp installed.
- **Test scenarios:**
  - The test starts the real command as a child process. The client lists the tools in a fixed order, with a description and both schemas for each.
  - Each tool gets a result, and its `structuredContent` equals the body of the matching HTTP call.
  - The same run passes with the 2026-07-28 revision pinned and with the older handshake, each on its own connection.
  - The command starts from another working directory, with the app on another port. Two sessions work at the same time.
  - `k: 11` gives `isError: true` and no HTTP call.
  - No server on the port, 403, 404, 429, `maintenance`, `model_unavailable`, a plain 500, an HTML answer, a body that does not fit, a body over 1 MB and a timeout: each gives `isError: true` with the text of the error table.
  - `CINEMATCH_URL` as `file:///x`, as `http://a:b@localhost`, as `http://192.0.2.1` and as a redirect target: refused with a clear text.
  - A cancelled tool call closes its HTTP request.
  - Every line on standard output parses as JSON-RPC, also after an error.
  - After `client.close()` the child process ends by itself.
- **Verification:** the gate prints `PASS`; the stdio test runs in the unit step in under 30 s.
- **Next unit needs:** the tool table and the fixture app.

**Deviations of U5 from this plan:**

| Planned | Built | Reason |
|---|---|---|
| Tests of every failure through the child process | The time limit is tested on `callApi` with 100 ms, and the refused addresses on `baseUrl`; one refused address also goes through the process | A wait of 30 s and a process per address would break the 30 s of the unit step |
| The tools read the operation table | `mcp/tools.ts` has its own method and path for each tool; a test compares them and the schemas with `OPERATIONS` | `openapi.ts` imports the server modules |
| No word on a redirect in the error table | A redirect has its own text: set `CINEMATCH_URL` to the final address | It is refused, and the cause differs from another service |

### U6. Fresh films, MCP setup guide and the full gate

- **Goal:** the fifth operation and the fifth tool work, and a stranger can set up the server from the README.
- **Requirements:** R29, R31, R35, R36, R37. KTD8, KTD11.
- **Dependencies:** U5. Optional: `releaseList` from the plan "New releases".
- **Files:**
  - Add `src/server/public/fresh.ts`, `src/app/api/public/v1/fresh/route.ts`.
  - Change `package.json` (`setup:fixture`), `src/server/public/schemas.ts`, `src/server/public/openapi.ts`, `docs/openapi/public-v1.json`, the frozen copy, `mcp/tools.ts`, both test files, `README.md`, `CHANGELOG.md`.
- **Approach:** the operation calls the core. By default `released` is `freshWindow(today)`. This gives mood, taste, band and reasons, and covers the `fresh` lane and any other catalogue film of that window. Then look for `releaseList`.
  - It exists: add the optional field `cinemaRelease: true`. It takes the ids of its cinema release list that are in the catalogue and passes them through `admitted(band, day)`, and gives them to the core as `onlyIds`, in place of `released`; `window` is then the range of that list. The shape stays `Pick`. No field and no text claims that a film runs in a cinema today. Films of that list that are not in the catalogue have no vector and no reason, so they are left out, and the description says so.
  - It does not exist: leave the field out. A strict schema answers 400 to it, and adding it later is no break of `v1`.
  - The commit message says which case applied.

  Point `setup:fixture` at `src/db/fixture-catalog.ts --dir data/pglite-fixture`. Today it runs `src/db/load-fixture.ts`, which loads no mood tags, so every mood request on a fresh clone is empty. Check who else uses the script first.
- **README part:** the MCP setup from a fresh clone (Node 22.13 or newer, `npm ci`, a setup, one running app), the quick way with the fixture and the full way with real data, what each tool takes and returns, another port through `CINEMATCH_URL`, the limits of "Where it works" in KTD11, and this snippet:

  ```json
  {
    "mcpServers": {
      "cinematch": {
        "command": "npm",
        "args": ["--prefix", "/absolute/path/to/cinematch", "run", "--silent", "mcp"],
        "env": { "CINEMATCH_URL": "http://localhost:4310" }
      }
    }
  }
  ```

  `--silent` matters: without it `npm` prints a banner into the protocol channel.
- **Test scenarios:**
  - With the clock at 2024-06-01 the list is "Perfect Days" with its release date and `fresh: true`; with today's clock it is empty and answers 200.
  - A planted untagged film of the window, in the `fresh` lane and in no lane, appears for `adult` and not for the default or `under_10`.
  - A film known only by its year is not in the list.
  - The separation, SQL, TMDB, contract and content tests cover the operation.
  - With `releaseList`: `cinemaRelease: true` gives only ids of the cinema release list that are in the catalogue, each with a reason, and no untagged film without `adult`. Without it: the field answers 400.
  - All five tools equal their HTTP calls.
  - The snippet of the README parses, and its command starts the server.
- **Verification:** `bash scripts/gate.sh --full` prints `PASS`, once, at the end. The fresh-clone steps of the README work as written in a new folder: `npm ci`, `npm run setup:fixture`, a build, a start with `DATABASE_URL=pglite:data/pglite-fixture`, then a mood request through the MCP server that returns at least one pick, with no key and no model. Against that built app: a request with a forged `X-Forwarded-For` and one with a foreign `Origin` behave as in U3, also through a small `node:http` proxy of the test folder in `open` mode. Then 30 cold public calls run while a script reads one app mood request again and again; the report gives the slowest app answer and the memory of the process, and the gate does not judge them.
- **Next unit needs:** nothing. The review follows.

**Deviations of U6 from this plan:**

| Planned | Built | Reason |
|---|---|---|
| Use `releaseList` from the plan "New releases" | It moved from `releases.ts` to `release-list.ts` first; the step name and the list cap moved to `window.ts` | `releases.ts` reads profiles, and `refresh.ts` imports the network clients; public code may import neither |
| `cinemaRelease: true` as an optional field | `false` answers 400 | `false` has no clear meaning |
| The ids of the list pass `admitted` | The list itself also gets the age rule, before its cap | An untagged film with an old release day in the catalogue is refused too, and refused films take no place in the list |
| The documented example is a plain request | The example asks for `cinemaRelease: true` | The dates of the fixture films are fixed; its release list moves with today, so the example always finds a film |
| `setup:fixture` points at the other script | Its old command is removed from `load-fixture.ts`; the function stays | Nothing else used the command |

## Verification Contract

| Result to prove | Check |
|---|---|
| No trace, no profile read | `separation.test.ts`: dropped profile tables, full table content, recorded SQL, two installs, both caches, the replay map, captured logs, the import graph |
| The band holds in every field | `films.test.ts`, `recommend.test.ts`, the fresh cases of U6 |
| Same ranking as the app | the parity test of U1; the evaluation step of the full gate with unchanged numbers |
| Limit and cost | `limiter.test.ts`, `slot.test.ts`, `access.test.ts` with a set clock |
| Description equals reality | `contract.test.ts` |
| Tools equal the API | `stdio.test.ts` over a real child process |
| No TMDB, no plot text | the planted-value tests of U2 |

- Each unit runs `bash scripts/gate.sh` once at its end.
- `bash scripts/gate.sh --full` runs once per pull request, on its last commit. A failed step gets one re-run alone, then a report.
- No test asserts a wall-clock time, except the 30 s bound of the stdio test, which is a hang guard.

### Security review points for the end review

1. **Input:** strict schemas, bounded arrays, the regular expression for QIDs, SQL parameters only, `text` never in an error message or a log line.
2. **Denial of service:** the order of checks, the streamed size limit, the slot after an error or a dropped connection, the total limit and the bound of the limiter map, the fairness per address, both deadlines, the rest time.
3. **Data exposure:** no `cookie` read, no `set-cookie`, fixed 500 text, log lines without content, the list of output fields, no TMDB value or id.
4. **Separation:** the five layers of KTD2; film scales only in the public cache; no module of `src/server/public/` with a `db` parameter that a handler can pass on.
5. **Callers:** the stamp of the peer, forged headers, the `Host` check, the cross-site rules, no credentials header, the canonical address, the last-entry rule behind a proxy.
6. **Age band:** every field that can name a film, the one 404 message, the untagged guard.
7. **MCP:** a clean standard output, the base URL checks, no redirect, no secret in an error text, film titles returned as data only.

## Definition of Done

- The acceptance of R28 to R37 and of AE-a to AE-f passes, with the refinements above.
- Both pull requests are green, reviewed, and have no open finding of high severity.
- `/api/v1/` answers and engine snapshots are unchanged.
- README, CHANGELOG, `.env.example` and the description agree with the code.
- No abandoned code: no unused export, no second ranking path, no temporary local check from U1.

## Rollout and Rollback

Each step waits for an explicit instruction after the merge. `LIVE` is the folder that serves port 4310.

1. In `LIVE`: note the present commit. Fast-forward to `main`. Run `npm ci`.
2. Build into a new folder with `NEXT_DIST_DIR`, not over the folder that is being served.
3. Stop the server through its own stop command and start it from the new build. There is no migration, and the data folder does not change.
4. Read back: `/api/v1/health` answers 200 with the same `catalogVersion`; one public mood request answers 200; the same request with the header `Origin: https://example.org` answers 403.

**Rollback:** set `PUBLIC_API=off` and restart; this closes the surface and leaves the app as it was. For a full rollback, check out the noted commit, run `npm ci`, start from the earlier build folder, and read back the health.

**Owner steps:** none are needed. With the default, the API and the MCP server work on this machine. To serve others, the owner chooses a host, sets `PUBLIC_API=open` and `PUBLIC_API_TRUST_PROXY=1`, starts the app on the loopback interface only (`next start -H 127.0.0.1`), and puts a proxy with TLS in front that passes only `/api/public/v1/`. The proxy writes the client address itself, drops cookies, and limits connections, body time and the total rate. With `PUBLIC_API_TRUST_PROXY=0` behind a proxy all callers share one limit. The owner's personal install is not the place for this: a shared service gets its own folder with catalogue data only.

**What a hosted instance would add later:** keys with their own limits, a limit at the proxy, its own process and catalogue copy away from anyone's profile, and usage counts without addresses.

## Risks and Open Questions

| Risk or question | Decision |
|---|---|
| A stateless API can be scraped, and an address limit is weak behind shared addresses. | Accept. The facts are open data. Keys and proxy limits belong to a hosted instance. |
| In `open` mode many addresses together can keep the slot busy. | Accept. One address cannot fill it, the total limit bounds the calls, and the rest time leaves the screens about half of the database. A hosted instance runs alone. |
| A caller forgets `ageBand` on one of its calls. | The default is the rule of `16_17`, never no rule. |
| The default age rule hides adult films from adult callers. | Keep it. The answer says it was assumed, and one field changes it. |
| "Fresh" has two meanings: two years (origin) and a recent cinema release (the other plan). | One tool with two years as the default, and `cinemaRelease` for the short list. A second tool would make the model choose between two near-equal names. |
| `fresh` can be nearly empty on an old catalogue. | Answer an empty list with `window`, so the caller sees why. |
| The text rules change, and the same text gives other picks. | `engineVersion` and `catalogVersion` are in every answer. R33 freezes the shape, not the picks. |
| The SDK is young and moves fast. | Exact version, one file that uses it, a test over both protocol eras. |
| A proxy on the same machine that hides its client looks like a local caller. | Accept, and say it where the operator reads it (KTD6). Such a caller reaches catalogue answers only, never a profile. |
| Titles that the owner added or edited show in public answers. A hidden one never does. | Accept. They are catalogue facts, not taste. README says it. |
| Does the app need a developer page? | No. The README section and one link from About are enough for the first version. |
| Should the MCP server start the app when it is not running? | No. A hidden server that holds the data folder is worse than a clear error. |

## Independent recheck

Each finding below was checked against the source or the named page. Of 34 findings, 33 are confirmed, two of them without one part, and one is rejected. No decision of the product contract changed. Units and pull requests stay as they were.

| # | Finding | Verdict | Plan change or evidence |
|---|---|---|---|
| 1 | App handlers change sessions, replay map and log | Confirmed | KTD2 layer 2: longer ban list and an import-graph test; `buildProfile` gets its own module (`src/server/session.ts:55-62`, `src/server/recommend-service.ts:235-253`) |
| 2 | Row counts and equal answers are no proof | Confirmed | KTD2 layers 3 to 5; new tests in U1, U2, U6 |
| 3 | The public cache would keep text and taste scales | Confirmed | Film scales only; no response cache; `no-store` (`src/server/scale-cache.ts:24-31`) |
| 4 | The shared source may come back after a refresh | Confirmed | U1 step 6: never with pgvector (`src/server/runtime.ts:137-140`) |
| 5 | The raw error log holds request content | Confirmed | Safe log line; error table, U3 test |
| 6 | The timing claim is too strong | Confirmed | KTD2: logical separation, own install for a shared service |
| 7 | Answer "not ready" in place of opening the runtime on a public call | Rejected | `src/instrumentation.ts` opens it at start; a later open is a retry after a failure, the same for every route; it reads nothing of the caller |
| 8 | Running app, port, container and remote host are not documented | Confirmed | KTD11 "Where it works"; README part of U6 |
| 9 | Equal answers need the same day, data and input | Confirmed | KTD11, refinement of R36 |
| 10 | MCP errors and client limits are incomplete | Confirmed | MCP error table; U5 client rules and tests |
| 11 | `local` stays the default; `open` is anonymous | Confirmed | Was in the plan; KTD6 now says it in words |
| 12 | The trusted proxy must be explicit | Confirmed, one part rejected | KTD6, KTD7: required setting, 403 past the proxy. Rejected: 403 for a missing entry; it locks out the local MCP server, and the shared window is already strict |
| 13 | IPv4-mapped addresses share one /64 | Confirmed | KTD7: canonical address |
| 14 | Eviction loses live windows; no total budget | Confirmed | KTD7: total limit, no eviction. The 60 per minute stay |
| 15 | CORS lacks `Vary`, exposed headers, errors | Confirmed | KTD6; U3 tests |
| 16 | One caller can fill the queue | Confirmed | KTD9: one running and one waiting call per address in `open` |
| 17 | The rest does not cover all scans | Confirmed | KTD9: the slot stays closed until rest equals work (`src/engine/recommend.ts:223-236`) |
| 18 | Search and facts have no cap | Confirmed | KTD9: second slot (`src/server/search.ts:267-301`) |
| 19 | 20 loved films and taste are 21 references | Confirmed | U3 test: 5 queries |
| 20 | No deadlines, no model cooldown, queue inside the gate | Confirmed | KTD9; 408 in the error table; U3 tests. Connections and memory: proxy or host |
| 21 | The fixed prompts warm up all at once | Confirmed, no change | Once per model load, not per request (`src/server/parse-text.ts:329-338`) |
| 22 | Search, facts, seed, alternatives and corrections skip the band | Confirmed, one part rejected | KTD8: `admitted` in every operation, AE-f. Rejected: a filter on the caller's own taste titles; the caller sent them |
| 23 | A new untagged film without the `fresh` lane passes | Confirmed | KTD8: `untaggedBefore`; U1 and U6 tests (`src/engine/filters.ts:179-196`) |
| 24 | The excerpt credit is incomplete | Confirmed | KTD13, `FilmFacts`, tool text |
| 25 | The TMDB id has a second place; texts need a guard | Confirmed | KTD13: list of output fields; U2 tests (`src/db/schema.ts:55`) |
| 26 | `description` is not always CC0 | Confirmed | No fallback; `excerpt: null` (`src/db/load-fixture.ts:139`) |
| 27 | The importer must name itself and back off | Confirmed, no change | It does so today (README, data setup); no public call reaches it |
| 28 | SDK version 2.6.0 is right | Confirmed, no change | Registry read on 2026-12-24 |
| 29 | The factory in U5 registers no tool | Confirmed | U5 approach; one connection per protocol era |
| 30 | Hidden films work as taste and seed | Confirmed | `admitted` before vectors; risk row corrected (`src/server/candidates.ts:295-303`) |
| 31 | "Same order under a band" is false | Confirmed | U1 test: same `score` on fixed candidates (`src/engine/mmr.ts:64-94`) |
| 32 | "A new `catalogVersion` after each refresh" is false | Confirmed | U1 test and field text. A separate revision number is deferred: answers are `no-store` |
| 33 | Year-only films and the end of paging are not documented | Confirmed | Input limits, Paging (`src/engine/fresh.ts:13-18`) |
| 34 | Maintenance, 5xx, timeout and broken answers have no text | Confirmed | With row 10 |

## Sources

- Sibling plan of the same day in `.docs/plans/`: `2026-12-24-new-releases-plan.md`.
- Origin: `.docs/brainstorms/2026-12-22-fresh-films-and-gamification.md` (R28 to R38, AE8, "MCP tools").
- Lessons in `.docs/solutions/`: `conventions/tmdb-display-only-licence-2026-11-16.md`, `logic-errors/admin-access-must-fail-closed-2026-12-02.md`, `database-issues/pglite-single-connection-per-data-folder-2026-11-16.md`, `developer-experience/a-test-owns-its-clock-2026-12-22.md`, `build-errors/next-build-overwrites-served-build-folder-2026-11-25.md`, `conventions/public-repo-ignore-and-scan-hygiene-2026-11-16.md`.
- MCP specification, revision 2026-07-28: https://modelcontextprotocol.io/specification/2026-07-28/server/tools
- MCP TypeScript SDK, version 2 documentation: https://ts.sdk.modelcontextprotocol.io/v2/
- Licence terms, read 2026-12-24: https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use (section 7), https://www.wikidata.org/wiki/Wikidata:Licensing
- Package versions, read 2026-12-24: https://registry.npmjs.org/@modelcontextprotocol/server (2.6.0, published 2026-12-17), https://registry.npmjs.org/@modelcontextprotocol/client (2.6.0).
