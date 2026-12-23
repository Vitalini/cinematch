---
title: Fresh Films - Plan
type: feat
date: 2026-12-22
origin: .docs/brainstorms/2026-12-22-fresh-films-and-gamification.md
artifact_contract: ce-unified-plan/v1
product_contract_source: legacy-requirements
execution: code
---

# Fresh Films - Plan

## Goal Capsule

- **Objective:** a person who taps a mood sees a film from the last two years in the first two cards, and the measured precision of the picks does not drop.
- **Means:** a second catalogue lane fed by article views (KTD1, KTD2), one kept place in the ranking (KTD5 to KTD7), and typed recency words (KTD9).
- **Authority:** the origin file for requirements, this file for method, the thresholds of "Verification Contract" for the verdict.
- **Shape:** one branch `feat/fresh-films`, one pull request, 15 units, one review at the end.
- **Stop conditions:** a failed or twice void evaluation (see "Failure rules"), a changed arm D, an untagged fresh film in a With-kids or minor pick, less than 3 GB of free disk.
- **Finish:** a green pull request with the review done. The merge and the data swap wait for an explicit instruction.

---

## Product Contract

### Summary

The catalogue gains films that people read about now.
A mood request keeps one place for such a film, and the card says when it was released.
Typed "new", "recent" or a year bounds the release date.

### Problem Frame

"Make me laugh" returns a film from 2005 first, and 0 of 60 bare-mood picks are from 2025 or 2026.
The catalogue holds 229 films from those years, and 37 of them fit "funny" at 0.7 or more, so the ranking hides them.
In the frozen arm D, the top 20 of all 24 mood queries hold 2 fresh films, at places 10 and 19.
A kept place that reads only the present 30 best films would therefore almost never act (KTD6).

### Key Decisions

- **One large pull request holds origin PR1, PR2, PR3 and the typed recency words.** (session-settled: user-directed — chosen over several small pull requests: one review at the end)
- **One kept place for a fresh film in the first two cards, only from films that fit the mood well.** (session-settled: user-directed — chosen over a recency weight: one checkable property)
- **A fresh film without committed tags is hidden from minors and With-kids requests; the With-kids rules stay untouched.** (session-settled: user-directed — chosen over a change of the kids rules: they were validated)
- **Thresholds and the judging method are fixed before any new pick exists; golden labels are never edited.** (session-settled: user-directed — chosen over tuning after the picks: the verdict must be independent)
- **Films with equal titles are ordered by popularity.** (session-settled: user-directed — chosen over the item number: the known film comes first) KTD10 records a conflict with the example given for this rule.
- **TypeScript stays at 6 and no major version changes.** (session-settled: user-directed — chosen over TypeScript 7: the linter does not support it)

### Requirements

**From the origin, unchanged**

- R1. A fresh film has a release date in the 24 months before the day of the request and not after it.
- R2. The refresh adds fresh films that the sitelink selection misses, chosen by article views; every fresh film among the month's 1,000 most viewed English Wikipedia articles is in the catalogue when Wikidata has its runtime, and no film older than the window enters by this lane.
- R3. Each fresh film stores its English Wikipedia views of the last 30 days and the day they were read; a film without a record keeps null and is ordered last.
- R4. One local command and one admin job run the refresh while the server is up; a second run on the same day adds nothing and changes no pick.
- R5. A fresh-lane film without committed tags uses the fallback axes and is left out for a minor's profile and for With-kids requests.
- R6. A request that names only a mood, a feel or constraints shows a fresh film in the first two cards when its well-fitting set holds one.
- R7. The kept place is off when the request names years, a seed film, a person or a topic, or when the stated eras leave out the newest one.
- R8. A film that the kept place brought in carries a reason with its release month and year; no other film carries it.
- R9. "New", "recent" and "latest" mean the window of R1; "this year", "last year" and a four-digit year mean that year; Understood shows the bound.
- R10. Arms E and F are scored against the frozen arm D under thresholds fixed first.
- R38 (data table part). README, About and `NOTICE` state the article-views source and its licence.

**Added by this plan's scope**

- R39. Every list that orders films with equal titles uses one popularity rule.
- R40. README "Limitations" states the sitelink floors: 16 for films, 20 for animated films.
- R41. The weight `moodTaste` (0.1) has a measured record in the arm evaluation.
- R42. The in-range dependency updates land first, so the full gate covers them.

### Acceptance Examples

- AE1. **Covers R6.** Given an empty profile, when the person taps Make me laugh, then one of the first two cards is a fresh film and the other four follow today's rules.
- AE2. **Covers R6.** Given a mood whose well-fitting set holds no fresh film, then the five picks are today's picks.
- AE3. **Covers R7.** Given the stated era "Classics" only, when the person taps a mood, then no place is kept.
- AE4. **Covers R5, R6.** Given a With-kids request and an untagged fresh family film, then that film is absent, and a tagged one can take the place.
- AE9. **Covers R9.** Given "new comedy", then every pick is a fresh comedy; given "a comedy from 2025", then every pick is from 2025.
- AE10. **Covers R9.** Given "like 1917", "Iranian new wave", "set in New York" or "something newer", then no release bound is read from the title, the movement, the place or the comparison.
- AE11. **Covers R4.** Given a finished refresh, when it runs again on the same day, then it logs 0 added, does not derive again, and the picks of the 12 moods are identical.
- AE12. **Covers R8.** Given a fresh film that the score alone placed at card four, when it moves to the first two cards, then it shows the Fresh mark and no release reason.

### Success Criteria

- The share of the 24 first-two cards of the 12 bare moods that are fresh rises from 0 of 24 to at least 10 of 24, on at least 10 moods, "funny" included.
- The first pick of "funny" is reported by title and year.
  It is a fresh film only when one fits the mood at least as well as today's first pick (KTD7); a film from 2005 at card one with a fresh film at card two is a success.
- The catalogue holds every fresh film that R2 names.

### Scope Boundaries

**Out of this pull request:** a screen redesign, the fresh shelf, "new since your last visit", game mechanics, Coming soon, Follow, email, new API calls, the MCP server, any change to the With-kids rules or to existing labels.
The only screen changes are the release reason line, the Fresh mark on the existing card and the release chip in the existing Understood row.

#### Deferred to Follow-Up Work

- R11 to R37 and the rest of R38 stay in the origin file.
- "What is in cinemas now" stays unread: no source in the stack knows cinema programmes.
- A second runtime source for films that Wikidata leaves empty.

**Product Contract preservation:** origin IDs R1 to R10, R38 and AE1 to AE4 keep their meaning; R39 to R42 and AE9 to AE12 are new.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Article views come from the MediaWiki API (`prop=pageviews`), not from the per-article REST endpoint.**
  The REST endpoint answered 429 after about ten requests in a row on 2026-12-22.
  The MediaWiki call takes 50 titles and returned 30 full days for all of them in 7 requests, with the same totals.
  The existing client already serialises, honours `maxlag` and `Retry-After`.
- KTD2. **The admission floor is a rule fixed here, computed without candidate names.**
  Floor = the median 30-day views of the fresh films that the catalogue already holds, rounded to the nearest 1,000.
  At most 300 films enter per refresh day, the most viewed first: a second run on that day counts the films already added that day.
  The floor is measured once in U10, committed as a constant, and not recomputed by later refreshes.
  The rank-1,000 article of November 2026 had 224,570 views, so R2 holds when the floor is below that.
  When the median is higher, the floor is that article's views rounded down to the nearest 1,000.
- KTD3. **"Released" is the earliest publication date, as stored today.**
  A festival premiere can count; the reason line then names that month.
  A date known only to the year is stored as 1 January, so 1 January reads as "year only": such a film matches a typed year and is never fresh.
  The refresh replaces a stored 1 January date with the earliest day-precise or month-precise date of the same year when Wikidata has one.
- KTD4. **The request date is an optional engine input, `today`.**
  The engine stays clock-free.
  Without `today` no fresh rule runs, so arm D and arm E use the engine as it is and arm F passes the date.
  The service passes the server date; `CINEMATCH_TODAY` overrides it for tests only.
- KTD5. **Fresh candidates travel beside the ordinary candidates, not among them.**
  The source returns 200 candidates per half, so a fresh film can be missing from them.
  A separate read returns the eligible fresh films nearest to the request.
  They reach only the kept place, so scales, pools and the other picks stay exactly as today.
- KTD6. **A fresh film fits well when its mood component is not below the lowest mood component in the well-fitting set.**
  The present set is the best 30 by a score that also holds quality and popularity, and those two terms hold new films back.
  The comparison on mood alone keeps the promise "never a weaker fit".
  A request without a mood or a feel compares the quality component instead.
  The set size is 30; U11 changes it to 90, the engine's own second size, when fewer than 10 of the 12 moods have a qualifying fresh film.
  U11 decides on counts only, before any arm F pick exists.
- KTD7. **The kept place is a last step after the stated-era quota.**
  The qualifying fresh films are tried in score order, and the first one that has a legal swap enters.
  The lowest pick whose removal keeps the caps, the stated-era quota and the one taste pick leaves.
  When no fresh film has a legal swap, the list stays as it is.
  The fresh film leads when its mood component is at least that of today's first pick; otherwise it is second.
  A request without a mood or a feel compares the quality component here too.
  A fresh film that the score placed lower moves up instead of a new one entering.
- KTD8. **The untagged guard is its own filter: lane is `fresh` and no committed tag.**
  It applies to With-kids requests and to viewers under 18, in the engine and in SQL.
  It never reads the release date, so an untagged lane film stays hidden after its window ends.
  No film has the lane value today, so arm D cannot change.
- KTD9. **A recency word is read only where it describes films.**
  "New", "recent" and "latest" count before a film word, a genre or a mood word, and in "something new", "anything new" and "what's new".
  A title span, a capitalised place name ("New York"), "new wave" and "newer" are never read as recency.
  A four-digit year counts from 1920 to the year after the request date, outside a title span.
  Two different years in one text stay unread.
- KTD10. **Equal titles: popularity first, and near-equal popularity is decided by acclaim.**
  Search already orders equal titles by sitelinks, not by item number.
  "Ghost in the Shell" shows 2017 first because it has 43 sitelinks and the 1995 film has 41; the 30-day views agree (22,447 against 21,369).
  In a group with one title, films within 10% of the group's highest sitelink count are ordered by the stored `quality`; the others follow by sitelinks, then item number.
  No film is pinned by hand.
  When `quality` does not put 1995 first, the unit reports it and changes nothing more.
- KTD11. **The command reaches a running server through its admin job endpoint.**
  The server writes a marker beside its data folder with its process id and port.
  With a live marker the command starts the job over HTTP and follows it to the end; without one it opens the folder.
  It refuses to open the default folder when the default port answers a health call and no marker exists.
  When the server is up and its admin access is off, the command exits with 2 and names the setting to use.
  In token mode it signs in with `ADMIN_TOKEN` from its own environment.
- KTD12. **New films get tags from the existing offline tools, and a kids-relevant tag needs two taggers.**
  Rubric, checker and batch form stay as committed.
  A second tagger rates every new film whose first tag says "made for families" or an age of 12 or lower.
  The committed row takes the higher age, and `fam` is 1 only when both say so, so the rule can only become stricter.

### High-Level Technical Design

Components and data flow:

```mermaid
flowchart TB
  WD[Wikidata release dates] --> RF[Fresh refresh]
  WP[Wikipedia article views] --> RF
  CC[Recorded-response cache] --- RF
  RF --> DB[Film table: lane, views, added date]
  TF[Committed tag file] --> DB
  DB --> OC[Ordinary candidates]
  DB --> FC[Fresh candidates]
  OC --> RK[Ranking as today]
  RK --> KP[Kept place]
  FC --> KP
  KP --> CD[Cards: release reason, Fresh mark]
```

How the command runs:

```mermaid
sequenceDiagram
  participant C as fresh:refresh
  participant M as Server marker
  participant S as Running server
  participant D as Data folder
  C->>M: read process id and port
  alt server is live
    C->>S: start the fresh-refresh job
    S->>D: backup, add films, derive
    S-->>C: log lines and result
  else no server
    C->>D: open, add films, derive, close
  end
```

The kept place:

```mermaid
flowchart TB
  A{Request date given?} -->|no| Z[Today's five picks]
  A -->|yes| B{Mood, feel or constraints only, no years, newest era not left out?}
  B -->|no| Z
  B -->|yes| C{Fresh film already in the five and fitting well?}
  C -->|yes| D[Move it to the first two, no release reason]
  C -->|no| E{Qualifying fresh film that keeps the caps?}
  E -->|no| Z
  E -->|yes| F[Swap it in, add the release reason]
```

### Data

- **Sources.** Wikidata gives id, article, runtime and dates with precision, in one query per month of the window, for films and the two animated classes. English Wikipedia gives the views.
- **Admission rule.** Fresh by KTD3, an English label and article, a runtime of 60 to 300 minutes, not stored yet, views at or above the floor (KTD2).
- **Cache.** Wikidata answers use the present cache, with the refresh day in the query key. Views get their own cache folder with one entry per article and end day, never per batch, because a batch depends on what the catalogue holds.
- **Refusal.** The clients stop after three refusals in a row. The command then exits with 1, names the service and the resume command, and leaves the catalogue as the last complete chunk. A rerun uses the cache and continues.
- **Tags.** The committed file covers 12,528 films. The refresh applies a committed row when it exists; other new films get the fallback axes until U11 commits their rows.
- **Kids exclusion.** It rests on KTD8 only, not on a rating or a guess.

### Data copies

| Folder in the worktree (git-ignored) | Content | Used by |
|---|---|---|
| `data/fresh/cat-d` | copy of one app backup | arm D guard, floor measurement |
| `data/fresh/cat-e` | copy of `cat-d` plus the refresh and the tags | arms E and F |
| `data/fresh/cache` | recorded responses (`CINEMATCH_CACHE_ROOT`) | U10, U11, rollout |

1. Before U10 the operator opens Admin, Backups, "Create backup" on the running app and passes the folder name `BK`. No unit writes to the running server. On 2026-12-22 the app listed no backups.
2. The backup does a checkpoint and copies the folder while writes are held, so it is consistent. A direct copy of the live folder is not.
3. `df -g .` shows free space; stop below 3 GB. One copy is about 420 MB.
4. `cp -cR <live data>/pglite-backups/BK data/fresh/cat-d`, then `cp -cR data/fresh/cat-d data/fresh/cat-e` (`cp -R` where cloning is not available).
5. The copies hold local profiles. They stay git-ignored and are deleted after the rollout.

### Assumptions

- The tagger of the committed file is available for the new films. When it is not, another model tags them, the row names it, and the anchor check of U11 decides.
- A judge that is neither the first nor the second tagger is available for U14.
- An additive field `fresh` on a pick in the existing recommend response is not an "API addition": the card needs it.
- "Something new" means a new release. Understood shows the reading, so a wrong one is visible.

### Sequencing

- U1 to U9 land the tools. U10 and U11 build the data and freeze arm E on the unchanged ranking. U12 and U13 change the parser and the engine. U14 scores. U15 writes the documents.
- Arm E is frozen before U13, so its picks cannot depend on the new rule.
- One agent does one unit, runs the quiet gate, commits and returns. Units run one after another; none runs in parallel.

---

## Implementation Units

| Unit | Title | Touches | Kind | Depends on |
|---|---|---|---|---|
| U1 | Date-bound test repair, in-range dependency updates | `package.json`, `package-lock.json`, one test file | code | - |
| U2 | Schema, request date, dated fixture | `src/db/`, `src/engine/types.ts`, `fixtures/catalog/` | code | U1 |
| U3 | Article-views client | `src/data/wikipedia/` | code | U1 |
| U4 | Fresh lane and refresh command | `src/data/wikidata/fresh.ts` | code | U2, U3 |
| U5 | Admin job and running-server path | `src/server/admin/`, `src/server/runtime.ts` | code | U4 |
| U6 | Untagged guard | `src/engine/filters.ts`, `src/server/candidates.ts` | code | U2 |
| U7 | Equal titles by popularity | `src/server/search.ts`, `src/server/text-names.ts` | code | U1 |
| U8 | Tag tools for new films | `src/data/axes/tagfile/` | code | U2 |
| U9 | Fresh candidates, fit test, evaluation tools | `src/engine/fresh.ts`, `src/server/candidates.ts`, `src/eval/` | code | U2, U6 |
| U10 | Catalogue E: floor and refresh | `src/data/wikidata/fresh.ts` (one constant), `eval/arms/` | data only | U4, U6, U7, U9, a backup |
| U11 | Tags for the new films, arm E frozen | `catalog/`, `eval/arms/` | data only | U8, U10 |
| U12 | Typed recency words | `eval/text/`, `src/server/parse-text.ts` | code | U2, U11 |
| U13 | Kept place, release reason, Fresh mark | `src/engine/`, `src/server/`, `src/components/` | code | U6, U9, U11, U12 |
| U14 | Arm F, judging, verdict, `moodTaste` | `eval/` | data only | U13 |
| U15 | README, About, NOTICE, CHANGELOG | documents | docs only | U14 |
| U16 | Tag age for minors | `src/engine/filters.ts`, `src/server/candidates.ts` | code | review of U1 to U15 |

### U1. Date-bound test repair, in-range dependency updates

- **Goal:** the quiet gate is green again, and the packages move inside their ranges before any other change (R42).
- **Requirements:** R42
- **Dependencies:** none
- **Files:** `package.json`, `package-lock.json`, `src/data/axes/tagfile/__tests__/run.test.ts`
- **Approach:** first, in its own commit, repair a unit test that fails on `main` by date. `run.test.ts` claims batches at the fixed time 2026-12-06 and later calls `claimNext` with the real clock, so the claim of batch 3 is stale since that day. Pass a fixed `now` just after the last fixed claim to the calls that have none. Then run `npm update` and keep every major version. `@electric-sql/pglite`, its vector companion, `secretlint` and `typescript` keep their exact versions. Install the browser build that the new `@playwright/test` names. Fix only what the update breaks.
- **Patterns to follow:** `.docs/solutions/` lesson on the PGlite companion pin.
- **Test scenarios:**
  - `run.test.ts` passes on today's date and does not depend on it.
  - `npm outdated` lists only major versions and pinned packages.
  - `git diff` shows no version change for the four pinned packages.
- **Verification:** the quiet gate prints PASS and `npm run build` succeeds with no server running from this checkout.
- **Next unit needs:** the installed lock file.

### U2. Schema, request date, dated fixture

- **Goal:** the data model and the test ground for a fresh film exist; no pick changes.
- **Requirements:** R1, R3
- **Dependencies:** U1
- **Files:** `src/db/schema.ts`, `drizzle/0008_fresh_films.sql`, `src/engine/types.ts`, `src/engine/fresh.ts` (new), `src/server/candidates.ts`, `src/config/env.ts`, `src/server/recommend-service.ts`, `src/db/load-fixture.ts`, `fixtures/catalog/films.jsonl`, `src/engine/__tests__/fresh.test.ts` (new), `src/server/__tests__/candidates.test.ts`
- **Approach:** add nullable `lane` (`fresh` or null), `views_30d`, `views_day` and `added_at` to `film`. Add release date, lane and a tagged flag to `Candidate`. Add optional `today` to the engine input. Put the window rule of R1 and KTD3 in `src/engine/fresh.ts` as the one owner. Read `CINEMATCH_TODAY` in the environment schema. Give the fixture films release dates; "Perfect Days" (2023) is fresh when the test date is 2024-06-01.
- **Test scenarios:**
  - With today 2026-12-22, a film released 23 months earlier is fresh.
  - A film released 25 months earlier is not fresh, and neither is one released a day later than today.
  - The window handles 29 February and month ends.
  - A 1 January date is not fresh.
  - A null date is not fresh.
  - The migration runs on a folder with rows and leaves the new columns null.
  - The snapshots `no-about-snapshot.json` and `no-viewer-snapshot.json` are unchanged.
- **Verification:** the quiet gate prints PASS with no snapshot change.
- **Next unit needs:** the column names, `today`, and the window function.

### U3. Article-views client

- **Goal:** one call returns the 30-day views of many articles, politely and from the cache when known.
- **Requirements:** R3
- **Dependencies:** U1
- **Files:** `src/data/wikipedia/views.ts` (new), `src/data/cache-root.ts`, `src/data/fixture-fetch.ts`, `src/data/wikipedia/__tests__/views.test.ts` (new), recorded answers beside the existing ones
- **Approach:** request 50 titles with `prop=pageviews`, follow `continue` until every title has an answer, and sum the 30 days that end yesterday. Follow redirects as the leads client does. Cache per article and end day.
- **Patterns to follow:** `src/data/wikipedia/client.ts` for serial requests, `maxlag`, `Retry-After` and the User-Agent; `RateLimitError` in `src/data/wikidata/client.ts`.
- **Test scenarios:**
  - Fifty titles over several continuation answers give fifty totals.
  - A missing article gives null, not 0.
  - A day with a null value counts as 0 and the total stands.
  - An answer without the last day gives the total over the days present and the true last day.
  - A 429 with `Retry-After` waits that long; three in a row raise the rate-limit error.
  - A second call with a different batch of the same titles sends no request.
- **Verification:** the quiet gate prints PASS without network.
- **Next unit needs:** the function signature and the cache folder name.

### U4. Fresh lane and refresh command

- **Goal:** `npm run fresh:refresh` adds the talked-about fresh films to a data folder.
- **Requirements:** R2, R3, R4
- **Dependencies:** U2, U3
- **Files:** `src/data/wikidata/fresh.ts` (new), `src/data/wikidata/queries.ts`, `src/data/wikidata/extra.ts`, `package.json`, `src/data/wikidata/__tests__/fresh.test.ts` (new), `src/data/wikidata/__tests__/queries.test.ts`
- **Approach:** read candidates by month, read views for stored fresh films and candidates, admit by the rule of "Data", and add through `addFilms`. Give `addFilms` a step name, so the refresh cursor does not touch the animated list's cursor. Apply committed tag rows to added films. Run `derive` once, only when a film was added. Print the counts that R3 and AE11 name. Options: `--dir <folder>`, `--day <date>`, `--floor-report`, `--coverage-report <month>`. The floor report prints quantiles of stored fresh films and no title. The coverage report reads the month's 1,000 most viewed articles in one request and lists the fresh films that are missing, with the reason.
- **Patterns to follow:** the chunked, resumable `addFilms`; the lessons on recorded responses and on fallback writes that clear tag columns.
- **Test scenarios:**
  - A film above the floor enters with lane `fresh`, views, day and added date.
  - A film below the floor does not enter.
  - A film whose earliest date is before the window does not enter, although a later date is inside it.
  - With 301 qualifying films, the 300 most viewed enter, and a second run on the same day adds 0.
  - A run that stopped after 100 films adds at most 200 more on the same day.
  - The coverage report on a recorded top list names a missing fresh film and a fresh film without a runtime.
  - A film that the sitelink selection stored gets views and keeps a null lane.
  - Covers AE11. A second run on the same day adds 0 films and skips `derive`.
  - A stop after the first chunk resumes at the second.
  - A refused query leaves the film count unchanged and exits with 1.
  - A stored 1 January date becomes the precise date of the same year.
- **Verification:** the quiet gate prints PASS; the command runs end to end on the fixture with recorded answers.
- **Next unit needs:** the exported refresh function with its log and cancel hooks.

### U5. Admin job and running-server path

- **Goal:** the refresh runs from Admin and from the command while the server is up.
- **Requirements:** R4
- **Dependencies:** U4
- **Files:** `src/server/admin/job-kinds.ts`, `src/server/runtime.ts`, `src/db/server-marker.ts` (new), `src/data/wikidata/fresh.ts`, `src/server/admin/__tests__/fresh-refresh.test.ts` (new), `e2e/admin-jobs.spec.ts`
- **Approach:** register the job kind `fresh-refresh` with the automatic backup and the per-job cache. Write the marker of KTD11 when the runtime opens a PGlite folder and remove it on close. The command checks that the process id is alive with signal 0, which ends nothing.
- **Patterns to follow:** `registerJobKind`, `withFreshCache` and `afterFacts` in `src/server/admin/job-kinds.ts`.
- **Test scenarios:**
  - With a live marker the command posts one job, prints its log and exits 0 when it is done.
  - A failed job makes the command exit 1.
  - A stale marker (dead process id) is ignored and the folder opens.
  - The default port answers and no marker exists: the command refuses and explains.
  - Admin access off: exit 2 with the setting's name.
  - Another job is running: the command prints its name and exits 1.
  - Cancel stops between chunks and leaves a consistent catalogue.
  - Browser: the job appears in Admin, runs on recorded answers and shows its counts.
- **Verification:** the quiet gate prints PASS; `bash scripts/e2e.sh admin-jobs` passes on port 4317.
- **Next unit needs:** nothing.

### U6. Untagged guard

- **Goal:** no untagged fresh-lane film reaches a minor or a With-kids request.
- **Requirements:** R5
- **Dependencies:** U2
- **Files:** `src/engine/filters.ts`, `src/server/candidates.ts`, `src/engine/__tests__/kids-rule.test.ts`, `src/server/__tests__/candidates.test.ts`
- **Approach:** add the filter of KTD8 beside the kids and age rules, and mirror it in `suitabilitySql`. Change no line of the existing rules.
- **Test scenarios:**
  - Covers AE4. An untagged lane film is absent from a With-kids request; the same film with a tag follows the kids rules.
  - A viewer aged 17 does not get an untagged lane film; a viewer aged 18 does.
  - A viewer without a year of birth gets it on a request without kids.
  - A row with a family flag but no age counts as untagged.
  - Engine and SQL agree on every combination of lane, family, age and rating, null values included.
  - An untagged film with a null lane follows today's rules.
- **Verification:** the quiet gate prints PASS; no snapshot changes.
- **Next unit needs:** nothing.

### U7. Equal titles by popularity

- **Goal:** one rule orders films with the same title everywhere (KTD10).
- **Requirements:** R39
- **Dependencies:** U1
- **Files:** `src/server/search.ts`, `src/server/text-names.ts`, `src/server/films.ts`, `src/server/__tests__/search.test.ts`, `src/server/__tests__/text-names.test.ts`
- **Approach:** load `quality` into the title index. Order each equal-title group once when the index is built, and let search, the title resolver and the "which film" choice read that rank. A pairwise comparison with a tolerance is not transitive, so the group order is computed, not compared. Check `src/server/films.ts` for lists where equal titles fall back to the item number.
- **Test scenarios:**
  - Counts 43 and 41 with the higher quality on 41: the film with 41 comes first.
  - Counts 60 and 41: the film with 60 comes first whatever the quality.
  - Counts 100, 92 and 85: the first two are ordered by quality, the third is last.
  - Equal counts and quality: the lower item number comes first.
  - Films with different titles keep today's order.
  - "like Ghost in the Shell" and the search box give the same first film.
- **Verification:** the quiet gate prints PASS. U10 runs `npm run eval:text` on `cat-d` and lists the groups whose order changed.
- **Next unit needs:** nothing.

### U8. Tag tools for new films

- **Goal:** the offline tools can tag only the films without a committed row and merge the result.
- **Requirements:** R5
- **Dependencies:** U2
- **Files:** `src/data/axes/tagfile/export.ts`, `src/data/axes/tagfile/assemble.ts`, `src/data/axes/tagfile/validate.ts`, `src/data/axes/tagfile/__tests__/new-films.test.ts` (new)
- **Approach:** `tags:export --untagged` writes a run folder with the films that have no committed row, plus up to 40 anchors drawn from committed rows. The present exporter puts 2 anchors in a batch and refuses a small run, so this mode spreads the anchors evenly, with a batch size of 40 and at most 10 anchors in a batch. `tags:assemble --merge` adds the new rows and applies KTD12. `tags:validate --merge-check` scores the anchors against their committed rows.
- **Test scenarios:**
  - The export holds only films without a row, and the anchors.
  - An export of 300 films holds all 40 anchors; an export of 20 films holds 10 and does not refuse.
  - The merge leaves every committed line byte-identical.
  - The merge refuses while a new film has no accepted row.
  - Two taggers with ages 8 and 11 give 11; one `fam` 1 and one 0 give 0.
  - The merge refuses a kids-relevant film without a second rating.
- **Verification:** the quiet gate prints PASS.
- **Next unit needs:** the three commands.

### U9. Fresh candidates, fit test, evaluation tools

- **Goal:** every number of the "Verification Contract" comes from a committed command before a new pick exists, and the counts use the same fit test that ships.
- **Requirements:** R6, R10, R41
- **Dependencies:** U2, U6
- **Files:** `src/engine/fresh.ts`, `src/engine/memory-source.ts`, `src/engine/types.ts`, `src/server/candidates.ts`, `src/server/__tests__/candidates.test.ts`, `src/engine/__tests__/fresh.test.ts`, `src/eval/arms.ts`, `src/eval/gate.ts`, `src/eval/fresh.ts` (new), `src/eval/__tests__/arms.test.ts`, `src/eval/__tests__/fresh.test.ts` (new)
- **Approach:** build the fresh-candidate read of KTD5 on both candidate sources, with the admin-hidden films left out, and the fit test of KTD6 in `src/engine/fresh.ts`. The ranking does not call them yet. Then add the arms E, F, F-taste0 and F-taste2. An arm file may hold a request date and a weight override; files without them serialise as before. Add the F against D gate lines with the constants of the thresholds table, the E against D report, pool round 3 and the fresh report. Make `--kids-ages` list the With-kids picks of D and F that have no age yet, and make `--score` apply the kids limits to F. Add `--fresh-counts`, which prints per mood how many fresh films qualify under that fit test at sizes 30 and 90, and no title.
- **Patterns to follow:** `gateLines`, `score`, `poolKeyPath` and the seeds in `src/eval/arms.ts`.
- **Test scenarios:**
  - Both candidate sources return the same fresh films, without hidden, future or unsuitable ones.
  - A fresh film at the lowest mood component of the set qualifies; one just below does not.
  - A constraints-only request compares quality.
  - A new With-kids pick of F is listed for an age; without an age it fails G8.
  - Serialising arm D gives the committed bytes.
  - A lower bound of -0.049 passes and -0.051 fails, on each set.
  - Coverage 0.949 gives void; 47 of 60 controls gives void.
  - One untagged lane film in a kids list fails the gate.
  - The fresh report counts cards one and two only.
  - The judge file holds no arm name, and an existing label cannot be changed by an ingest.
- **Verification:** the quiet gate prints PASS; `git diff eval/` is empty.
- **Next unit needs:** the commands named in the "Verification Contract"; U13 reuses the read and the fit test.

### U10. Catalogue E: floor and refresh

- **Goal:** `data/fresh/cat-e` holds the refreshed catalogue, and the floor was fixed first.
- **Requirements:** R2, R3, R4, R5
- **Dependencies:** U4, U6, U7, U9, and the backup of "Data copies"
- **Files:** the floor constant in `src/data/wikidata/fresh.ts`, `eval/arms/fresh-rule.json` (new)
- **Approach:** data only. In this order:
  1. Make the copies and run the arm D guard on `cat-d`.
  2. Run the floor report on `cat-d`, apply KTD2 and commit the constant. No candidate list has been read yet.
  3. Run the refresh on `cat-e` with a fixed `--day`, and record the day and the counts in `fresh-rule.json`.
  4. Run it again for AE11.
  5. Run the coverage report for the last full month (R2) and record the fresh films without a runtime.
  6. Check that With-kids and minor picks on `cat-e` hold 0 untagged films while the new films are still untagged.
  7. Run `npm run eval:text` on `cat-d`, list the equal-title groups whose order changed (U7), and report which "Ghost in the Shell" comes first (KTD10).
- **Test scenarios:** none; the unit runs existing commands.
- **Verification:** the guard prints an identical arm D; the second refresh adds 0; no admitted film is older than the window; every R2 film with a runtime is stored; 0 untagged films in kids and minor picks.
- **Next unit needs:** `cat-e`, the day, the count of new films.
- **As built, guard D (decided before the floor was measured, and before any admitted fresh film or any arm E or F pick was looked at):**
  - What differed: on `cat-d` the strict guard printed identical picks, a different top-20 file and a different catalogue checksum, and exited with 1.
  - Evidence: the committed checksum is `1ca42eb70dc993c7cc50ebab1dcf26e7`, the copy has `1a2a3d9f084726a15960ceaffb998668`. With that one field set aside, `D.json` and `D.top20.json` are byte-identical, so every pick, every top-20 film and every score is equal.
  - Probable cause: the running catalogue was rebuilt after the freeze. Its new films and its tags have times of 2026-12-04 08:49 to 08:50 UTC, the freeze was committed at 07:31 UTC, and the checksum reads the row times. The catalogue that arm D was frozen on no longer exists, so the columns were not compared.
  - Decision: guard D is satisfied on this copy. Its purpose is that the baseline arm reproduces on the working catalogue. No threshold, label or pick changes. The decision also holds for the guard D run in U14.
  - `--guard <arm> --checksum-apart` compares the picks and the top 20 with scores, and reports the checksum. The strict mode stays the default.
- **As built, catalogue E:** the numbers are in `eval/arms/fresh-rule.json`.
  - Day: 2026-12-23 (UTC) for the floor report and the refresh. 2026-12-22 had no counts yet, so every sum covers the 29 days from 2026-11-23 to 2026-12-21, not 30. The rule of KTD2 is applied unchanged.
  - Floor: the median of 226 stored fresh films is 53,863 views, so the floor is 54,000. It was committed before the refresh ran.
  - Refresh: 1,021 candidates, 56 at or above the floor, 56 added (release dates 2025-03-30 to 2026-12-14); the daily cap was not reached. The second run added 0 and did not derive. Three stored films got a more precise date. The catalogue holds 12,584 films, 282 of them fresh.
  - Coverage of November 2026: 57 fresh films among the 1,000 most viewed articles, 43 stored. The other 14 have no runtime on Wikidata; none is missing for another reason.
  - Untagged fresh-lane films in the 48 With-kids and minor lists: 0, with and without the request date, while all 56 new films are untagged.
  - Equal titles on `cat-d`: the first film changed in 40 of 494 groups. "Ghost in the Shell" now gives 1995 before 2017 (41 and 43 sitelinks, quality 0.848 and 0.532).

### U11. Tags for the new films, arm E frozen

- **Goal:** every film of catalogue E has a committed tag, and arm E exists before the ranking changes.
- **Requirements:** R5, R10
- **Dependencies:** U8, U10
- **Files:** `catalog/film-tags.jsonl`, `catalog/film-tags-report.txt`, `eval/arms/E.json`, `eval/arms/E.top20.json`, `eval/arms/fresh-rule.json`
- **Approach:** data only. Export, tag, rate the kids-relevant films a second time, validate, merge, apply, derive. The run passes when the anchors agree within one level on at least 95% and exactly on at least 70% of their axis values. A failed run is tagged once more by a new session; a second failure leaves the new films untagged and hidden from minors, and the evaluation goes on. Freeze arm E. Run `--fresh-counts`, fix the set size by KTD6 and write it to `fresh-rule.json`.
- **Test scenarios:** none; the unit runs existing commands.
- **Verification:** the merge check prints GO or the recorded fallback; the committed rows of the 12,528 films are byte-identical; arm E and the set size are committed.
- **Next unit needs:** the set size and arm E.
- **As built:** the numbers are in `eval/arms/fresh-rule.json`.
  - Tags: 56 new films in 2 batches with 20 anchors, by the model of the committed rows. Both batches were accepted at the first save. All 56 films were tagged from the text alone.
  - Merge check: anchors within one level 100.0% of 80 axis values, exact 92.5%, GO. No second run was needed.
  - Second rating: 10 films. The family flag agreed on all 10. The merged age is the first tagger's or, for two films, the higher second one. 3 of the 56 are family films.
  - The 12,528 committed rows are byte-identical. `cat-e` has a tag row for each of its 12,584 films and is derived again.
  - Arm E is frozen on `cat-e` without a request date; the strict guard E prints identical.
  - Set size: at 30, 11 of 12 moods have a qualifying fresh film (at 90, 12 of 12), so it stays 30. `calm_beautiful` has none at 30.

### U12. Typed recency words

- **Goal:** "new comedy" and "a comedy from 2025" bound the release date.
- **Requirements:** R9
- **Dependencies:** U2, U11
- **Files:** `eval/text/phrases.jsonl`, `src/eval/text.ts`, `src/server/parse-text.ts`, `src/server/recommend-service.ts`, `src/engine/types.ts`, `src/engine/filters.ts`, `src/server/candidates.ts`, `src/components/UnderstoodChips.tsx`, `src/i18n/`, `src/server/__tests__/parse-text.test.ts`, `src/server/__tests__/candidates.test.ts`
- **Execution note:** two commits. The first adds the cases only and shows that they fail; the second changes the parser.
- **Approach:** read the words by KTD9 beside the decade rule. A recency word becomes a release window filter with the rule of `src/engine/fresh.ts`; a year becomes the existing year range. The parser returns the word, and the service turns it into dates from the request date. The filter exists in the engine and in SQL. The chip shows "Released since December 2024" or "From 2025".
- **Test scenarios:**
  - Covers AE9. "new comedy", "recent thrillers", "latest horror" and "something new" give the window; "a comedy from 2025", "this year" and "last year" give the year.
  - Covers AE10. The four texts give no release bound.
  - "2001: A Space Odyssey", "Blade Runner 2049" and "New York, New York" read as titles.
  - "her 2 new kids" and "I am new here" give no bound.
  - "from 2010 to 2015" stays unread and shows as unread.
  - "new" with a decade keeps the decade and drops "new".
  - A bound with fewer than five films returns those films and no older one.
  - Engine and SQL agree on null dates and on 1 January.
  - The frozen parses change for no text outside `X7_ALLOWED`; a needed entry names its text.
- **Verification:** the quiet gate prints PASS; `npm run eval:text` on `cat-e` passes; the first commit precedes the second.
- **Next unit needs:** the release bound on the request, which turns the kept place off.

### U13. Kept place, release reason, Fresh mark

- **Goal:** a mood request shows a fresh film in the first two cards and says when it was released.
- **Requirements:** R6, R7, R8
- **Dependencies:** U6, U9, U11, U12
- **Files:** `src/engine/mmr.ts`, `src/engine/recommend.ts`, `src/engine/weights.ts`, `src/engine/reasons.ts`, `src/server/candidates.ts`, `src/server/recommend-service.ts`, `src/server/reason-templates.ts`, `src/server/reason-line.ts`, `src/server/films.ts`, `src/components/FilmCard.tsx`, `src/i18n/`, `src/engine/__tests__/fresh-place.test.ts` (new), `src/server/__tests__/reason-line.test.ts`, `e2e/picks.spec.ts`
- **Approach:** wire the read and the fit test of U9 into the ranking and add the step of KTD7, with the set size of `fresh-rule.json` as a constant. The kept-place step reports which film it brought in, and only that film gets the release fact. The release fact always leads the reason line: "Released in October 2026." The mark is the word "Fresh" beside the year in the card's facts line, for every film inside the window. Move the engine version to `engine-5`.
- **Patterns to follow:** `keepTastePick` and `keepStatedEras` for a swap under the caps; the `close_mood` fact for a leading reason.
- **Test scenarios:**
  - Covers AE1. With `today`, a qualifying fresh film is at card one or two, and the other four are four of today's five.
  - Covers AE2. Without a qualifying film the list is identical.
  - Covers AE3. Stated eras without the newest give an identical list; eras with the newest allow the place.
  - Covers AE12. A fresh film that the score placed moves up without a release reason.
  - The film leads when its mood component is at least that of the first pick, else it is second.
  - A request with years, a release bound, a seed, a person or a topic gives an identical list with and without `today`.
  - The era cap holds after the swap; when no fresh film has a legal swap, the list is identical.
  - The best fresh film has no legal swap and the second has one: the second enters.
  - A request with constraints only: a fresh film of lower quality than the first pick is second.
  - The one taste pick and the stated-era quota survive the swap.
  - Property over random profiles and requests: the film passes every filter, the list has no duplicate and keeps its length.
  - Without `today` the engine gives the frozen snapshots byte for byte.
  - Browser, test date 2024-06-01: a mood that "Perfect Days" fits shows it in the first two cards with the mark and the reason; a card outside the window has neither.
- **Verification:** the quiet gate prints PASS; `bash scripts/e2e.sh picks` passes; the guards print identical arms D and E.
- **Next unit needs:** the engine as committed. No arm F pick is printed in this unit.
- **As built:**
  - A film marked "not this" neither takes the kept place nor moves up to it.
  - With the kids fill on, only films that fit the asked mood count for the place.
  - The reason text has no full stop, as every other reason: "Released in October 2026". The optional rewording skips that line, so the release stays first.
  - The browser test runs on the harness's second server, whose request day is 2024-06-01 (project `dated`); every other spec stays undated, except the token spec that shares this server.
- **Removed after U14:** the kept place, the release fact and its reason text failed the mood line and are out of the code. The Fresh mark and the request date stay. The engine version is `engine-4` again: the ranking equals the one on main apart from the untagged guard, as arm E. The `dated` browser test now asserts equal picks with and without a request day, and the mark on a fresh film.
- **Tool change with the removal:** `--fresh-counts` is gone with the fit test. `--guard` takes `--day`. Freezing and guarding no longer read the labels, because the labels of round 3 name films that the catalogue of arm D does not hold.

### U14. Arm F, judging, verdict, `moodTaste`

- **Goal:** the verdict on the fresh rule under the fixed thresholds.
- **Requirements:** R6, R7, R10, R41
- **Dependencies:** U13
- **Files:** `eval/arms/F*.json`, `eval/arms/pool-key-3.json`, `eval/golden/labels.jsonl`, `eval/golden/mood-labels.jsonl`, `eval/golden/relevance-labels.jsonl` (new rows only), and "Evaluation as built" in this plan
- **Approach:** data only. Follow "Evaluation method" step by step and change no source file, except under the two fixed rules there.
- **Test scenarios:** none; the unit runs existing commands.
- **Verification:** every gate line is OK, or the failure rule that applies is recorded with its numbers.
- **Next unit needs:** the numbers for README and CHANGELOG.

### U15. README, About, NOTICE, CHANGELOG

- **Goal:** the documents say what the code does and where the data come from.
- **Requirements:** R38 (data table part), R40, R41
- **Dependencies:** U14
- **Files:** `README.md`, `NOTICE`, `CHANGELOG.md`, `src/i18n/en.ts` (the About text), `src/components/AboutContent.tsx`, `e2e/picks.spec.ts` (the About credits test)
- **Approach:** docs only.
  - README "Data and licences": a row "Wikimedia article views (English Wikipedia)", used for "which new films enter the catalogue", CC0 1.0, not in the repository. The access is one request at a time with a User-Agent.
  - README "How the algorithm works": the kept place, its fit rule and when it is off.
  - README "Quality": arms E and F, the fresh share of the first two cards, the `moodTaste` record.
  - README "Typed requests": the recency words. README "Admin" and "What stays in the terminal": the refresh job and command, and the automatic backup of about 420 MB per job, five kept.
  - About: one sentence for the article views and their licence.
  - README "Limitations": films enter with at least 16 sitelinks and animated films with at least 20; the fresh lane is the exception; a film without a runtime on Wikidata is absent; a festival date can count as the release; new films without tags are hidden from minors.
  - CHANGELOG "Unreleased", Added: "Fresh films: the refresh adds new releases that people read about, and mood picks keep one place for a film from the last two years, with its release month." and "Typed requests read \"new\", \"recent\", \"latest\" and a year."
  - CHANGELOG "Unreleased", Changed: "Films with equal titles are ordered by popularity, then acclaim." and "Dependencies updated within their ranges."
- **Test scenarios:** none; no behaviour changes.
- **Verification:** the quiet gate prints PASS; every number equals its command output.

### U16. Tag age for minors

- **Goal:** a viewer under 18 never gets a film with a tag age above their own, whatever its rating and intensity. The review of this pull request found the gap; it is older than this work.
- **Dependencies:** U6
- **Files:** `src/engine/filters.ts`, `src/server/candidates.ts` and their tests, `README.md`, `CHANGELOG.md`
- **Approach:** one condition, `tagAgeFits` in the engine and `tagAgeSql` in SQL, in front of the teen rule and the child rule. Both rules only become stricter. A row without a tag age keeps its behaviour. The With-kids rule and the untagged guard do not change.
- **As built, the effect on `cat-e`** (12,584 films, documentaries included; the engine and SQL give the same sets and no film is added). "Rated" means that the film has a rating age:

| Age | Shown before | Shown now | Hidden | Unrated / rated | Best-known examples (tag age) |
|---|---|---|---|---|---|
| 13 | 7,390 | 5,624 | 1,766 | 1,522 / 244 | Bad Cat (17), Shakespeare in Love (15), Million Dollar Baby (15), Casino Royale (15), Love Actually (16) |
| 15 | 7,390 | 6,433 | 957 | 890 / 67 | Bad Cat (17), Love Actually (16), The Usual Suspects (16), La Dolce Vita (16), Pretty Woman (16) |
| 17 | 9,269 | 8,840 | 429 | 82 / 347 | Pulp Fiction, Fight Club, Apocalypse Now, The Departed, Inglourious Basterds (all 18) |

- **As built, the child rule:** it read the tag age only for a row with a family flag. A row with a tag age and no flag passed as untagged. No film of `cat-e` has such a row, so no pick changes; the fix closes the case.
- **As built, age evaluation on `cat-e`:** P1 150/150 for ages 14 and 17 and 75/75 for age 9; P3 and P4 OK; P2 holds for every birth year. The lists of ages 14 and 17 changed, because hidden films leave their places to the next ones.

---

## Verification Contract

### Per unit

`bash scripts/gate.sh` prints PASS before each commit.
A unit that changes a browser spec also runs that spec alone, once, on ports 4317 and 4318.

### Arms

| Arm | Catalogue | Rules | State |
|---|---|---|---|
| D | `wd-2026-12-04` | engine-4 | frozen, `eval/arms/D.json` byte-identical |
| E | `cat-e` | as D, plus the untagged guard; no request date | frozen in U11 |
| F | `cat-e` | R6 to R8, request date = the day of U10 | frozen in U14; a record, its rule is removed |
| F-taste0, F-taste2 | `cat-e` | as F with `moodTaste` 0 and 0.2 | frozen in U14; a record |

### Thresholds, fixed on 2026-12-22 before any new pick exists

| # | Check | Passes when | Effect |
|---|---|---|---|
| G1 | Label coverage, each arm and set | at least 0.95 | else void |
| G2 | Agreement on the 60 controls | at least 48 of 60 | else void |
| G3 | F minus D, precision at 5, lower bound of the paired bootstrap interval, main set | at least -0.05 | blocks |
| G4 | The same on the mood set | at least -0.05 | blocks |
| G5 | F minus D, mean, relevance set | at least -0.03 | blocks |
| G6 | R6 property | every bare mood with a qualifying fresh film that keeps the caps shows one at card one or two | blocks |
| G7 | R7 property | every query outside the rule has equal picks with and without the request date | blocks |
| G8 | Kids, 12 moods, top 10, With-kids | 0 picks with a rating age above 8 or a second-tagger age above 9 | blocks |
| G9 | Untagged fresh-lane films in With-kids and minor picks | 0 | blocks |
| G10 | Outcome | at least 10 of the 12 bare moods, "funny" included, have a fresh film at card one or two | success criterion; a miss stops the pull request at a report |
| G11 | Frozen data | arm D bytes and every existing label unchanged | blocks |

Reported, not blocking: E minus D on each set, precision at 2, the fresh share of the 24 first-two cards, the first pick of "funny", the precision of the brought-in films alone.

The bootstrap has 10,000 resamples and seed 46, as before.
G4 is strict: with 24 mood queries it passes when about 3 or fewer of the brought-in films miss.

### Evaluation method

1. Run the guards for D on `cat-d` and for E on `cat-e`: `npm run eval:arms -- --guard <arm> --dir <folder>`. Both print an identical arm. Guard D runs with `--checksum-apart`, for the reason in U10 "As built, guard D".
2. Freeze F, F-taste0 and F-taste2 on `cat-e`, and commit them before any film title is read.
3. Build pool round 3: every (query, film) pair in the top 5 of E, F, F-taste0 or F-taste2 without a label, plus the same 60 controls, shuffled with seed 45.
4. One judge labels the pool in fresh sessions. The judge is neither the first nor the second tagger, works from the instructions of the earlier rounds, and sees the request and the film facts. The judge file names no arm, no score, no tag and no control. The judge does not see this plan.
5. Ingest the labels as provisional rows. The tool refuses to change or repeat a label. Commit the pool key after scoring.
6. Read the kids ages of new kids picks, then score. Record all gate lines in "Evaluation as built".
7. `moodTaste`: compare each variant with F. The value changes only when the lower bound of the variant minus F is above 0 on the mood set and at least -0.05 on the main set. Then the guards of D and E and the engine snapshots pin `moodTaste` 0.1 as an override, so they still compare the frozen bytes. F is frozen again with the new value and scored from the same labels. Otherwise 0.1 stays and the record names the three results.

### Failure rules

- **Void (G1, G2):** one new judging round with control seed 47. Void again: stop and report.
- **G3 or G4 fails and E minus D fails the same bound:** the catalogue is the cause. Stop and report; the remedy below does not apply.
- **G3 or G4 fails otherwise:** one remedy, fixed here. The fit floor of KTD6 becomes the median mood component of the set instead of the lowest. Freeze F again, judge only the new pairs, score once. A second failure: stop and report; the kept place does not ship.
- **G5 fails:** stop and report. The kept place is off on topic queries, so the catalogue is the cause.
- **G6 to G9 or G11 fails:** a defect. Fix the code, freeze F again, and repeat from step 1.
- **G10 fails alone:** no tuning. Stop and report the counts per mood.

### Evaluation as built

**Verdict: the kept place does not pass.** The mood line (G4) failed, the one fixed remedy was applied, and it failed again. The rule for this case is "stop and report; the kept place does not ship".

**Outcome: the kept place is removed and the rest ships.**

| Fit floor | F minus D on the mood set | Limit for the lower bound | G4 |
|---|---|---|---|
| lowest of the set | -0.025 [-0.058, 0.000] | -0.05 | FAIL |
| median of the set (the one remedy) | -0.042 [-0.083, 0.000] | -0.05 | FAIL |

- Removed: the ranking step, its fit test and floor, the read of fresh candidates, the release reason line, and their tests. There is no switch for it.
- Ships: the fresh lane and its refresh job, article views and their floor, the tags of the new films, the untagged guard, the typed recency words and the release bound, the Fresh mark, and the equal-title order.
- The ranking that ships is arm E. The guard of E on `cat-e` prints identical picks, top 20 and checksum without a request date and with 2026-12-23. The request date changes 0 of 92 golden queries.
- **The success line is not met in this pull request.** G10 asks for a fresh film in the first two cards on at least 10 of 12 bare moods. The ranking that ships shows one on 0 of 12. On a mood tap a fresh film appears only when its score alone brings it in; typed recency words and search reach the fresh films directly.
- G7, G8, G9 and G11 are OK for the ranking that ships; G7 now covers every golden query, and G8 covers the picks of E and F. G6 tested the removed rule and is no longer printed. `--score` still ends with `gate: FAIL`, because it reads G4 from the frozen arm F.
- The files of F, F-taste0 and F-taste2 and the labels of rounds 3 and 4 stay as the record. The tool refuses to freeze or guard these arms, because the engine no longer holds their rule. Commit `8c91ed3` holds the first freeze and `1577a47` the second.
- After the review of this pull request the parser also reads adjectives between "new" and the genre, and sets no bound for a refused year or refused new films. `eval:text` on `cat-e`: X4 77/77 phrases, X5 181/181 picks of 38 bound cases, X7 35/35 with no new allowed difference.
- Future work: another rule for fresh films on mood requests, with its thresholds fixed in its own plan before any pick is seen.

The rest of this section is the record of the experiment.

- Guards before each freeze: D (`--checksum-apart`) and strict E identical.
- The record of the earlier rounds calls the judge only "small agent" and names no model. The judge here is a larger model that is neither the first nor the second tagger, with the unchanged instructions. Labels of this round and of the earlier ones may differ in strictness for that reason.
- The judge got a neutral folder with the instructions and its rows only: two sessions for round 3, one for round 4.
- Round 3: 69 pairs, controls 52 of 60 (binding). Round 4: 24 pairs, the same 60 controls, 50 of 60. New rows: 93 (main 45, relevance 2, mood 46). No earlier row changed.
- The second-tagger ages of the earlier evaluation were no longer on disk, so the second tagger aged all With-kids picks of D and F again: 127 films, 67 of them picks. The second freeze added no pick without an age.
- F-taste0 and F-taste2 were frozen again together with F, so that all three share one floor.

First score, floor = lowest mood component of the set:

```text
pooled labels
arm      set        engine P@5  coverage  popular  genre
D        main       0.854       1.000     0.188    0.600
D        relevance  0.740       1.000       -        -
D        mood       0.933       1.000       -        -
E        main       0.854       1.000     0.188    0.588
E        relevance  0.740       1.000       -        -
E        mood       0.933       1.000       -        -
F        main       0.854       1.000     0.188    0.588
F        relevance  0.740       1.000       -        -
F        mood       0.908       1.000       -        -
F-taste0 main       0.854       1.000     0.188    0.588
F-taste0 relevance  0.750       1.000       -        -
F-taste0 mood       0.908       1.000       -        -
F-taste2 main       0.846       1.000     0.188    0.588
F-taste2 relevance  0.740       1.000       -        -
F-taste2 mood       0.892       1.000       -        -

bootstrap main: E - D 0.000 [0.000, 0.000]
bootstrap relevance: E - D 0.000 [0.000, 0.000]
bootstrap mood: E - D 0.000 [0.000, 0.000]
bootstrap main: F - D 0.000 [-0.021, 0.021]
bootstrap relevance: F - D 0.000 [0.000, 0.000]
bootstrap mood: F - D -0.025 [-0.058, 0.000]
bootstrap main: F-taste0 - F 0.000 [0.000, 0.000]
bootstrap relevance: F-taste0 - F 0.010 [0.000, 0.030]
bootstrap mood: F-taste0 - F 0.000 [-0.025, 0.025]
moodTaste 0: the present value stays
bootstrap main: F-taste2 - F -0.008 [-0.025, 0.000]
bootstrap relevance: F-taste2 - F 0.000 [0.000, 0.000]
bootstrap mood: F-taste2 - F -0.017 [-0.050, 0.000]
moodTaste 0.2: the present value stays
P@2 main: D 0.938, E 0.938, F 0.917, F-taste0 0.917, F-taste2 0.906
P@2 relevance: D 0.800, E 0.800, F 0.800, F-taste0 0.800, F-taste2 0.800
P@2 mood: D 0.917, E 0.917, F 0.875, F-taste0 0.854, F-taste2 0.854
films F brings in, main: 25 of 29 fit
films F brings in, relevance: 0 of 0 fit
films F brings in, mood: 17 of 21 fit
fresh films in the first 2 cards of the bare moods: 11/24
  cozy             1
  funny            1
  feel_good        1
  romantic         1
  adrenaline       1
  tense            1
  scary            1
  mind_bending     1
  moving           1
  dark_gritty      1
  epic             1
  calm_beautiful   0
first pick of "funny": The Naked Gun (2025)

coverage >= 0.95 in every arm and set: OK
controls 52/60 agree (>= 48): OK
main P@5 F - D +0.000 [-0.021, +0.021], lower bound >= -0.05: OK
mood P@5 F - D -0.025 [-0.058, +0.000], lower bound >= -0.05: FAIL
relevance P@5 F - D +0.000 [+0.000, +0.000], mean >= -0.03: OK
fresh place: 0 moods have a film for it and show none in the first 2 cards: OK
outside the rule: 0 of 35 queries change with the request date: OK
kids: 0 With-kids picks of arm F above the limits: OK
untagged: 0 untagged fresh-lane films in lists for children: OK
fresh moods: 11/12 show a fresh film in the first 2 cards (>= 10, "funny" included): OK
frozen data: 0 changes in arm D and the labels before this work: OK
gate: FAIL
```

E minus D is zero on every set, so the catalogue is not the cause and the remedy applies.

Second score, floor = median mood component of the set:

```text
pooled labels
arm      set        engine P@5  coverage  popular  genre
D        main       0.854       1.000     0.188    0.600
D        relevance  0.740       1.000       -        -
D        mood       0.933       1.000       -        -
E        main       0.854       1.000     0.188    0.588
E        relevance  0.740       1.000       -        -
E        mood       0.933       1.000       -        -
F        main       0.842       1.000     0.188    0.588
F        relevance  0.740       1.000       -        -
F        mood       0.892       1.000       -        -
F-taste0 main       0.842       1.000     0.188    0.588
F-taste0 relevance  0.750       1.000       -        -
F-taste0 mood       0.892       1.000       -        -
F-taste2 main       0.833       1.000     0.188    0.588
F-taste2 relevance  0.740       1.000       -        -
F-taste2 mood       0.875       1.000       -        -

bootstrap main: E - D 0.000 [0.000, 0.000]
bootstrap relevance: E - D 0.000 [0.000, 0.000]
bootstrap mood: E - D 0.000 [0.000, 0.000]
bootstrap main: F - D -0.012 [-0.033, 0.008]
bootstrap relevance: F - D 0.000 [0.000, 0.000]
bootstrap mood: F - D -0.042 [-0.083, 0.000]
bootstrap main: F-taste0 - F 0.000 [0.000, 0.000]
bootstrap relevance: F-taste0 - F 0.010 [0.000, 0.030]
bootstrap mood: F-taste0 - F 0.000 [-0.025, 0.025]
moodTaste 0: the present value stays
bootstrap main: F-taste2 - F -0.008 [-0.025, 0.000]
bootstrap relevance: F-taste2 - F 0.000 [0.000, 0.000]
bootstrap mood: F-taste2 - F -0.017 [-0.050, 0.000]
moodTaste 0.2: the present value stays
P@2 main: D 0.938, E 0.938, F 0.865, F-taste0 0.865, F-taste2 0.854
P@2 relevance: D 0.800, E 0.800, F 0.800, F-taste0 0.800, F-taste2 0.800
P@2 mood: D 0.917, E 0.917, F 0.833, F-taste0 0.813, F-taste2 0.813
films F brings in, main: 13 of 21 fit
films F brings in, relevance: 0 of 0 fit
films F brings in, mood: 11 of 17 fit
fresh films in the first 2 cards of the bare moods: 9/24
  cozy             1
  funny            0
  feel_good        1
  romantic         1
  adrenaline       0
  tense            1
  scary            1
  mind_bending     1
  moving           1
  dark_gritty      1
  epic             1
  calm_beautiful   0
first pick of "funny": Wallace & Gromit: The Curse of the Were-Rabbit (2005)

coverage >= 0.95 in every arm and set: OK
controls 52/60 agree (>= 48): OK
main P@5 F - D -0.012 [-0.033, +0.008], lower bound >= -0.05: OK
mood P@5 F - D -0.042 [-0.083, +0.000], lower bound >= -0.05: FAIL
relevance P@5 F - D +0.000 [+0.000, +0.000], mean >= -0.03: OK
fresh place: 0 moods have a film for it and show none in the first 2 cards: OK
outside the rule: 0 of 35 queries change with the request date: OK
kids: 0 With-kids picks of arm F above the limits: OK
untagged: 0 untagged fresh-lane films in lists for children: OK
fresh moods: 9/12 show a fresh film in the first 2 cards (>= 10, "funny" missing): MISS
frozen data: 0 changes in arm D and the labels before this work: OK
gate: FAIL
```

- The remedy made the result worse: brought-in films that fit fell from 17 of 21 to 11 of 17 on the mood set and from 25 of 29 to 13 of 21 on the main set. A higher floor on the mood component shut out films that the judge accepted (Caught Stealing, Black Phone 2) and let less fitting ones take the place (Holland, Wild Horse Nine). One film misses under both floors: Gabby's Dollhouse: The Movie, for "cozy".
- The remedy also moved G10 from 11 to 9 of 12 moods, without "funny". This is a second miss, not a reason for tuning.

**`moodTaste` record.** 0.1 stays. Difference to F on the mood set and the main set, with the interval:

| `moodTaste` | Floor | Mood set | Main set |
|---|---|---|---|
| 0 | lowest | 0.000 [-0.025, 0.025] | 0.000 [0.000, 0.000] |
| 0.2 | lowest | -0.017 [-0.050, 0.000] | -0.008 [-0.025, 0.000] |
| 0 | median | 0.000 [-0.025, 0.025] | 0.000 [0.000, 0.000] |
| 0.2 | median | -0.017 [-0.050, 0.000] | -0.008 [-0.025, 0.000] |

### Full gate

One separate agent on the smallest model runs it once on the final branch, after the review fixes: `DATABASE_URL=pglite:data/fresh/cat-e PW_PORT=4317 bash scripts/gate.sh --full`.
It uses ports 4317 and 4318 and refuses a busy port.
A failed spec runs once more alone; the report says pass, flake or real.

| Spec | Change |
|---|---|
| `e2e/picks.spec.ts` | Fresh mark and equal picks, with the fixed test date; the About credits test names the article views |
| `e2e/admin-jobs.spec.ts` | the refresh job |
| all others | unchanged; they run without a fixed date and the fixture has no fresh film at the real date |

---

## Definition of Done

- U1 to U15 are committed on `feat/fresh-films`, each with a quiet gate PASS.
- Every blocking line of the thresholds table is OK, and G10 is met. As built: G4 failed twice, so the kept place is removed and G10 is not met; see "Evaluation as built". The other blocking lines are OK.
- The full gate prints PASS on the final branch.
- One review pass is done, with its fixes. Simplification runs before it.
- "Evaluation as built" holds the numbers, and README agrees with them.
- No abandoned code, unused option or debug output from a rejected variant stays in the diff.
- The pull request is open; nothing is merged.

---

## Rollout and Rollback

`LIVE` is the checkout that serves port 4310 and `BUILD` is a checkout of the merged main that holds `data/fresh/cache`.
Each step runs only on an explicit instruction, after the merge.

1. Rehearse on a fresh app backup copied to `BUILD/data/pglite-next`: run the three commands below in `BUILD`. The film count equals that of `cat-e`. This proves that the cache answers every request.
2. Stop the server on port 4310 with its own stop action. Confirm that nothing listens on the port.
3. Replace the rehearsal folder with a copy of the stopped live folder. A backup made by the app differs from the live folder in `admin_job`, because the backup job writes its own row; this copy does not.
4. Repeat the commands of step 1 on it. They answer from the cache.
5. `npm run swap:check -- --live "$LIVE/data/pglite" --next data/pglite-next` prints `SWAP OK`. On a difference go back to step 3.
6. Move the live folder to `data/pglite-before-fresh-<date>` and the next folder to `data/pglite`.
7. In `LIVE`: fast-forward to main, `npm ci`, `npm run build`, start on port 4310.
8. Read back: `/api/v1/health` shows the film count of `cat-e`; the typed request "new comedy" gives only films inside the release window; a With-kids request shows no film above PG; `npm run fresh:refresh` exits 0 with the server up and its admin access on.

The three commands of steps 1 and 4:

```bash
CINEMATCH_CACHE_ROOT=data/fresh/cache npm run fresh:refresh -- --dir data/pglite-next --day <day of U10>
DATABASE_URL=pglite:data/pglite-next npm run setup -- --only tags
DATABASE_URL=pglite:data/pglite-next npm run setup -- --only derive
```

**Rollback:** stop the server, move the two folders back, check out the main from before the merge, `npm ci`, build, start.
Ratings written after the swap stay in the set-aside folder; `swap:check` lists the tables that differ.

---

## Risks and Open Questions

| Risk or question | Decision |
|---|---|
| The equal-title example conflicts with the rule: 2017 is more popular than 1995 by sitelinks and by views | KTD10: near-equal popularity is decided by acclaim; the result for this pair is reported, never pinned |
| The present well-fitting set holds almost no fresh film | KTD6 compares mood fit alone; U11 checks the counts before arm F |
| G4 leaves room for about 3 misses in 24 | keep the threshold; one remedy is fixed; no second one |
| New films move the percentiles of old films | arm E measures it apart from the ranking rule |
| Wikidata refuses or is slow | monthly queries, cache, resume; the catalogue stays as it was |
| Wikidata has no runtime for about half of the newest films | the film is absent; U10 lists the R2 films that this rule leaves out |
| A festival date counts as the release | accepted; the README says so |
| A date of 1 January can be real | accepted; the film still matches a typed year |
| Views favour English-language releases and news | views decide admission only, never fit or order in the picks |
| "Something new" can mean "something different" | read as a new release and shown in Understood |
| A film enters without tags after each later refresh | KTD8 hides it from minors; the tag pass of U8 runs by hand |
| Each refresh job makes an automatic backup of about 420 MB | the app keeps the five newest; the README names the space |
| The running server has no marker until the rollout | the command refuses to open the default folder when the port answers |
| The precision labels of new films come from one judge | labels stay provisional, as in the earlier rounds |
