---
title: Search, Seen Mark, Stats and Series - Plan
type: feat
date: 2026-11-25
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Search, Seen Mark, Stats and Series - Plan

## Goal Capsule

- **Objective:** a user finds any title by name, marks what they have seen with one tap, rates it 1–10, and sees what they watched: counts, time on films and on series, and what they like most.
- **Means:** an in-process title index (KTD1), the existing reaction log as the seen and rating store for films (KTD3), a pure stats function over the profile's own records (KTD5), and a separate TV series table with its own watch state (KTD7).
- **Authority:** this plan's Requirements win on behaviour; its KTDs win on mechanism. The engine, the golden sets and the taste rules in `src/server/profile.ts` are fixed.
- **Execution profile:** two stacked PRs, three units each. PR16 waits on the redesign branch `mvp/15-redesign`; PR17 waits on PR16.
- **Stop conditions:** stop and report if the search p95 exceeds 150 ms on the full catalog after U1, if the series build would delete or change a stored film, or if a golden-set score changes.

---

## Product Contract

### Summary

PR16 adds a header search over the whole catalog, a one-tap seen mark with an optional 1–10 rating on every film card, and a Stats screen. PR16 needs no new catalog data and no migration. PR17 adds about 3,000 notable TV series from Wikidata as a second kind of title. Series appear in search. A user can mark a series as seen in full or by seasons, and can rate it. Stats then split the time into films, series and total. Series stay out of the picks.

### Problem Frame

After first use, the app cannot answer three questions. "Is film X in here?" has no answer outside the Similar and Taste screens. "Did I see it?" takes a rating dialog first. "What have I watched?" has no screen at all. The catalog also has no series, so the time a user spends watching is only partly visible.

### Requirements

**Search**
- R1. One search field is in the header on every screen. Submitting it opens `/search?q=…`, and that page shows the results as film cards with the same actions as a pick.
- R2. Search covers every title in the catalog. It ignores case, accents, punctuation and a leading English article ("the", "a", "an"). It also tolerates one or two typos in queries of four or more characters.
- R3. Results are ordered by match quality first and by popularity (sitelinks) second.
- R4. A query that matches a stored person's name also returns that person's films, with a "Directed by …" or "With …" label.
- R5. On a warm server, results return in 150 ms or less (p95), measured at the HTTP handler on the full catalog.

**Seen mark and rating**
- R6. Every film card has a one-tap seen toggle: on picks (Tonight, Similar), search results, the watchlist and onboarding. The tap saves the mark at once and needs no rating.
- R7. After a seen tap, the same card offers the 1–10 scale with "Skip". A rating is a whole number from 1 to 10, and a rating implies seen.
- R8. A second tap on a pressed toggle un-marks the film. A status line offers Undo.
- R9. A seen film without a rating has no effect on taste. A rating of 8 or more makes the film loved, as today. A seen film stays out of the picks, as today.

**Stats**
- R10. A "Stats" item in the navigation opens `/stats`. The screen shows: films seen, time watched, average rating with a histogram, favourite genres, actors and directors, decades, and a monthly timeline.
- R11. The server computes every number from the profile's own reactions (and, after PR17, its series watch rows). The app adds no tracking.
- R12. The screen has an empty state at 0 seen films and a low-data state below 5 seen films.

**Series (PR17)**
- R13. Notable TV series are in the catalog as their own kind of title. Each has a title, years, genres, seasons, episodes, a typical episode runtime and cast.
- R14. A user marks a series as seen in full, or sets the number of seasons seen, and can rate it 1–10. The app does not track single episodes.
- R15. Series time is episodes seen × episode runtime. Stats show time on films, time on series and the total.
- R16. Series appear in search and on the History screen. They do not enter the picks.

### Key Decisions

- **Search by person is in scope.** The catalog already stores names for directors and up to 8 billed cast members (`person`, `film.director_qids`, `film.cast_qids`). Governs R4.
- **No data step for PR16.** Cast and directors are stored for all ingested films, so the Stats screen needs no new data. Governs R10.
- **Series stay out of picks in PR17.** They have no text, embedding or mood axes. Adding them would change the candidate pool and lower the golden-set scores through unlabelled picks (see `.docs/solutions/best-practices/golden-set-discipline-2026-11-16.md`). Governs R16.
- **Onboarding gets a fourth verdict, "Seen it", next to love, not for me and not seen.** This is the smallest way to put the seen check on onboarding cards. Governs R6.

### Scope Boundaries

- Deferred for later: series in picks, per-episode tracking, a series watchlist, the episode runtime from the Wikipedia infobox (see Risk 2), search suggestions under the header field, and title aliases (original-language titles).
- Outside this product: viewing history imported from other services, social sharing of stats, and TMDB or any scraped data.

---

## Current State

| Request | What exists today (verified in code) | Gap |
|---|---|---|
| 1. Search by title | `GET /api/v1/films/search?q=` (`src/server/api.ts` `handleSearch` → `src/server/films.ts` `searchFilms`). It returns up to 8 films, only films with an embedding. It uses `lower(title) like` plus `similarity() >= 0.3`, ranked by exact, then prefix, then similarity, then sitelinks. It is used by the onboarding search box (`src/components/Onboarding.tsx` `FilmSearch`) and the Similar seed combobox (`src/components/SimilarFilms.tsx` `SeedSearch`). A GIN trigram index `film_title_trgm_idx` exists on `title`, but the query applies `lower()` and so cannot use it. | No header field and no results page. Accents fail ("amelie" does not match "Amélie" exactly). A leading article fails. "&" and "and" do not match. Person names are not searched. |
| 2. Seen mark | The reaction log is `reaction(profile_id, film_id, kind, rating, request_id, created_at)` in `src/db/schema.ts`, with `REACTION_KINDS` = love, dislike, not_seen, watchlist, watch_now, seen, not_this, hide. The latest reaction per film wins (`latestReactions` in `src/server/reactions.ts`, `buildProfile` in `src/server/profile.ts`). On picks, "Seen it" opens `RatingPicker` first, then sends `seen` with or without a rating (`src/components/PickList.tsx`). The watchlist uses the same flow (`src/components/ProfileLists.tsx`). The History list contains the films whose latest kind is seen, love or dislike. `DELETE /api/v1/reactions {list:'history'}` deletes those kinds for a film. Onboarding marks are love, dislike and not_seen (`MARK_KINDS` in `src/server/api.ts`). | The mark needs a second step (the dialog). Search results and onboarding have no seen check. Un-marking exists only on the History screen. |
| 3. Count and time | `film.runtime_min` is stored. Ingest keeps only films with a 60–300 min duration (`src/data/wikidata/ingest.ts`), and the fixture always has a runtime. | No count, no sum, no screen. |
| 4. Dashboard | Genre buckets (`film.genre_buckets`), directors and cast (≤ 8, in billing order, `MAX_CAST` in `src/data/wikidata/queries.ts`), and person names (`person`) are stored. The fixture loader stores directors only, without cast. | No stats code, route or page. No series in the catalog. |
| 5. Rating 1–10 | `reaction.rating smallint` with check `between 1 and 10`. zod `reactionBody` accepts only integers 1–10, and only with kind `seen`. `storedKind` stores seen with a rating of 8 or more as `love`. `LIKED_RATING = 8`. `RATINGS` holds 1–10. The History list has a rating select. | No gap in the scale or in storage. Onboarding love and dislike marks have no rating. A rating of 1–7 has taste weight 0, as today, and stays that way. |

Taste today (`tasteWeight` in `src/server/profile.ts`): love 1; seen with a rating of 8 or more is stored as love; seen with a rating of 7 or less, or with no rating, is 0; watchlist 0.3; dislike −0.5. Seen, hide and dislike are excluded from picks. PR16 keeps all of these rules.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **In-process title index instead of a SQL query.** `src/server/search.ts` loads `id, title, year, sitelinks, has_embedding` for every title, plus person names and their film ids. It builds the index once per process and keeps it on the `Runtime`. `warmUp` builds it at server start. The catalog changes only through setup scripts, which need the server stopped (`.docs/solutions/database-issues/pglite-single-connection-per-data-folder-2026-11-16.md`), so the index cannot go stale. Reason: JS normalisation (Unicode NFKD) handles accents with no `unaccent` extension, no new column and no backfill. A linear scan over 15,000 titles and about 70,000 names takes a few milliseconds. Rejected: a normalised `search_title` column, which needs a TS backfill for existing databases and a SQL rule that matches the TS rule.
- KTD2. **One index serves both routes.** The new `GET /api/v1/search` returns titles with the profile's state. The existing `GET /api/v1/films/search` keeps its contract (`{films}`, at most 8, embedded films only) and is served from the same index, so onboarding and Similar get the accent and article fixes too.
- KTD3. **Film seen state is derived from the reaction log, with no new table.** A film is seen when its latest reaction kind is `seen`, `love` or `dislike`. Its rating is that reaction's `rating`. The seen tap posts `seen` with no rating, the rating posts `seen` with a rating, and the un-mark is the existing `DELETE {list:'history'}`. Reason: this is the smallest change, and taste, exclusion and History already read these rows.
- KTD4. **A pick card is refreshed only when its rating offer closes.** The seen tap saves at once, and the card shows the rating offer with the toggle pressed. A rating, "Skip", or any later reaction on the list triggers the refresh that drops the seen film, as today. If nothing closes the offer, the film is still excluded at the next request.
- KTD5. **Stats are a pure function.** `computeStats(rows, names, now)` in `src/server/stats.ts` takes one row per title from one SQL query. That makes the formulas testable with fixed rows and with fast-check properties.
- KTD6. **PR16 has no migration.** Search, seen state and stats use existing tables.
- KTD7. **Series get their own tables: `tv_series` (catalog) and `tv_series_watch` (state, one row per profile and series).** Reason: the engine, `derive`, `text`, `embed`, `axes` and the ingest prune all read `film`. A series row in `film` would leak into percentiles, text fetches and the prune. A watch row also holds state (seasons seen) that the event log does not model. The name `tv_series` avoids a clash with `film.series_qid` (the film series of P179).
- KTD8. **Series fallbacks are computed when the data is read, not stored.** `tv_series` stores the raw Wikidata values, nullable. `seriesTime()` in `src/server/series.ts` applies the fallbacks (owned by the Series data section). A change to a default needs no rebuild.
- KTD9. **Hand-written migration.** `drizzle-kit generate` fails on `import.meta.dirname` in this repo (`.docs/solutions/build-errors/import-meta-dirname-unset-in-nextjs-bundle-2026-11-16.md`). PR17 adds `drizzle/0002_tv_series.sql` and a `drizzle/meta/_journal.json` entry (idx 2, tag `0002_tv_series`). It also adds `drizzle/meta/0002_snapshot.json`, which is `0001_snapshot.json` plus the two tables, so a later generate does not create them again.

### Search design

**Normalisation rule** (`normalizeTitle`, the same rule for titles, names and queries):
1. Unicode NFKD, then remove combining marks (`\p{M}`).
2. Map ø→o, ł→l, đ→d, æ→ae, œ→oe, ß→ss, and "&"→" and ".
3. Lowercase. Remove apostrophes (`'` and `’`) with no space, so "kiki's" becomes "kikis".
4. Replace every other character that is not a letter or a digit with a space. Collapse the spaces and trim.
5. `key` is the result. `bare` is `key` without a leading "the ", "a " or "an ", applied only when a word remains.

**Matching tiers** (the query is normalised the same way; a query shorter than 2 characters gives no results):

| Tier | Match | Condition |
|---|---|---|
| 0 exact | `key` or `bare` of the title equals the query's `key` or `bare` | always |
| 1 prefix | `key` or `bare` starts with the query | always |
| 2 word | a word of `key` starts with the query (" " + query in " " + key) | always |
| 3 contains | `key` contains the query | query of 3 or more characters |
| 4 fuzzy | trigram similarity of `bare` to the query's `bare` ≥ 0.3 (pg_trgm padding: 2 spaces before and 1 after each word) | query of 4 or more characters |
| P person | a person's `key` equals the query, or a word of it starts with the query | query of 3 or more characters. At most 2 people (ranked by tier, then by number of films). Each person adds their 6 best-known films. |

**Ranking rule:** title tiers come first, by tier ascending. Within the fuzzy tier, higher similarity comes first. Then sitelinks descending, then the numeric QID ascending. Person hits follow the title hits. A film that is already a title hit is not repeated. `pop_pct` is the sitelinks percentile (`src/data/derive.ts`), so sitelinks give the same order and also exist for series.

**Test cases (fixture):** exact "dune" → Dune first. Article: "intouchables" and "the intouchables" → The Intouchables at tier 0. Accent: "amelie" → Amélie at tier 0. Punctuation: "kikis delivery", "kiki's" → Kiki's Delivery Service. "&": "pride and prejudice" → Pride & Prejudice. Prefix: "groundhog" → Groundhog Day. Word: "fury" → Mad Max: Fury Road. Typo: "arival" → Arrival, and "memnto" → Memento (fuzzy). Person: "villeneuve" → Dune, Arrival, Sicario, Prisoners in that order, labelled "Directed by Denis Villeneuve". Accented name: "katia lund" → City of God. No result: "zzqx" → empty list with a "No titles match" state. Length: "a" → empty. A 101-character query is cut to 100.

### API contracts

All routes return JSON with `cache-control: no-store` and the existing error shape `{error:{code,message,issues?}}`. Routes that read profile state resolve the device session and may set the cookie.

- `GET /api/v1/search?q=<text>&limit=<1..30, default 20>` (PR16)
  - 200: `{ query: string, results: SearchHit[] }`. `SearchHit = { kind: 'film', film: FilmView, match: 'exact'|'prefix'|'word'|'contains'|'fuzzy'|'person', via?: { personId, name, role: 'director'|'cast' }, state: { seen: boolean, rating: number|null, onList: boolean } }`.
  - In PR17, `SearchHit` also has `{ kind: 'series', series: SeriesView, match, state: { seen: 'none'|'partial'|'full', seasonsSeen: number|null, rating: number|null } }`.
  - 400 `invalid_request` when `limit` is not an integer from 1 to 30. A short query is not an error: it gives 200 with `results: []`.
- `GET /api/v1/films/search?q=` (unchanged contract, new backend): `{ films: FilmView[] }`, at most 8, embedded films only, no person hits.
- `POST /api/v1/reactions` (unchanged contract): `{filmId, kind:'seen'}` is the seen tap, and `{filmId, kind:'seen', rating}` is the rating.
- `DELETE /api/v1/reactions` (unchanged): `{filmId, list:'history'}` is the un-mark.
- `POST /api/v1/onboarding`: `MARK_KINDS` becomes love, dislike, not_seen, seen. No other change.
- `GET /api/v1/stats` (PR16): 200 with `Stats` (see the next section). No errors besides `server_error`.
- `PUT /api/v1/series/watch` (PR17): body `{ seriesId: Q…, seasonsSeen?: integer ≥ 1 | 'full', rating?: 1..10 | null }`, strict.
  - When the row is missing and `seasonsSeen` is absent, the row is created as full (a rating implies seen). When the row exists and `seasonsSeen` is absent, the row keeps its progress.
  - A `seasonsSeen` equal to or above the stored season count is stored as full. `rating: null` clears the rating.
  - 200: `{ seriesId, seasonsSeen: number|null, full: boolean, rating: number|null, episodesSeen: number|null, minutes: number|null, estimated: boolean }`.
  - Errors: 400 `invalid_json`, 400 `invalid_request` (also for a number of seasons when the season count is unknown), and 400 `unknown_series` (a new `ErrorCode`).
- `DELETE /api/v1/series/watch` (PR17): body `{ seriesId }`. 200 `{ removed: boolean }`.
- `GET /api/v1/profile/lists` (PR17): adds `series: SeriesEntry[]` (`{ series: SeriesView, seasonsSeen, full, rating, at }`, newest first).
- `GET /api/v1/health` (PR17): adds `series: number`.

### Stats definitions

The input is the latest reaction per film of the profile. The `seenAt` of a film is the earliest `created_at` among its seen, love and dislike reactions. All times are in UTC.

| Number | Formula and edge cases |
|---|---|
| `seen.films` | The number of films whose latest kind is seen, love or dislike. A latest kind of watchlist, not_seen, hide, not_this or watch_now is not seen. An onboarding love or dislike counts as seen and unrated. |
| `time.filmMinutes` | The sum of `runtime_min` over the seen films. A film with no runtime adds 0 and adds 1 to `time.filmsMissingRuntime`. The UI shows days and hours at 1,440 minutes or more ("2 d 5 h"), otherwise hours and minutes ("5 h 20 min"), plus the total hours. |
| `ratings.average` | The mean of the latest ratings of seen films that have a rating, rounded half up to 1 decimal, or null when no film is rated. `ratings.rated` is that count. Re-rating counts only the latest value. A rated film that is un-marked loses its seen rows and is gone from every number. |
| `ratings.histogram` | 10 counts, for ratings 1 to 10. Their sum equals `ratings.rated`. |
| `genres.byCount` | One entry per bucket in `genre_buckets`. A film counts once in each of its buckets. Fields: `{genre, films, rated, average}`. Sort by films descending, then average descending (null last), then genre ascending. Top 5. |
| `genres.byRating` | The buckets with `rated ≥ 3` (`MIN_RATED`). Sort by the exact average descending, then rated descending, then genre ascending. Top 5. The minimum keeps one 10/10 film off the top. |
| `actors.*`, `directors.*` | The same two lists over `cast_qids` (all stored, ≤ 8) and `director_qids`. `byCount` needs `films ≥ 2` (`MIN_PERSON_FILMS`), and `byRating` needs `rated ≥ 3`. A person with no stored name is left out. Ties after the average sort by name ascending. |
| `decades` | `floor(year / 10) × 10` → films, ascending, decades with 0 films left out. A film with no year adds 1 to `unknownYear`. |
| `timeline` | 12 months ending with the current month, `{month:'YYYY-MM', films}`, with zero months filled in, counted by `seenAt`. `timelineEarlier` counts older marks. Onboarding marks show as one bar in the month of onboarding, and that is expected. |
| `lowData` | True when `seen.films` (plus seen series after PR17) is below 5 (`MIN_FOR_FAVOURITES`). The UI then hides the favourites and shows "Mark N more to see favourites". At 0 seen it shows the empty state with links to Tonight and Taste. |
| PR17 additions | `seen.series` (rows in `tv_series_watch`), `seen.episodes`, `time.seriesMinutes`, `time.seriesMissingTime` (series with an unknown episode count), `time.totalMinutes` = filmMinutes + seriesMinutes, and `time.estimated` (true when any series used a fallback). Ratings, genres, actors and decades span films and series (a series uses its start year). Directors stay films only. `seenAt` of a series is `marked_at`. |

### Series data (PR17)

**Selection outline** (WDQS, by start-year windows from 1950, split in half on a timeout, as `poolWindow` does):

```sparql
SELECT ?s ?sl ?title (MIN(?start) AS ?from) WHERE {
  VALUES ?cls { wd:Q5398426 wd:Q581714 wd:Q63952888 wd:Q1259759 }  # TV series, animated, anime, miniseries
  ?s wdt:P31 ?cls.
  { ?s wdt:P580 ?start } UNION { ?s wdt:P577 ?start }
  FILTER(?start >= <window start> && ?start < <window end>)
  ?article schema:about ?s; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title.
  ?s wikibase:sitelinks ?sl.
} GROUP BY ?s ?sl ?title
```

Keep the top `round(target / 4)` series by sitelinks (ties by QID). With the default target of 12,000 that is 3,000 series, so the catalog holds 15,000 titles. QIDs already in `film` are skipped. At the start, the step checks the labels of the 4 class items and fails on a mismatch (the `checkReviewers` pattern). Before the full build, it also counts the top-sitelink items that are not typed with these classes. Films missed some classes once (`.docs/solutions/integration-issues/wikidata-animated-films-have-other-classes-2026-11-16.md`).

**Properties, expected coverage and fallback** (coverage figures are UNVERIFIED estimates. The step stores the measured coverage in `setup_step.counts`.)

| Field | Property | Expected present | Fallback |
|---|---|---|---|
| title | `rdfs:label` en, then mul | ~100% | the enwiki title |
| start, end year | P580, P582 (P577 for start) | ~97%, ~60% | end null shows as ongoing ("2019–") |
| genres | P136 → `genre_buckets` | ~90% | an animated or anime class adds `animation` |
| seasons | P2437 | ~70% | miniseries: 1. Otherwise unknown, and only "seen in full" is offered. |
| episodes | P1113 | ~75% | seasons × 10 (`EPISODES_PER_SEASON`). Otherwise unknown: the time is unknown and counted in `seriesMissingTime`. |
| episode runtime | P2047 in minutes (Q7727), 5–180 | ~35% | `animation` 22, `comedy` 25, otherwise 45 minutes. `estimated: true`. |
| cast | P161 by P1545 ordinal, ≤ 8 | ~70% | P725 voice actor when there is no P161 |

**Time formula** (`seriesTime`): `episodesSeen = full ? episodes : round(episodes × seasonsSeen / seasons)`. `minutes = episodesSeen × runtime`. Seasons are assumed to be of equal length. A series marked full that later gains seasons counts the new episodes after the next build.

**Genre buckets:** the film closure (`GENRE_ROOTS` in `src/data/wikidata/genres.ts`), plus `SERIES_GENRE_ROOTS`, a list of TV-only genre roots per bucket (for example sitcom → comedy). The series step uses this list only, so film buckets never change. Its QIDs are label-checked at the start of the step.

**Films stay untouched:** the step writes only `tv_series`. It inserts `person` and `genre` rows with `onConflictDoNothing`. It never deletes, it has its own `setup_step` row `series`, and no film step reads its tables. U4 tests this with a checksum of `film`, `person` and `genre` rows before and after the run.

**Wall time (UNVERIFIED; measure with `npm run setup -- --only series --limit 300` first):** 8–16 pool queries, 6 detail batches × 3 queries, and about 40 label chunks for about 15,000 new people, all serial. Expected 3–8 min. A fresh `npm run setup` grows from 21–48 min to 24–56 min. `series` runs last, is skipped when it is done with the same target, and reruns with `--only series --force`.

### Schema (PR17, `drizzle/0002_tv_series.sql`)

- `tv_series`: `id text pk`, `title text not null`, `description`, `enwiki_title`, `start_year smallint`, `end_year smallint`, `genre_qids text[]`, `genre_buckets text[]`, `primary_genre`, `cast_qids text[]`, `seasons smallint`, `episodes integer`, `episode_runtime_min smallint`, `classes text[]`, `sitelinks integer not null default 0`, `imdb_id`, `wd_revid bigint`, `fetched_at timestamptz`, `catalog_version text`. Array columns are `not null default '{}'`.
- `tv_series_watch`: `profile_id uuid` references `profile` on delete cascade, `series_id text` references `tv_series` on delete cascade, `seasons_seen smallint` (null = full), `rating smallint` with check `null or 1..10`, `marked_at timestamptz not null default now()`, `updated_at timestamptz not null default now()`. Primary key `(profile_id, series_id)`. A profile reset (`DELETE /api/v1/profile`) deletes the rows through the cascade.

---

## Implementation Units

### PR16: Search, seen mark and stats

Waits on: `mvp/15-redesign` must merge first. The UI uses its tokens, header and card components.

### U1. Title index and search API

- **Goal:** R1–R5 on the server side (KTD1, KTD2).
- **Requirements:** R2, R3, R4, R5.
- **Files:** `src/server/search.ts` (new: `normalizeTitle`, `buildIndex`, `queryIndex`, `trigramSimilarity`), `src/server/runtime.ts` (a lazy `searchIndex()` on `Runtime`, also called by `warmUp`), `src/server/api.ts` (new `handleTitleSearch`, `handleSearch` moved to the index), `src/server/reactions.ts` (export `titleStates(db, profileId, ids)` from `latestReactions`), `src/app/api/v1/search/route.ts` (new), `src/server/films.ts` (remove `searchFilms`).
- **Approach:** load the index with two queries: titles left-joined to `film_embedding` for `has_embedding`, and `person` unnested against `director_qids` and `cast_qids`. Then fetch `filmViews` and `titleStates` for at most `limit` ids.
- **Tests:** `src/server/__tests__/search.test.ts`.
  - Unit: every case under "Test cases".
  - Property (fast-check): `normalizeTitle` is idempotent. Changing case, adding accents or adding punctuation leaves the key unchanged. Every title is found by its own exact title as the first hit.
  - Speed: a synthetic index of 15,000 titles and 70,000 names answers 50 random queries with a p95 under 20 ms in-process.
  - `src/server/__tests__/api.test.ts`: `/search` returns state (seen, rating, onList) after a reaction. `limit=0` → 400. `/films/search` still returns at most 8 embedded films.
- **Verification:** `bash scripts/gate.sh` prints PASS.

### U2. Seen toggle, rating offer, header search and results page

- **Goal:** R1, R6–R9 in the UI (KTD3, KTD4).
- **Requirements:** R1, R6, R7, R8, R9.
- **Files:** `src/components/SeenToggle.tsx` (new: an `aria-pressed` toggle labelled "Seen it", pressed state "Seen"), `src/components/RatingPicker.tsx` (reused as the offer), `src/components/PickList.tsx`, `src/components/ProfileLists.tsx` (the watchlist "Seen it" becomes the toggle; History is unchanged), `src/components/Onboarding.tsx` and `src/server/api.ts` (`MARK_KINDS` + `seen`), `src/components/SiteHeader.tsx` (or the redesign's header: a `form` with `role="search"`, GET `/search`), `src/app/(pages)/search/page.tsx` (new), `src/components/SearchResults.tsx` (new: field, debounced 200 ms, URL kept in step with `router.replace`, cards with watchlist, seen, not this and hide), `src/i18n/en.ts`.
- **Approach:** on phones narrower than 480 px, the header shows a search button that opens `/search` with the field focused. The page works without JavaScript through the form GET. Un-mark calls `removeFromList(id, 'history')` and offers Undo, which posts the earlier state again. All copy goes in the dictionary (the lint rule in `src/i18n/__tests__/ui-text.test.ts`). Every control is at least 44 px (`e2e/tap-targets.spec.ts`).
- **Tests:**
  - `e2e/search.spec.ts`: header search from Tonight, then "amelie" → an Amélie card. The seen tap on a result → pressed. Reload → still pressed. No result state.
  - `e2e/seen.spec.ts`: a seen tap on a pick saves with no rating and shows the offer. "Skip" refreshes and the film is gone. The film is in History with no rating. Un-mark from search, then Undo. The watchlist seen tap moves the film to History. Onboarding "Seen it" counts as a mark.
  - Update `e2e/feedback.spec.ts`: the seen-with-rating flow keeps its assertions (tap, then "9 out of 10", toast, History select).
  - `src/server/__tests__/api.test.ts`: an onboarding `seen` mark does not change `tasteFilms`.
- **Verification:** the gate prints PASS. `bash scripts/e2e.sh` passes all specs.

### U3. Stats API and screen

- **Goal:** R10–R12 (KTD5).
- **Requirements:** R10, R11, R12.
- **Files:** `src/server/stats.ts` (new: `loadStats`, `computeStats`, `formatDuration` in a shared module), `src/server/api.ts` (`handleStats`), `src/app/api/v1/stats/route.ts`, `src/app/(pages)/stats/page.tsx`, `src/components/Stats.tsx` (number tiles, a 10-bar histogram and a 12-bar timeline with text values for screen readers), the navigation ("Stats"), and `src/i18n/en.ts`.
- **Tests:**
  - `src/server/__tests__/stats.test.ts`, unit: a film with a null runtime; rated then un-marked; re-rated (7, then 9 → one rating of 9); onboarding love; a watchlist after seen; ties and minimum counts at 2 and 3; a person with no name; the rounding of 7.25 and 7.35; the 12-month window with an older mark; `formatDuration` at 0, 59, 60, 1439, 1440 and 3000.
  - Property (fast-check over random reaction logs): the histogram sum equals `rated`; `filmMinutes` equals the sum over seen runtimes; un-marking a film never increases any count; no `byRating` entry has `rated < 3`.
  - `e2e/stats.spec.ts`: a new profile → empty state. Mark 6 fixture films seen, 3 of them rated → the count, the time in hours and minutes, the average and the histogram. Two Miyazaki films → Hayao Miyazaki under directors by count. The actors section shows its low-data note, because the fixture stores no cast.
- **Verification:** the gate prints PASS. The e2e run passes.

### PR17: Series

Waits on: PR16 must merge first. Running the series build on a local catalog needs the server stopped.

### U4. Series catalog: migration, Wikidata step, fixture

- **Goal:** R13 (KTD7, KTD8, KTD9).
- **Requirements:** R13.
- **Files:** `drizzle/0002_tv_series.sql`, `drizzle/meta/_journal.json`, `drizzle/meta/0002_snapshot.json`, `src/db/schema.ts` (`tvSeries`, `tvSeriesWatch`), `src/data/wikidata/series.ts` (new: `seriesPoolQuery`, `seriesCoreQuery`, `seriesRelationsQuery`, parsers, `ingestSeries`), `src/data/wikidata/ingest.ts` (export `labelsFor`, `genreClosure` and `chunks` with no behaviour change), `src/data/wikidata/genres.ts` (`SERIES_GENRE_ROOTS`), `src/data/setup.ts` (step `series`, last), `fixtures/catalog/series.jsonl` (new: 8 real series with CC0 Wikidata facts; at least one has no P2047, one has no P1113 but has P2437, one is a miniseries and one is animated), and `src/db/load-fixture.ts` plus `src/db/fixture-catalog.ts` (load the series).
- **Tests:**
  - `src/data/wikidata/__tests__/series.test.ts`: the parsers on recorded rows. The minute-unit and 5–180 range filter. P725 used only without P161. Dedupe against stored film QIDs. Selection by sitelinks and QID.
  - Films untouched: on the fixture catalog, the checksum (`md5(string_agg(row::text order by id))`) of `film`, `person` and `genre` is the same before and after `ingestSeries` with a fake client.
  - `src/db/__tests__/schema.test.ts`: both tables exist, the rating check rejects 11, and the cascade from `profile` works.
- **Verification:** the gate prints PASS. The series step output (`npm run setup -- --only series --limit 300`, then the full run) gives the series count, the coverage of each property and the wall time. The film count is unchanged.

### U5. Series in search and the watch API

- **Goal:** R14, R16 (search part).
- **Requirements:** R14, R16.
- **Files:** `src/server/series.ts` (new: `SeriesView`, `seriesViews`, `seriesTime`, `setWatch`, `removeWatch`), `src/server/search.ts` (series rows in the index, `kind` on the hits), `src/server/api.ts` (`handleSeriesWatchPut`, `handleSeriesWatchDelete`, `unknown_series`, the lists and health additions), `src/app/api/v1/series/watch/route.ts`, `src/server/reactions.ts` (`profileLists` adds `series`).
- **Tests:**
  - `src/server/__tests__/series.test.ts`: `seriesTime` for each fallback row of the coverage table; full against partial; rounding at 1 of 3 seasons; seasonsSeen ≥ seasons is stored as full.
  - `api.test.ts`: PUT creates and updates; rating only on a missing row → full; a number of seasons with an unknown season count → 400; an unknown id → 400 `unknown_series`; DELETE removes the row; a profile reset removes the rows; `/films/search` never returns a series; `/recommend` never returns a series.
- **Verification:** the gate prints PASS.

### U6. Series cards, History section and stats split

- **Goal:** R15, R16 (UI) and the PR17 additions to Stats.
- **Requirements:** R14, R15, R16, R10.
- **Files:** `src/components/SeriesCard.tsx` (new: years, "N seasons · M episodes", "≈45 min per episode" when estimated, a "Seen in full" toggle, a seasons stepper from 1 to the season count when known, and the rating offer), `src/components/SearchResults.tsx`, `src/components/ProfileLists.tsx` (a Series section on History), `src/server/stats.ts` and `src/components/Stats.tsx` (the film, series and total tiles, "about" when estimated), and `src/i18n/en.ts`.
- **Approach:** the redesign's generated cover reads `FilmView.look` (tone and intensity from `film_mood`). `SeriesView` has no `look`, so a series card uses the cover's untagged-title variant with its primary genre.
- **Tests:**
  - `stats.test.ts`: the series rows in each total; `totalMinutes` = film + series; `seriesMissingTime`; `estimated`; genre and actor lists that mix kinds; directors still films only.
  - `e2e/series.spec.ts`: search a fixture series → a series card. Set 2 of 3 seasons. Stats shows the series time and the total. History lists the series, and an un-mark removes it.
- **Verification:** the gate prints PASS. The e2e run passes.

---

## Verification Contract

| Check | Command | Applies to |
|---|---|---|
| Quiet gate (secrets, PII, types, lint, unit tests) | `bash scripts/gate.sh`, which must print `PASS` | every unit |
| End-to-end on a fresh fixture catalog | `bash scripts/e2e.sh` (port `PW_PORT`, default 4317) | U2, U3, U6, once per PR |
| Engine unchanged | `bash scripts/gate.sh --full` with the server stopped. The golden-set scores and coverage equal those on the base branch. | end of each PR |
| Search latency | 20 queries (the fixture cases plus 10 common titles) against a warm `npm run start` on the full catalog: p95 ≤ 150 ms from `curl -w '%{time_total}'`. If no full catalog is present, the in-process speed test of U1 stands in, and the report says so. | U1, U5 |
| Series build | `npm run setup -- --only series` output: count, coverage per property and wall time. `npm run db:count` shows the film count unchanged. | U4 |

**Proof each unit returns:** the `PASS` line of the gate, the e2e summary line (when it applies), the list of new and changed test names, and for U1, U4 and U5 the measured numbers above. For PR16 also confirm that no file under `drizzle/` changed.

---

## Definition of Done

- Every Requirement R1–R16 maps to a passing test listed in its unit.
- PR16: no migration. `/api/v1/films/search` keeps its contract. Taste weights and pick exclusion are unchanged (proved by the `--full` gate).
- PR17: series never appear in `/recommend` or in onboarding. The film checksum test passes. The measured coverage and wall time are recorded in the PR description.
- UI copy comes only from `src/i18n/en.ts`. Every control passes the 44 px tap-target spec. Screens use the redesign's tokens and components, with no new colours.
- The diff has no abandoned-attempt code, no unused exports (for example the old `searchFilms`) and no commented-out code.
- The golden sets and their labels are unchanged.

---

## Risks and Decisions

| # | Risk | Decision taken |
|---|---|---|
| 1 | The header has little room on a 390 px phone beside the redesigned navigation. | Below 480 px, a search button opens `/search` with the field focused, and the full field shows only on wider screens (U2). |
| 2 | P2047 (episode runtime) is likely missing for most series, so series time is mostly an estimate. | Use the genre defaults and label the result "about" in the UI (KTD8). If the measured coverage is below 50%, a later PR parses the `runtime` field of the English Wikipedia infobox (CC BY-SA, allowed). |
| 3 | Series genres may not reach the film genre roots, which leaves `genre_buckets` empty. | Use `SERIES_GENRE_ROOTS` in the series step only, label-checked. Report the bucket coverage in the step counts. |
| 4 | The in-process index adds memory (estimated 5–10 MB) and a first build of about 0.5 s. | Build it in `warmUp`. If the U1 speed test or the real catalog misses the target, use a SQL fallback with a `search_title` column and a TS backfill, and report it before U2. |
| 5 | A fresh setup may pass 55 min with the series step (the MVP plan's limit for using `--target 8000`). | The series step scales with `target / 4`. Report its wall time. The 55-min rule applies to the total. |
| 6 | Onboarding "Seen it" marks count toward the 10-mark minimum but carry no taste. | Accepted. A user who only marks "seen" gets popularity-led picks, which is the same as with "not seen" marks today. |
| 7 | The monthly timeline shows the whole onboarding batch in one month. | Accepted and expected. The timeline uses `seenAt`, the first seen mark. |

---

## Out of Scope

- Series in recommendation picks, and series text, embeddings or mood axes.
- Per-episode or per-season (named season) tracking, and series on the watchlist.
- Original-language titles and aliases (P1476 in other languages), and search by genre or year.
- A rating on the 1–5 or half-point scale. A change of taste weights for low ratings.
- An import of viewing history, export, sharing, or cross-device profiles.
- Any data source other than Wikidata (CC0) and English Wikipedia (CC BY-SA).
