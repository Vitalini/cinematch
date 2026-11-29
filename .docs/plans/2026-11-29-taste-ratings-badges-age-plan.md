---
title: Taste Ratings, Theme Badges and Viewer Age - Plan
type: feat
date: 2026-11-29
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Taste Ratings, Theme Badges and Viewer Age - Plan

## Goal Capsule

- **Objective:** a viewer teaches CineMatch their taste in a minute by rating whatever films they know with one of three taps, in any order and with nothing blocking. They see theme badges fill up as they rate. When they give a year of birth, the picks fit their age: a child or a teen never gets a film unsuitable for that age, and a generic request leans toward the films of their formative years. Without a year of birth, every pick is exactly what it is today.
- **Means:** the three ratings map onto the reaction kinds that exist today (KTD1). The year of birth is one nullable column on the profile (KTD4) and reaches the engine as an optional viewer field (KTD5). Suitability for minors is a hard filter in the engine and its SQL mirror (KTD6). The era and mood priors are small terms on the mood-focus score (KTD7). Themes are SQL rules in one registry, and badges are counted from ratings at read time (KTD9).
- **Authority:** the Requirements win on behaviour; the KTDs win on mechanism. The golden sets under `eval/golden/`, the taste weights in `src/server/profile.ts` (`tasteWeight`, `EXCLUDING`, `LIKED_RATING`) and the optional LLM modules under `src/llm/` are fixed.
- **Execution profile:** one pull request on branch `feat/taste-ratings-badges-age`, eleven units in the order below, one executor. U10 and U11 are mechanical and can be handed to a cheaper worker with the inputs they list. Each unit ends with `bash scripts/gate.sh` printing `PASS` and one checkpoint commit `feat(taste): U<n> <title>`. A resumed run reads `git log --oneline origin/main..` and starts at the first unit with no commit. Browser suites are written during the work and run once at the end. One review at the end.
- **Stop conditions:** stop and report if the no-viewer identity check (R21) fails at any unit; if any top-5 pick for a viewer under 18 fails that viewer's suitability rule in any focus mode; if the year of birth shows up in local storage, a cookie, `recommendation_log`, a marks export, an LLM payload or an admin list; or if the age properties of KTD15 fail with `ageEra` anywhere in 0.05–0.2.

---

## Product Contract

### Summary

"Teach it your taste" becomes a grid of about 30 well-known films, plus film search and theme packs. Each film takes one of three ratings: Loved it, It was OK or Not for me. Every tap saves at once, and "Show my picks" works at any count. The same three ratings replace the 1–10 picker and the "Seen it" and "Haven't seen" marks on every card. Twenty themes (11 genres, 7 eras, franchise films and series) each have a pack of their best-known titles and two badges, one for 10 rated and one for 10 loved, with progress on the Taste screen and on Stats. An optional year of birth, asked once and skippable, turns on suitability rules for minors and a mild era prior in the engine.

### Problem Frame

The Taste screen asks for a decision on every film it shows and offers four buttons, one of which ("Haven't seen") records nothing useful. The picks stay locked until ten films are marked. Cards ask for a 1–10 rating that the engine reduces to "8 or more" and "less than 8", so most of that scale carries no signal. The engine knows nothing about who is watching. A nine-year-old and a sixty-year-old get the same picks for "cozy", unless someone picks the "kids" company each time.

### Requirements

**Ratings**
- R1. Every place where a film can be marked seen offers the same three ratings, each one tap: Loved it, It was OK, Not for me. They replace the "Seen" button, so one tap both marks the film seen and rates it. This covers the Taste screen, pick cards, Similar, search results, My list and History. A TV series card offers the same three.
- R2. A rated film counts as seen and leaves the picks exactly as a seen film does today. An unrated film counts as unseen.
- R3. A tap on another level changes the rating. A tap on the selected level clears it, and the film is unseen again with today's undo. A film whose rating is cleared shows the mark it had before it was rated, for example the watchlist.
- R4. "Haven't seen" is gone from the UI and the API. The not-seen marks already stored are dropped without changing what any screen shows (KTD2).
- R5. Ratings stored before this change show as the nearest level, using the mapping in "Rating Levels".

**Taste flow**
- R6. The Taste screen shows about 30 well-known films at once, plus film search and theme pack chips. Any film can be rated in any order, and each tap saves at once.
- R7. Nothing blocks. "Show my picks" works at any count. Progress reads "N of 10 rated" below 10 and "N rated" from 10 on. The goal of 10 is today's threshold.
- R8. A theme chip loads that theme's pack, its 24 best-known films, into the grid.

**Themes and badges**
- R9. The themes are those in "Theme Registry". A theme with fewer than 10 catalog titles is hidden, both its pack and its badges. For a viewer under 18, a pack is offered only when at least 10 of its films pass that viewer's suitability rule.
- R10. Each visible theme has two badges, one for 10 rated and one for 10 loved, with progress such as "7/10". They are counted from ratings when they are shown, and nothing about them is stored.
- R11. Badges show on the Taste screen and on Stats.

**Year of birth**
- R12. A profile has an optional year of birth: a year, never a date. It is asked in one skippable step at the start of the Taste flow, with the line "Films land differently at 9, 19 and 59."
- R13. The year can be changed or removed on the Taste screen and on History, next to Reset profile. Deleting or resetting a profile removes it.
- R14. The year stays on this machine and in the profile row only (KTD11).

**Engine**
- R15. For a viewer under 13, every pick passes the existing kids rule, whatever the request and the company.
- R16. For a viewer aged 13–17, every pick passes the teen rule of KTD6, whatever the request.
- R17. On a generic request (mood focus), an era prior gives a mild boost to films from the viewer's formative years (about ages 8–30). It gives a growing penalty to films much older than the viewer, strongest for young viewers. Its weight shrinks as the number of films that shape the taste grows: loved, disliked and watchlisted films, not "It was OK" ones.
- R18. On a generic request, a viewer under 13 also gets a mood-axis prior toward lower complexity and a livelier pace, with the same shrink.
- R19. An explicit request gets no era or mood-axis prior. An explicit request is one in content focus: a seed, a genre or topic, or free text that names neither a mood nor a mood axis. Free text such as "slow and dark" names axes, runs in mood focus and gets the priors. Rules R15 and R16 still hold for every request.
- R20. A reason line mentions the era only when the era term decided the pick (KTD8). It names no age and no year.
- R21. With no year of birth, picks, scores, components and reason facts are identical to today. The golden sets stay at main 0.642, relevance 0.560 and mood 0.433.
- R22. When an age rule filters the picks, the understood chips show "Family-safe" or "Teen-safe".

**Evaluation**
- R23. An age evaluation with the fixed queries and properties of KTD15 reports suitability, the median release year shift and explicit-request equality. The README "Quality" section shows its table.

**Constraints**
- R24. No new dependency. No network at request time. The optional LLM layer stays optional and unchanged. All English copy is in `src/i18n/en.ts`. The UI works at 390 px without sideways scroll, with tap targets of at least 44 px, in both themes. There is no layout jump at first paint, and the home page stays static (`data-visitor`).

### Key Decisions

- KD1. **Three one-tap ratings replace the 1–10 picker, "Seen it" and "Haven't seen".** (session-settled: user-directed — chosen over keeping the 1–10 scale and a separate seen mark: the engine uses only "8 or more", and fewer choices per film make rating faster.) Governs R1–R5.
- KD2. **The Taste flow never blocks and never asks for a decision on every film.** (session-settled: user-directed — chosen over a one-by-one flow gated at 10 marks: a viewer rates only what they know.) Governs R6–R8.
- KD3. **Themes are rules over catalog facts, each with a pack and two badges that are computed and not stored.** (session-settled: user-directed — chosen over hand-curated lists and stored achievements: rules scale with the catalog and cannot drift from the ratings.) Governs R9–R11.
- KD4. **Year of birth only, optional, skippable and removable.** (session-settled: user-directed — chosen over a full date or a required age: the least personal data that still places a viewer's era.) Governs R12–R14.
- KD5. **Age is a prior in the taste layer, plus hard suitability rules for minors.** (session-settled: user-directed — chosen over an age filter for everyone: adults keep the whole catalog, and minors get a rule and not just a nudge.) Governs R15–R20, R22.
- KD6. **With no year of birth, the ranking is byte-identical to today.** (session-settled: user-directed — chosen over accepting small drift: the golden scores are the regression signal.) Governs R21.
- KD7. **The age evaluation is rule-based, with properties fixed before any pick is seen.** (session-settled: user-directed — chosen over hand labels: no judge bias, and the properties are committed in this plan.) Governs R23.

### Scope Boundaries

- The year of birth is self-reported and editable. It is a recommendation input, not a parental control: there is no lock, no PIN, and search still finds every title. The README says so.
- Search results, title pages and History are not filtered by age. Only picks, the default Taste grid and packs are.
- Series never feed picks. The series theme therefore has badges and no pack.
- The engine taste weights do not change. An "It was OK" film keeps weight 0, as "Seen it" has today.

#### Considered and not built

- **Accepting `not_seen` from an old cached client.** An installed PWA running old JavaScript would get a 400 on that one button until it reloads. This is local, single-user, and visible at once. Build it only if a release ever ships to clients that cannot reload.
- **A stored badge table.** Counting is a single query over at most a few hundred rated films. Build it only if Stats p95 exceeds 300 ms on a profile with 2,000 ratings.
- **Giving a negative taste weight to legacy `seen` rows rated 1–4.** They would show as "Not for me" (R5) but keep weight 0. Changing the weight would move existing profiles' picks. Revisit only if a user asks why such a film still shapes nothing.

### Deferred to Follow-Up Work

- **World cinema theme.** The catalog has no original-language or country fact (`src/db/schema.ts` has neither). It needs Wikidata P364 (original language) in the ingest, plus a measured coverage check.
- **National certifications for the teen rule.** Only the MPA rating (P1657) is ingested, and it covers 30.5% of films, skewed to recent US titles. Other systems (for example FSK or BBFC) may raise coverage. Their Wikidata property ids and coverage must be confirmed with a query, not assumed, before any ingest change.

### Assumptions

- The UTC calendar year on the server is a good enough "current year" for an age floor. The floor (KTD4) never overstates age by more than one year.
- A viewer who sets a child's year of birth uses that profile for the child. The age rules follow the profile and not the request's company.
- About 30 tiles in a two-column grid at 390 px is an acceptable scroll length. The final browser run confirms there is no sideways scroll.
- The fixture catalog shows enough themes for the browser specs (about six by the source counts). U5 confirms the exact list with a test.

---

## Planning Contract

### Current State

- **Marks:** `reaction` is an append-only log, and the latest row per film wins (`latestReactions`, `buildProfile`). The Taste screen (`src/components/Onboarding.tsx`) offers love, dislike, seen and not_seen. It holds marks locally and saves them in one batch on "Show my picks", which stays disabled below `ONBOARDING_MIN_MARKS` (10). Cards save `seen`, then offer `RatingPicker` (1–10). `storedKind` stores a `seen` rated 8 or more as `love`.
- **Taste weights** (`src/server/profile.ts`): love 1; seen 0.8 at a rating of 8 or more, else 0; watchlist 0.3; dislike −0.5. Picks exclude seen, hide and dislike, and also loved films through `likedIds`.
- **Summary and first paint:** `profileSummary` returns `marked`, which counts only onboarding marks: MARK_KINDS rows with a null rating. The head script reads `cinematch.summary` (`marked,tasteFilms`) to choose `data-visitor` before paint (`src/components/visitor.ts`).
- **Engine:** pure and clock-free. Focus is `content` for a seed, genres or topic, or free text with no mood or axes; otherwise it is `mood`. Mood focus ranks a well-fitting set (top 30 by `fitScore`), and taste orders films only inside it. The kids rule is `kidsOk`: `minAge` ≤ 8, or unrated and `familyOk`. It is mirrored in SQL in `filterSql`. `inputHash` drops undefined keys.
- **Measured on the full 12,000-film catalog:**
  - MPA rating present on 3,654 films (30.5%). Coverage by decade: 1950s 31/616, 1960s 78/779, 1990s 411/1,618, 2010s 1,126/2,546, 2020s 810/993.
  - `kidsOk` passes 914 films.
  - Teen proxy (KTD6): 6,773 films pass. Among MPA-rated films that pass the proxy part of the rule, 42% are rated R or NC-17, so the proxy is weak.
  - Decades: pre-1970 2,340; 1970s 864; 1980s 1,119; 1990s 1,618; 2000s 2,520; 2010s 2,546; 2020s 993.
  - Genre buckets (smallest of the requested ones): animation 79, documentary 200.
  - 1,196 films have a `series_qid` and 424 a `franchise_qid`. There are 2,998 TV series.
- **LLM fact check** (`src/llm/fact-check.ts`) works on rendered lines and token rules, not on reason kinds. A new reason kind needs no change there.

### Key Technical Decisions

- KTD1. **Ratings are stored as today's kinds, with a null rating.** Loved it → `love`, It was OK → `seen`, Not for me → `dislike`. Clearing deletes the film's `love`, `seen` and `dislike` rows, as list removal of `history` does today. The engine, `tasteWeight` and `EXCLUDING` stay as they are, so picks for every existing profile stay the same. The card route keeps accepting a 1–10 `rating` with `seen` for HTTP API clients. Chosen over a new level column: it needs no reaction schema change and no engine change.
- KTD2. **Migration 0004 drops not-seen marks without changing any visible state.** For each (profile, film) whose latest row is `not_seen` (ordered by `created_at desc, id desc`, as in `latestReactions`), all of that pair's rows are deleted. Today such a film shows as unmarked, and this keeps it so. Then any remaining `not_seen` rows, which are superseded and have no effect, are deleted. `not_seen` stays in `REACTION_KINDS`, so the check constraint and older code keep working. Rollback: restore the pre-upgrade backup (admin Backups). The deleted rows had no taste, list or exclusion effect. Chosen over deleting only the `not_seen` rows: that would bring an older watchlist or love row back.
- KTD3. **Series ratings are stored as 9, 6 or 3 in `tv_series_watch.rating`.** Legacy values are read in bands (see "Rating Levels"). The series route (`watchBody`) does not change.
- KTD4. **The year of birth is `profile.birth_year smallint null`** with the check `birth_year between 1900 and 2100`. The API also rejects years after the current UTC year. The age floor is `refYear − birthYear − 1`, clamped at 0, which assumes the birthday has not come yet. So a minor is never treated as older than they are.
- KTD5. **The viewer reaches the engine as `RecommendProfile.viewer?: { birthYear, refYear }`.** It is left undefined, never null, when no year is set, so `inputHash`, filters and scores stay identical. `recommend-service` sets `refYear` from the UTC year. The evaluation and the CLI pass it explicitly. The engine stays clock-free.
- KTD6. **Suitability rules apply in every focus mode, in `passesFilters` and the SQL mirror.**
  - Age floor under 13: `kids` is forced on, using the existing `kidsOk`.
  - Age floor 13–17: `teenOk(c, a)` is true when `minAge` is known and `minAge ≤ a`. So PG-13 passes from 13, R passes only at 17, and NC-17 never passes. When `minAge` is unknown, the film needs a mood row, intensity ≤ 3 on the 1–5 scale (normalised ≤ 0.5) and no `horror` bucket.
  - `filterSql` gets one `suitabilitySql` fragment, which `onboardingFilms` and packs reuse.
  - No ingest change in this batch, because the honest signal is MPA plus the axes proxy (see Deferred).
- KTD7. **Priors are terms added to `score` only, in mood focus only.** `fitScore` and the well-fitting set never change, so the requested mood always wins.
  - With release year `y`, birth year `b` and age floor `a`: `era = +1` when `b+8 ≤ y ≤ b+30`; `era = −s(a) × clamp01((b − 10 − y) / 30)` when `y < b − 10`; otherwise 0, and also 0 for an unknown year.
  - `s(a) = 1` below 18; above that, `s(a) = 1 − 0.75 × clamp01((a − 18) / 42)`, which is 0.25 from age 60.
  - `shrink = H / (n + H)`, with `n = ratedCount` (films that shape the taste vector) and `H = ageHalfRatings = 10`.
  - The score gains `ageEra × shrink × era`, with `ageEra = 0.1`.
  - Below age 13, the score also gains `kidsMood × shrink × (((1 − complexity) + pace) / 2 − 0.5)`, with `kidsMood = 0.05`, on normalised axes, for films with a mood row. Measured: the `kidsOk` pool has more low-complexity films (complexity levels 1–5: 260, 215, 184, 162, 93) and pace spread evenly, so this term has room to act.
  - New `Weights` fields: `ageEra`, `kidsMood`, `ageHalfRatings`.
- KTD8. **The era reason comes from a counterfactual rank.** When the context has an era prior, `rank` also runs once with `ageEra = 0`, with the same filters and the same `kidsMood`. A pick gets `{ kind: 'era_fit' }` only when it is missing from that ranking's top-k and its era term is > 0. The fact goes last. Its line ("From the years your taste in films took shape.") names no age or year. `recommend-service` leaves the era line out of the LLM `pickFacts` payload, and it does not reword an item whose first line is the era line.
- KTD9. **Themes are a registry of SQL predicates over the effective film row.** It lives in `src/server/themes.ts`. Catalog counts per theme are computed once per catalog version and cleared wherever the search index is invalidated, so admin hides reach them. Packs are ordered by `sitelinks desc, pop_pct desc, id` and limited to 24 films that are visible, embedded and pass the viewer's `suitabilitySql`. Badges come from one query over the profile's latest film reactions, joined with the film rows: `count(*) filter (where <predicate>)` per theme, for rated and for loved. The series theme reads `tv_series_watch`.
- KTD10. **Every rating tap goes through one client helper, `rateFilm(filmId, level | null)`.** It posts the kind to `/api/v1/reactions`, or removes the `history` list to clear. The Taste screen queues taps per profile in order: the next request starts when the previous one ends, the last tap on a film wins, and a failure reverts that tile and shows a toast. `POST /api/v1/onboarding` stays for API clients, with kinds `love`, `seen` and `dislike` only.
- KTD11. **Privacy boundary for the year of birth.**
  - It is stored only in `profile.birth_year` in the local database.
  - It is never written to local storage, cookies, `recommendation_log`, marks export, the LLM payload or server logs.
  - The admin Profiles list gets an age band (Under 13, 13–17, Adult, —) and never the year.
  - Marks export and import leave it out and keep format version 1, so export files stay compatible.
  - Admin backups contain it because they copy the whole database. A backup download (admin Backups, local mode or `ADMIN_TOKEN`) is the one path that takes it off the machine. The README "Limitations" section says so.
  - The year is read on the server for each recommendation. It reaches the browser only in `GET /api/v1/profile` and `GET /api/v1/onboarding`, for the edit field, and is kept only in component state. The service worker caches nothing (`public/sw.js`).
- KTD12. **The summary counts rated films.** `profileSummary.marked` becomes the number of films whose latest kind is `love`, `seen` or `dislike`, from any screen. `tasteFilms` stays `ratedCount`. The head script and `visitorOf` do not change. The stored summary refreshes on the next summary fetch, as today.
- KTD13. **The skip of the year step is remembered in local storage as `cinematch.ageAsked = 1`.** It holds no year. The step shows when the profile has no year and the key is absent. Saving a year also sets the key. Reset profile on History clears the key in the browser, so the fresh profile is asked again. The step and the grid render in the existing loading skeleton slot after the GET, so the page does not jump.
- KTD14. **`ENGINE_VERSION` becomes `engine-3`.** The identity check (R21) compares the whole `RecommendResult` except `engineVersion` and `weights`. New score components appear only when the context has an age prior.
- KTD15. **The age evaluation is fixed here, before any pick is seen.**
  - Reference year: 2026.
  - Viewers: none, and birth years 2016 (floor 9), 2011 (14), 2008 (17), 1990 (35) and 1960 (65).
  - Generic queries: the 12 bare moods, company `solo`, no taste.
  - Explicit queries (free text through the app's parser): "a classic courtroom drama", "like Casablanca" and "a black-and-white film noir".
  - P1 (blocking): every top-5 pick for 2016, 2011 and 2008 passes that viewer's rule, for generic and explicit queries alike. Target: 100%.
  - P2 (reported): across the generic queries, the median of per-query top-5 median release years, with the prior compared with the same viewer at `ageEra = 0`. It must be strictly higher for 2016, strictly lower for 1960, and not lower for 2011, 2008 and 1990.
  - P3 (blocking): for 1990 and 1960, the top-5 of each explicit query equals the no-birth-year top-5. For minors, it equals the same viewer's top-5 at `ageEra = 0, kidsMood = 0`.
  - Tuning: `ageEra` may move within 0.05–0.2 and `kidsMood` within 0.02–0.1 to meet P2. The chosen values and the table are recorded. The properties are not changed.

### Rating Levels

| Level | Stored kind | Stored rating | Taste weight | Leaves the picks |
|---|---|---|---|---|
| Loved it | `love` | null | 1 | yes (liked) |
| It was OK | `seen` | null | 0 | yes |
| Not for me | `dislike` | null | −0.5 | yes |
| (cleared) | the film's `love`, `seen` and `dislike` rows deleted | — | — | no |

`ratingLevel(kind, rating)` reads stored rows. `love` with any rating → Loved it. `dislike` → Not for me. `seen` with a null rating or 5–7 → It was OK. `seen` 8–10 (only in old rows) → Loved it. `seen` 1–4 → Not for me (display only; the weight stays 0). Series: 8–10 → Loved it, 5–7 → It was OK, 1–4 → Not for me, null → seen and not rated.

### Age Rules

| Age floor | Filter, every focus | Era prior, mood focus | Mood-axis prior, mood focus | Understood chip |
|---|---|---|---|---|
| no year | none (today) | none | none | none |
| 0–12 | kids rule | yes, s = 1 | yes | Family-safe |
| 13–17 | teen rule | yes, s = 1 | no | Teen-safe |
| 18 and over | none | yes, s falls from 1 to 0.25 at 60 | no | none |

### High-Level Technical Design

```mermaid
flowchart TB
  P[profile.birth_year] --> S[recommend-service: viewer = birthYear, refYear UTC]
  S --> F[buildFilters: age floor gives kids or teenAge]
  F --> Q[candidateQuery: suitabilitySql in filterSql]
  F --> M[memory source: passesFilters]
  S --> C[scoringContext: focus]
  C -->|content focus| R0[score as today]
  C -->|mood focus and viewer| R1[score plus era and kids-mood terms; fitScore unchanged]
  R1 --> K[rank, then counterfactual rank with ageEra 0]
  K --> E[era_fit fact on picks that only the era brought in]
  E --> T[renderReasons]
  T --> L[LLM payload without the era line]
  S --> U[understood.suitability chip]
```

### Theme Registry

| Theme id | Rule | Pack | Badge "rated 10" | Badge "loved 10" |
|---|---|---|---|---|
| `action` | `action` bucket | yes | Action Explorer | Action Hero |
| `comedy` | `comedy` | yes | Comedy Explorer | Laugh Collector |
| `drama` | `drama` | yes | Drama Explorer | Drama Devotee |
| `science_fiction` | `science_fiction` | yes | Sci-Fi Explorer | Starship Captain |
| `horror` | `horror` | yes | Brave Viewer | Horror Fan |
| `thriller` | `thriller` | yes | Thriller Explorer | Thrill Seeker |
| `romance` | `romance` | yes | Romance Explorer | Hopeless Romantic |
| `animation` | `animation` | yes | Animation Explorer | Animation Fan |
| `documentary` | `documentary` | yes | Fact Finder | Documentary Fan |
| `crime` | `crime` | yes | Crime Explorer | Crime Buff |
| `fantasy` | `fantasy` | yes | Fantasy Explorer | Fantasy Dreamer |
| `classics` | year < 1970 | yes | Classic Explorer | Golden Age Fan |
| `1970s` … `2020s` | year in the decade (six themes) | yes | 1970s Explorer … 2020s Explorer | 1970s Fan … 2020s Fan |
| `franchise` | `series_qid` or `franchise_qid` set | yes | Saga Explorer | Franchise Fan |
| `series` | a TV series with a rating | no | Series Explorer | Binge-Watcher |

- Descriptions follow one pattern: "Rate 10 action films" and "Love 10 action films". Eras read "Rate 10 films from the 1980s" and "Rate 10 films made before 1970". Series read "Rate 10 TV series".
- A theme counts as rated when the latest kind is `love`, `seen` or `dislike`, and as loved when it is `love`. For series, rated means the rating is not null, and loved means a rating of 8 or more.
- The 1970s theme was added, and world cinema was cut (see Deferred).

### API Changes

| Route | Change |
|---|---|
| `GET /api/v1/profile` | Adds `birthYear: number \| null`. `marked` follows KTD12. |
| `PATCH /api/v1/profile` (new) | Body `{ birthYear: integer 1900..current UTC year \| null }`, strict. Answers the summary. |
| `GET /api/v1/onboarding` | Films become about 30, filtered by the viewer's rule. Adds `themes: [{ id, pack: boolean }]` and `birthYear`. `marks` become `ratings: [{ filmId, level }]`, from any screen. `?pack=<id>` answers the pack's films and their ratings. An unknown id → 400 `unknown_theme`. A hidden theme → 404. |
| `POST /api/v1/onboarding` | `kind` is limited to `love`, `seen` and `dislike`. `not_seen` → 400. |
| `GET /api/v1/badges` (new) | `[{ themeId, kind: 'rated' \| 'loved', count, goal: 10, earned }]` for visible themes. |
| `GET /api/v1/stats` | Replaces the average, the 1–10 histogram and `byRating` with `levels: { loved, ok, notForMe }` for films and for series, plus `mostLoved: [{ genre, loved, rated }]` (at least 3 rated per genre, shown from 5 rated films). |
| `POST /api/v1/recommend` | `understood.suitability?: 'family' \| 'teen'`. |

---

## Implementation Units

| U-ID | Title | Key files | Depends on |
|---|---|---|---|
| U1 | Rating levels and migration 0004 | `src/server/rating.ts`, `src/db/schema.ts`, `drizzle/0004_taste_age.sql`, `src/server/api.ts`, `src/server/admin/marks-io.ts` | — |
| U2 | Year of birth on the profile | `src/server/api.ts`, `src/app/api/v1/profile/route.ts`, `src/server/admin/profiles.ts`, `ProfilesTable.tsx` | U1 |
| U3 | Suitability rules for minors | `src/engine/age.ts`, `filters.ts`, `types.ts`, `src/server/candidates.ts`, `src/server/films.ts` | U2 |
| U4 | Age priors, era reason, service wiring | `src/engine/age.ts`, `score.ts`, `recommend.ts`, `reasons.ts`, `weights.ts`, `src/server/recommend-service.ts`, `scripts/recommend-cli.ts` | U3 |
| U5 | Themes, packs, badges and stats data | `src/server/themes.ts`, `src/server/api.ts`, `src/server/stats.ts`, `src/app/api/v1/badges/route.ts` | U1, U3 |
| U6 | One rating control on every card | `RatingChoice.tsx`, `useSeen.ts`, `feedback-client.ts`, `PickList.tsx`, `SearchResults.tsx`, `ProfileLists.tsx`, `SeriesCard.tsx` | U1 |
| U7 | Taste screen | `Onboarding.tsx`, `BirthYearField.tsx`, `Badges.tsx`, `ResetProfile.tsx`, `visitor.ts`, `en.ts` | U2, U5, U6 |
| U8 | Stats screen | `Stats.tsx`, `en.ts` | U5, U7 |
| U9 | Age evaluation | `eval/age/queries.jsonl`, `src/eval/age.ts`, `src/eval/gate.ts`, `package.json` | U4 |
| U10 | Playwright specs (mechanical) | `e2e/*.spec.ts` | U6–U8 |
| U11 | README, CHANGELOG, screenshots (mechanical) | `README.md`, `CHANGELOG.md`, `.github/assets/*.webp` | final run |

The worktree has no `node_modules`. Run `npm ci` once before U1. The same commands apply to every unit: targeted tests with `node_modules/.bin/vitest run <files>`, which must report all tests passed, then `bash scripts/gate.sh`, which must print exactly `PASS`.

### U1. Rating levels and migration 0004

- **Goal:** the stored meaning of the three levels, the year-of-birth column, and not-seen marks dropped.
- **Requirements:** R2, R4, R5, R12 (storage); KTD1–KTD4, KTD12.
- **Files:**
  - `src/server/rating.ts` (new, with no runtime imports so client components can use it): `RATING_LEVELS`, `RATED_KINDS`, `ratingLevel`, `levelKind`, `seriesLevel`, `SERIES_LEVEL_RATING`.
  - `src/db/schema.ts`: `profile.birthYear` and its check.
  - `drizzle/0004_taste_age.sql` and `drizzle/meta/*`, both generated. Add the two DELETE statements of KTD2 by hand at the end, each after a `--> statement-breakpoint` line, with a comment naming the reason.
  - `src/server/api.ts`: replace `MARK_KINDS` with `RATED_KINDS` in the onboarding POST. `marksOf` becomes `ratingsOf` (the latest rated kind from any screen, as a level). Change `profileSummary.marked`.
  - `src/server/admin/marks-io.ts`: import skips `not_seen` rows and counts them as skipped.
- **Execution note:** write the migration test first. `migrate()` in `src/db/client.ts` applies every file and cannot stop at 0003. So the test copies `drizzle/` to a temporary folder with `meta/_journal.json` cut to 0000–0003, migrates a `memory:` database from that copy, loads the fixture and seeds the cases. Then it runs `0004_taste_age.sql` split on `--> statement-breakpoint`.
- **Test scenarios:**
  - `src/db/__tests__/taste-age-migration.test.ts`, as in the execution note:
    - A film whose latest row is `not_seen` above an older `watchlist` has no rows after 0004, and it is on no list before or after.
    - A `not_seen` row followed by a later `love` → only the `not_seen` row goes, and `love` stays latest.
    - Every other reaction row is unchanged (checksum).
    - `buildProfile` gives the same `taste`, `excludeIds` and `likedIds` before and after.
    - `birth_year` 1899 and 2101 fail, and null passes.
  - `src/server/__tests__/rating.test.ts`: every row of "Rating Levels", including series bands and null.
  - `src/server/__tests__/reactions.test.ts` (R3): watchlist, then love, then removal of `history` → `titleStates` shows `onList: true` and `seen: false`. The same holds with an older `hide` row: the film is hidden again.
  - `src/server/__tests__/api.test.ts`:
    - The onboarding POST with `not_seen` → 400.
    - The GET returns the level of a film rated from a card.
    - `marked` counts a film rated from a card.
  - `src/server/admin/__tests__/marks-io.test.ts`: an import with two `not_seen` rows stores nothing for them and reports `skipped: 2`.
- **Verification:** gate `PASS`. `git diff --quiet origin/main -- drizzle/0000_init.sql drizzle/0001_mood_fits.sql drizzle/0002_tv_series.sql drizzle/0003_admin.sql` exits 0.

### U2. Year of birth on the profile

- **Goal:** set, change and remove the year, and enforce the privacy boundary on the server.
- **Requirements:** R12–R14; KTD4, KTD11.
- **Files:**
  - `src/server/api.ts`: `handleProfile` adds `birthYear`. New `handleProfilePatch` with a strict zod body.
  - `src/app/api/v1/profile/route.ts`: `PATCH`.
  - `src/server/admin/profiles.ts`: rows gain `ageBand`; reset also sets `birth_year` to null; the `ratings` count becomes the rated-film count.
  - `src/components/admin/ProfilesTable.tsx`: an age band column.
  - `src/i18n/en.ts`: the band labels.
- **Approach:** the band is computed on the server, with the reference year injected for tests. The year never appears in any admin response.
- **Test scenarios:**
  - `src/server/__tests__/api.test.ts`:
    - PATCH 1990 → GET returns 1990.
    - 1899, the next UTC year, 1990.5 and `"1990"` → 400.
    - null removes the year.
    - DELETE removes the profile row and its year.
  - `src/server/__tests__/birth-year-privacy.test.ts`, with the year set to 2016:
    - A recommend call writes a `recommendation_log.request` with no `viewer` and no `birthYear` key, and with no "2016" in its JSON.
    - The marks export JSON does not contain the year.
    - The session cookie is the same before and after the PATCH.
    - The `GET /api/v1/profile`, `GET /api/v1/onboarding` and `POST /api/v1/recommend` responses carry `cache-control: no-store`.
  - `src/server/admin/__tests__/profiles.test.ts`:
    - With the reference year 2026: 2016 → Under 13, 2012 → 13–17, 2008 → 13–17, 2007 → Adult, null → —.
    - Admin reset clears the year.
    - The list response has no `birthYear` field.
- **Verification:** gate `PASS`.

### U3. Suitability rules for minors

- **Goal:** R15 and R16 in the engine, the SQL mirror, the default Taste grid and packs.
- **Requirements:** R15, R16, R21; KTD5, KTD6.
- **Files:**
  - `src/engine/age.ts` (new): `ageFloor`, `minorRule`.
  - `src/engine/types.ts`: `RecommendProfile.viewer?` and `Filters.teenAge`.
  - `src/engine/filters.ts`: `teenOk`, and `buildFilters` merges the viewer's rule.
  - `src/server/candidates.ts`: `suitabilitySql`, used by `filterSql`.
  - `src/server/films.ts`: `onboardingFilms` takes the rule and uses `suitabilitySql`.
  - `src/engine/__tests__/no-viewer-identity.test.ts` and its snapshot `src/engine/__tests__/fixtures/no-viewer-snapshot.json`.
- **Execution note:** the first commit of this unit captures the no-viewer snapshot on unchanged engine code. The snapshot covers `recommend` on the fixture memory source (`src/engine/__tests__/fixture-source.ts`):
  - 12 moods × {no taste, three loved films} × {solo, kids};
  - four seed requests, one with each of `lighter`, `shorter`, `newer` and `faster`;
  - one request each with `genres`, a `queryVector` taken from a fixture film (no parser, no model), an axis target only, `lesserKnown`, `maxRuntimeMin` and `includeDocumentaries`.

  It keeps the full result except `engineVersion` and `weights`. The snapshot file is never edited after that commit.
- **Test scenarios:**
  - `src/engine/__tests__/age.test.ts`: with refYear 2026, birth year 2016 → 9 (kids); 2013 → 12 (kids); 2012 → 13 (teen 13); 2008 → 17; 2026 → 0; 1990 → no rule.
  - `src/engine/__tests__/invariants.test.ts`:
    - `teenOk` at 16 rejects R; at 17 it accepts R; at 17 it rejects NC-17; at 13 it accepts PG-13.
    - For unrated films: horror fails, intensity 4 fails, no mood row fails, and a drama with intensity 3 passes.
    - With a 2016 viewer and company `solo`, every pick passes `kidsOk` for mood, seed and genre requests.
    - With a 2016 viewer, a bare `cozy` request on the fixture returns at least one pick. `taste-age.spec.ts` relies on this.
  - `src/server/__tests__/candidates.test.ts`: the pg and memory sources return the same ids for the kids-by-age, teen-13 and teen-17 queries on the fixture.
  - `no-viewer-identity.test.ts`: the current output equals the snapshot.
- **Verification:** gate `PASS`. `git log --format=%h -- src/engine/__tests__/fixtures/no-viewer-snapshot.json | wc -l` prints `1`.

### U4. Age priors, era reason, service wiring

- **Goal:** R17–R20 and R22 end to end, with the year passed from the profile.
- **Requirements:** R17–R22; KTD5, KTD7, KTD8, KTD14.
- **Files:**
  - `src/engine/age.ts`: `eraAffinity`, `eraStrength`, `priorShrink`, `kidsMoodPrior`.
  - `src/engine/weights.ts`: three new fields; `ENGINE_VERSION`.
  - `src/engine/score.ts`: `scoringContext` gains `age` only for mood focus with a viewer. `scoreCandidate` adds the terms to `score`.
  - `src/engine/recommend.ts`: the counterfactual rank.
  - `src/engine/reasons.ts` and `src/engine/types.ts`: `era_fit`.
  - `src/server/reason-templates.ts` and `src/i18n/en.ts`: the era line and the chip labels.
  - `src/server/recommend-service.ts`: reads `profile.birth_year`, sets `viewer` only when it is not null, sets `understood.suitability`, and filters the LLM payload.
  - `src/components/UnderstoodChips.tsx`: a chip the viewer cannot remove.
  - `scripts/recommend-cli.ts`: `--born <year>` and `--ref-year <year>`.
  - `src/engine/__tests__/invariants.test.ts`: the `engineVersion: 'engine-2'` expectation becomes `'engine-3'`.
- **Test scenarios:**
  - `src/engine/__tests__/age.test.ts`:
    - `era` is 1 at b+8 and at b+30, 0 at b+7 and at b−10, and −s at b−40.
    - `s` is 1 at 17, 1 at 18, 0.25 at 60 and 0.25 at 80.
    - `shrink` is 1 at n = 0 and 0.5 at n = 10.
  - `src/engine/__tests__/score.test.ts`:
    - With a 1960 viewer in mood focus, `fitScore` equals the no-viewer `fitScore` for every candidate, and `score` differs by exactly the prior.
    - For seed, genre and plain-text requests, `score` equals the no-viewer score, also for a 2016 viewer.
    - Axes-only text ("slow and dark") runs in mood focus and gets the era term.
    - A 2016 viewer with no taste gets exactly `kidsMood × 1 × (((1 − complexity) + pace) / 2 − 0.5)` on top of the era term.
    - A 2012 viewer (teen) and an adult viewer get no kids-mood term.
  - `src/engine/__tests__/invariants.test.ts`:
    - A 1960 viewer's top-5 for a bare mood comes from the same well-fitting set as with no viewer.
    - `era_fit` appears only on picks missing from the `ageEra = 0` ranking whose era term is > 0.
    - The rendered era line has no digit.
  - `src/server/__tests__/api.test.ts`:
    - A 2016 viewer gets `understood.suitability = 'family'` and a 2010 viewer gets `'teen'`.
    - With a stub LLM that records its input, no reason in the payload is the era line.
  - `no-viewer-identity.test.ts` still passes.
- **Verification:** gate `PASS`. `npm run recommend -- --dir data/pglite-fixture --mood cozy --born 2016 --ref-year 2026` exits 0.

### U5. Themes, packs, badges and stats data

- **Goal:** the server side of R8–R11 and of the three-way Stats.
- **Requirements:** R8–R11; KTD9.
- **Files:**
  - `src/server/themes.ts` (new): the registry, `themeCounts`, `themePack` and `badgeProgress`.
  - `src/server/runtime.ts`: clears the theme counts wherever the search index is invalidated.
  - `src/server/api.ts`: the onboarding GET with `themes` and `?pack`, and `handleBadges`.
  - `src/app/api/v1/badges/route.ts` (new).
  - `src/server/stats.ts`: the level counts and `mostLoved`; the numeric average, the histogram and `byRating` are removed.
  - `src/i18n/en.ts`: theme labels, badge names and descriptions from "Theme Registry".
- **Test scenarios:**
  - `src/server/__tests__/themes.test.ts`, on the fixture:
    - The visible themes are exactly those with at least 10 fixture films. The source counts give drama, thriller, crime, comedy, 2000s and 2010s. The test asserts the computed list, and the unit notes it.
    - The drama pack holds at least 10 and at most 24 films in sitelinks order, with no hidden and no unembedded film. `taste-age.spec.ts` relies on the 10.
    - A 2016 viewer's drama pack passes `kidsOk`, or the pack is not offered.
    - An admin hide removes the film from the pack after invalidation.
    - Ten drama films rated with seven loved → rated 10/10 earned, loved 7/10.
    - Loved → OK on one of them → loved 6/10.
    - A cleared rating → rated 9/10.
    - A legacy `seen` rated 3 counts as rated and not as loved.
    - The series theme counts only rows with a rating, and loved means 8 or more.
  - `src/server/__tests__/stats.test.ts`: level counts include legacy bands, and `mostLoved` leaves out genres with fewer than 3 rated films.
  - `src/server/__tests__/api.test.ts`: `?pack=nope` → 400 `unknown_theme`, and the pack of a hidden theme → 404.
- **Verification:** gate `PASS`.

### U6. One rating control on every card

- **Goal:** R1–R3 and R5 on cards, lists and series.
- **Requirements:** R1–R3, R5, R24; KTD1, KTD3, KTD10.
- **Files:**
  - `src/components/RatingChoice.tsx` (new). It is a radiogroup with three buttons of at least 44 × 44 px, each an icon plus a label, and it fits a 350 px card. A tap on the checked button calls `onChange(null)`. Test ids: `rating-choice`, with buttons carrying `data-level="loved|ok|not_for_me"` and `aria-checked`.
  - `src/components/useSeen.ts`: the card shows `RatingChoice` in place of the Seen button. A tap on a level saves its kind at once. A change appends the new kind. A tap on the checked level uses the existing un-mark with undo.
  - `src/components/feedback-client.ts`: `rateFilm`; `RATINGS` is removed.
  - `PickList.tsx`, `SearchResults.tsx`. `SeenToggle.tsx` is replaced by `RatingChoice` and deleted.
  - `ProfileLists.tsx`: `rating-select` and `series-rating-select` become `RatingChoice`.
  - `SeriesCard.tsx`: writes 9, 6 or 3 through the series watch route.
  - Delete `RatingPicker.tsx`.
  - `src/i18n/en.ts` and the styles.
- **Approach:** the server keeps `reactionBody`'s optional `rating` and `storedKind` (a `seen` rated 8 or more is stored as `love`) for HTTP API clients. Only the UI stops sending ratings.
- **Test scenarios:**
  - `src/components/__tests__/rating-choice.test.ts` (pure helpers):
    - A tap on the checked level → null; a tap on another level → that level.
    - loved → `{ kind: 'love' }`, ok → `{ kind: 'seen' }`, not_for_me → `{ kind: 'dislike' }`.
    - Series levels → 9, 6 and 3.
    - A stored `seen` rated 7 shows as ok.
- **Verification:** gate `PASS`. `grep -rn -e RatingPicker -e SeenToggle -e 'RATINGS\b' src` prints nothing.

### U7. Taste screen

- **Goal:** R6–R8, R11 (Taste) and R12–R13 in the browser.
- **Requirements:** R6–R8, R11–R13, R24; KTD10, KTD12, KTD13.
- **Files:**
  - `src/components/Onboarding.tsx` (rewrite):
    - After the GET, show the year step or the grid in the skeleton slot.
    - The grid holds about 30 tiles, each with `RatingChoice`.
    - Every tap goes through the save queue of KTD10.
    - Theme chips wrap and never scroll sideways.
    - Film search stays.
    - Progress follows R7.
    - The badges section is below the grid.
    - "Show my picks" is always enabled.
  - `src/components/BirthYearField.tsx` (new): a four-digit numeric input with Save, Skip in the step, and Remove when a year is set.
  - `src/components/Badges.tsx` (new): earned badges first, then by progress. It shows six, then "Show all". Each badge has a name, a description and a "7/10" progress line.
  - `src/components/ResetProfile.tsx`: a year-of-birth panel on History.
  - `src/app/(pages)/onboarding/page.tsx`: the hero copy.
  - `src/server/films.ts`: `onboardingFilms` returns 30.
  - `src/components/visitor.ts`: `AGE_ASKED_KEY`.
  - `src/i18n/en.ts`: the step text ("Films land differently at 9, 19 and 59."), "N of 10 rated" and "N rated", the first-run banner ("Rate ten films you know and the picks learn your taste."), and `tasteNeutral` ("Films you rated 'It was OK' stay out of your picks but do not tune them.").
  - `src/components/ResetProfile.tsx` clears `AGE_ASKED_KEY` after Reset profile. An admin reset happens on the server and cannot clear a browser key, so that browser skips the step but still shows the `taste-age` row.
  - Test ids:
    - Year: the containers `age-step` (Taste screen, first visit), `taste-age` (Taste screen row once a year is set or the step is skipped) and `history-age` (History panel). Inside each: `birth-year-input`, `age-save`, `age-remove`, and `age-skip` in `age-step` only.
    - Grid: `onboarding-film` (with `data-film-id`), `rating-choice` inside it, `progress`, `onboarding-continue`.
    - Themes: `theme-chip` with `data-theme="<theme id>"`.
    - Badges: `badge` with `data-badge="<theme id>:<rated|loved>"` and `data-earned="true|false"`, containing `badge-name` and `badge-progress` ("7/10").
    - Chips (U4): the suitability chip in `UnderstoodChips.tsx` is `understood-suitability`.
- **Test scenarios:**
  - `src/components/__tests__/save-queue.test.ts`:
    - Two taps on one film → two requests in tap order, and the shown level is the last one.
    - A failed request → that tile goes back to its previous level and a toast message key is returned.
    - Taps on different films never run at the same time.
  - `src/components/__tests__/birth-year.test.ts`: `1990` is accepted; `90`, `19900`, `1899` and next year return their error keys; an empty value with Save returns "enter a year".
  - `src/components/__tests__/visitor.test.ts`: the step shows when the year is null and the key is absent; it is hidden when the key is present or a year is set; after the reset helper runs, the key is gone.
- **Verification:** gate `PASS`.

### U8. Stats screen

- **Goal:** R11 (Stats) and the three-way Stats.
- **Requirements:** R5, R11, R24.
- **Files:** `src/components/Stats.tsx` (level counts for films and series, "Most loved genres", `Badges`), `src/i18n/en.ts` (the Stats lead becomes "Counted from the films and series you rated on this device.").
- **Test scenarios:**
  - `src/components/__tests__/stats-format.test.ts`:
    - Shares round to whole percents and sum to at most 100.
    - Zero rated films → the empty-state key.
    - Fewer than 5 rated → no "Most loved" block.
- **Verification:** gate `PASS`.

### U9. Age evaluation

- **Goal:** R23, with the properties of KTD15 written into code before the first full run.
- **Requirements:** R21, R23; KTD15.
- **Files:**
  - `eval/age/queries.jsonl` (new): the generic and explicit queries of KTD15.
  - `src/eval/age.ts` (new): loads the eval catalog of the folder given by `--dir` (default: the configured database), runs each query for each viewer variant, computes P1–P3 and prints one table row per birth year. It writes `eval/reports/age.json` with this shape: `{ catalogVersion, catalogChecksum, refYear, weights: { ageEra, kidsMood }, rows: [{ birthYear: number | null, ageFloor, suitability: { checked, passed }, medianYear: { prior, noPrior, noBirthYear }, explicitEqual: { equal, total }, p1, p2, p3 }] }`.
  - `package.json`: `eval:age`.
  - `src/eval/gate.ts`: P1 and P3 block; P2 is reported.
  - `src/eval/__tests__/age.test.ts`.
- **Test scenarios:**
  - `src/eval/__tests__/age.test.ts`, on synthetic rankings:
    - The median of medians for odd and even counts.
    - At refYear 2026, P1 flags an R film for a 2011 viewer (floor 14) and a 2009 viewer (floor 16), and passes it for a 2008 viewer (floor 17).
    - P3 reports the first differing rank.
    - Films with an unknown year are left out of the medians.
- **Verification:** gate `PASS`. `npm run eval:age -- --dir data/pglite-fixture` prints a table with all six viewer rows. Explicit queries need the local model; without it they are skipped and counted.

### U10. Playwright specs (mechanical)

- **Goal:** the browser specs for the new behaviour. They are written and type-checked here and run once at the end.
- **Mechanical:** yes. Inputs:
  - The test ids listed in U6 (`rating-choice`, `data-level`) and U7 (year containers, grid, themes, badges, `understood-suitability`). Scope year controls by their container.
  - Expected text from `src/i18n/en.ts`, imported in the spec through `t` and never retyped: the onboarding progress strings, `tasteNote`, `tasteNeutral`, the step text, the badge names and the chip labels.
  - Fixture facts that U3 and U5 tests assert: Drama is a visible theme with at least 10 pack films, and a 2016 viewer gets at least one `cozy` pick.
  - The table below.

  Do not run the browser suite during this unit.
- **Files:** `e2e/onboarding.spec.ts`, `picks.spec.ts`, `seen.spec.ts`, `feedback.spec.ts`, `series.spec.ts`, `stats.spec.ts`, `tap-targets.spec.ts`, `first-paint.spec.ts`, `admin-profiles.spec.ts`, and the new `e2e/taste-age.spec.ts`.
- **Test expectation:** the specs are the tests. The gate type-checks them.
- **Verification:** gate `PASS`. `grep -rn -e "Haven't seen" -e 'out of 10' -e 'rating-select' -e 'rating-picker' e2e` prints nothing.

| Spec | Change |
|---|---|
| `onboarding.spec.ts` | Skip the year step; rate with `data-level`; no "Haven't seen"; "Show my picks" is enabled at 0. |
| `picks.spec.ts` | About 30 tiles. Rate 5 Loved, 3 Not for me and 2 OK → progress "10 rated", then "Tuned by 8 films…" on Tonight. The `taste-neutral` text is the new copy. |
| `seen.spec.ts` | A pick card shows `rating-choice` and no Seen button. OK → the film is in History as OK; Loved → History shows Loved; a tap on the checked Loved clears it with undo. A watchlisted film rated, then cleared, is back on My list. A Taste screen rating counts in `marked`. |
| `feedback.spec.ts` | "9 out of 10" becomes Loved it; `rating-select` becomes `rating-choice`. |
| `series.spec.ts` | `series-rating-select` becomes `rating-choice` on the series card; Loved is stored as 9. |
| `stats.spec.ts` | Three level counts, "Most loved genres" after 5 ratings, badges with progress. |
| `tap-targets.spec.ts` | Taste screen: the three level buttons, theme chips, year input, Save and Skip are at least 44 px. Cards: `rating-choice` buttons. |
| `first-paint.spec.ts` | Rate one film from a pick card, reload home → no first-run banner flash (`data-visitor` is not `new` at first paint). |
| `admin-profiles.spec.ts` | Counts after Taste-screen ratings. After `PATCH /api/v1/profile { birthYear: 2016 }`, the list shows "Under 13" and no year. |
| `taste-age.spec.ts` (new) | First visit shows `age-step`; Skip → grid; reload → no step. Set 2016 on History → a "cozy" request shows the "Family-safe" chip. Remove the year → no chip. The Drama chip loads its pack; rate 10 of them → "Drama Explorer" earned. 390 px with no sideways scroll on the Taste screen in light and dark. |

### U11. README, CHANGELOG, screenshots (mechanical)

- **Goal:** the documentation matches the shipped behaviour and the measured numbers.
- **Mechanical:** yes. It runs after the final run in the Verification Contract.
- **Inputs:**
  - `eval/reports/age.json` and the three golden reports from that run.
  - The tuned `ageEra` and `kidsMood` values.
  - The measured figures in "Current State": MPA 30.5%, `kidsOk` pool 914, the 42% teen-proxy figure.
  - The screenshot setup:
    - Server: `npm run build` and `npm run start` with their own `PORT`, `NEXT_DIST_DIR` and `DATABASE_URL=pglite:<copy>`. The copy is a full-catalog folder that no other process holds.
    - Demo profile, seeded through the HTTP API with the server's cookie: `PATCH /api/v1/profile { birthYear: 1990 }`, then `POST /api/v1/reactions` for 25 films taken from the onboarding GET and the Drama pack (12 `love`, 8 `seen`, 5 `dislike`; at least 10 drama), then one series rated through `/api/v1/series/watch` with `rating: 9`.
    - Viewport 390 × 844 at device scale 2, exported as WebP.
  - One line per asset:
    - `taste-phone.webp` (new): `/onboarding`, light, the grid with ratings and the theme chips visible.
    - `rating-card.webp`: `/` after a `cozy` request, light, one pick card with Loved checked.
    - `series-card.webp`: the search page with the rated series' title typed in, light, the series card with Loved checked.
    - `stats.webp`: `/stats`, light, desktop 1280 × 800, level counts and badges.
    - `phone-dark.webp`: `/stats`, dark, 390 × 844.
  - README text to reword: the alt texts and captions at the Screenshots table (today "with the 1-10 rating", "Seen in one tap, then a 1-10 rating", "rating histogram"), and the CHANGELOG line "one-tap Seen with a 1-10 rating".
- **Files:**
  - `README.md`:
    - "What it does": three ratings, packs and badges, year of birth.
    - "How the algorithm works": one paragraph on the age layer.
    - "Quality": the golden table unchanged, plus an "Age prior" table with suitability %, median years with and without the prior, and explicit-request equality per birth year.
    - "Limitations": MPA coverage, the teen proxy, "not a parental control", and "an admin backup download contains the year of birth".
    - "Screenshots": new alt texts.
  - `CHANGELOG.md`: Unreleased → Added (ratings, packs, badges, year of birth, age evaluation), Changed (Stats, Taste screen), Removed ("Haven't seen", the 1–10 picker in the UI).
  - `.github/assets/rating-card.webp`, `series-card.webp`, `stats.webp` and `phone-dark.webp` are replaced; `taste-phone.webp` is new.
- **Test expectation:** none — documentation and images only.
- **Verification:** gate `PASS`, which includes the PII scan. Every number in the README "Age prior" table matches `eval/reports/age.json`.

---

## Verification Contract

| Check | Command | Expected | When |
|---|---|---|---|
| Quiet gate | `bash scripts/gate.sh` | `PASS` | every unit |
| No-viewer identity, fixture | `node_modules/.bin/vitest run src/engine/__tests__/no-viewer-identity.test.ts` | passed | every unit from U3 |
| No-viewer identity, full catalog | `npm run eval:golden -- --dir <copy>`, then with `--set relevance` and `--set mood`, on `origin/main` and on this branch | the `rankings` in `eval/reports/golden*.json` are identical. On catalog `wd-2026-11-16` the P@5 values are 0.642, 0.560 and 0.433. | end, once |
| Age properties | `npm run eval:age -- --dir <copy>` | P1 100% for 2016, 2011 and 2008; P2 in the stated directions; P3 equal | end, once |
| Full gate and browser specs | `bash scripts/gate.sh --full` with its own `PW_PORT` | `PASS` | end, once, with nothing else running |

- **Catalogs.** The fixture catalog is `data/pglite-fixture`, built by `npm run setup:fixture`. Unit tests use `memory:`. The full-catalog checks (identity and age properties) read one full-catalog copy given with `--dir`.
- **Data rule.** Never open or copy the data folder that a running server holds. Use a copy of a folder that no process has open, or a fresh `npm run setup` into a new folder. Check `select max(catalog_version) from film` on the copy. When it is not `wd-2026-11-16`, the identity check is equality with `origin/main` on that copy only.
- **Final run.** One run, made by any executor: the full gate, then a re-run of each failed spec alone, once. It reports pass, flake (passes alone) or real (fails alone, with the test name and the first error line). Only real failures go back for a fix.
- **Proof each unit returns:** the `PASS` line, the names of new and changed tests, and for U9 the printed table.

---

## Definition of Done

- **Ratings:** every surface in R1 shows the same three levels. Change and clear work, and clear restores the earlier mark. No "Haven't seen" remains in the UI, the API schema or the specs. Legacy 1–10 ratings show as their band.
- **Taste screen:** about 30 films; each tap is saved, which a reload shows. "Show my picks" works at 0. Packs load. Badges update after rating, with no reload. The year step shows once and can be skipped.
- **Year of birth:** set, change and remove work on the Taste screen and on History. Profile delete and admin reset remove it. The privacy test passes, and the admin list shows only a band.
- **Engine:** the identity check passes on the fixture and on the full catalog. Age properties P1 and P3 pass and P2 is reported. The era line appears only under KTD8. The Family-safe and Teen-safe chips show.
- **Stats:** level counts, most-loved genres and badges are shown.
- **Global:**
  - The migration test passes, and 0000–0003 are unchanged.
  - There is no new dependency in `package.json`.
  - `grep -rn -e localStorage -e sessionStorage src | grep -i -e birth -e suitability` prints nothing.
  - All copy is in `src/i18n/en.ts`.
  - The UI works at 390 px in both themes with 44 px targets.
  - There is no layout jump on home first paint (`first-paint.spec.ts`).
  - The diff has no abandoned-attempt code, unused exports or commented-out code.
  - README and CHANGELOG are updated.

---

## Risks and Decisions

| # | Risk (ranked) | Decision taken |
|---|---|---|
| 1 | Scores drift with no year of birth. | The viewer is undefined when unset (KTD5), and new components appear only with a prior (KTD14). A snapshot captured before the change is checked at every unit, and the full-catalog check compares `rankings` with `origin/main` (Verification Contract). |
| 2 | A minor sees an unsuitable film because one path skips the rule, for example the SQL source, a seed request or the Taste grid. | One rule in `filters.ts` plus `suitabilitySql`, applied in every focus. A pg/memory parity test (U3). P1 is a blocking gate. |
| 3 | The year of birth of a child leaks. | KTD11. It is stored only in `profile.birth_year` in the local database. A privacy test covers the log, export, cookie and admin list (U2). The LLM payload test covers U4. It is never in local storage: KTD13 keeps only a flag. |
| 4 | The teen rule is weak on unrated films: 42% of MPA-rated films that pass the proxy are rated R. | Stated in the README "Limitations". Known MPA ratings always win over the proxy. The ingest of other certifications is deferred until its coverage is measured. |
| 5 | The cached profile summary and first paint change meaning, because `marked` now counts ratings from cards. | The head script does not change (KTD12). A viewer who rated from cards is no longer "new", which is correct under R2. `first-paint.spec.ts` covers it. |
| 6 | Export and import compatibility. | Format version 1 is unchanged. `not_seen` in old files is skipped and counted. The year is never exported (U1, U2). |
| 7 | Admin profile screens show stale counts or the year. | Counts use rated films. The list shows a band only (U2), and `admin-profiles.spec.ts` is updated. |
| 8 | E2E specs click the four old buttons and the 1–10 picker. | U10 lists every affected spec, and a grep check proves that none is left. |
| 9 | The not-seen cleanup changes what a screen shows. | KTD2 deletes whole (profile, film) histories whose latest row is `not_seen`, so the visible state is kept. A checksum and `buildProfile` equality test cover it (U1). |
| 10 | MPA coverage is skewed to recent films, so the kids rule removes most pre-1990 films and the era effect for children is mixed up with the filter. | P2 compares the same viewer with and without `ageEra`, so the filter is held constant. |
| 11 | The kids rule plus a "scary" mood leaves fewer than 5 picks. | Accepted. The engine already returns fewer picks when the filters leave fewer. The chip says why. |
| 12 | 30 tiles at 390 px make a long page, and covers cost bandwidth. | Covers load lazily as today. The final browser run checks for sideways scroll and tap sizes. |
| 13 | A legacy `seen` row rated 1–4 shows "Not for me" but does not lower the taste. | Accepted to keep existing picks the same (Scope Boundaries). |

---

## Open Items to Confirm During the Work

- **Visible themes on the e2e fixture.** The source counts suggest drama, thriller, crime, comedy, 2000s and 2010s. U5 asserts the computed list, and U10 picks the Drama pack only after that test confirms it.
- **Age properties on the full catalog.** P2 may need tuning within the KTD15 bounds. If it fails at the bounds, stop (Goal Capsule).
- **Precision of the teen proxy on unrated films.** It cannot be measured without labels. It is reported only as the rated-subset figure.
- **Catalog version of the measurement copy.** It is checked before the identity run (Verification Contract).
- **Wikidata ids for non-MPA certifications.** These are for the deferred ingest. Confirm them with a query and do not assume them.

---

## Sources

- `.docs/solutions/logic-errors/undo-on-an-append-only-reaction-log-2026-11-25.md`: clear and undo on the latest-row-wins log (KTD1, U6).
- `.docs/solutions/logic-errors/request-first-taste-second-2026-11-16.md`: why priors never touch `fitScore` or retrieval (KTD7).
- `.docs/solutions/best-practices/add-a-new-title-kind-without-moving-scores-2026-11-25.md`: the checksum and identity pattern (U1, U3).
- `.docs/solutions/best-practices/golden-set-discipline-2026-11-16.md`: golden sets stay fixed; the age set is rule-based (KTD15).
- `.docs/solutions/database-issues/pglite-single-connection-per-data-folder-2026-11-16.md`: the data rule for measurement copies.
- `.docs/solutions/build-errors/next-build-overwrites-served-build-folder-2026-11-25.md`: a separate `NEXT_DIST_DIR` for the screenshot server (U11).
- `.docs/plans/2026-11-26-admin-ui-plan.md`: overrides, index invalidation and marks export format v1, which this plan builds on.
- `src/llm/fact-check.ts`: the token-based check, so the new reason kind needs no change there.

---

## Deviations

Part A (U1–U5, U9).

- **R19 narrowed: a topic word makes a request explicit (U4, U9).** This replaces R19 where they differ. The age priors (the era term and the under-13 mood prior) and the era line apply only to a request whose text names no topic: mood chips, no text, or text with only mood, feel and constraint words ("something cozy under 100 minutes", "slow and dark"). Text with any other word (a genre, style, era, subject, title or person) is explicit and gets no prior, also in mood focus. The suitability filter for minors still holds for every request.
  - Reason: the parser reads "a black-and-white film noir" as `{ queryVector, moodId: 'dark_gritty', axisTarget: { tone: 1 } }`. That is mood focus, so under the old R19 the priors applied and KTD15 P3 failed for every birth year at every tuned weight. The query and the parser's reading of "noir" stay as they are.
  - How: `namesTopic(text)` in `src/server/parse-text.ts` removes the constraint phrases and the feel words, then drops connectives and mood words (the words of the mood names that name no genre, and a short synonym list). Any word left is a topic. `parseText` and `llmParseText` set `request.namesTopic = true` from the user's text, and `scoringContext` gives no age prior when it is set. `nothingRead` ignores the field.
  - No explicit query was added to the age set: KTD15 fixed the set before any pick was seen.
- **Age evaluation on the 12,000-film copy, default weights (`ageEra` 0.1, `kidsMood` 0.05).**

  | Birth year | P1 | Median year: prior / ageEra 0 / no year | P2 | P3 |
  |---|---|---|---|---|
  | 2016 | 75/75 | 1999 / 1976 / 1987 | ok | 3/3 |
  | 2011 | 75/75 | 2004.5 / 1987.5 / 1987 | ok | 3/3 |
  | 2008 | 75/75 | 2007 / 1992 / 1987 | ok | 3/3 |
  | 1990 | — | 2005 / 1987 / 1987 | ok | 3/3 |
  | 1960 | — | 1982 / 1987 / 1987 | ok | 3/3 |

  P1 and P2 also hold at 0.05 and 0.2. The eval step of `src/eval/gate.ts` passes on the copy.
- **`age.json` report fields (U9).** Each row's `explicitEqual` has two extra fields: `skipped` (no local model) and `differences: [{ queryId, rank }]`, the P3 first differing rank. When a property does not apply to a row, `p1`, `p2` or `p3` is `null`.
- **`ageFloor` moved to U2 (U2).** `ageFloor` and `src/engine/age.ts` landed in U2, because the admin age band needs them.
- **The year stays out of other responses (U2).** `PATCH /api/v1/profile` answers the summary without `birthYear` (KTD11). The admin `renameProfile` answers `{ id, label, createdAt, lastSeenAt }`.
- **Migration journal filter (U1).** `admin-schema.test.ts` and `backups.test.ts` cut the migration journal by number (`<= 2`). The old "not 0003" filter kept 0004, so the migrator skipped 0003.
- **Interim `Onboarding.tsx` (U1).** It got the smallest change: it reads `ratings`, and "Haven't seen" is gone. Until U7, re-saving a legacy 1–10 rated film posts its kind with a null rating.
- **Optional age components (U4).** `Components` gains optional `era` and `kidsMood`. They are present only for a viewer's mood request that names no topic. The invariant check reads the five base components, and it subtracts the age terms before the pre-penalty bound.
- **CLI check (U4).** `data/pglite-fixture` from `setup:fixture` has no mood rows, so every bare mood gives 0 picks there, with or without `--born`. The command still exits 0. The check with picks ran on a catalog built by `src/db/fixture-catalog.ts`.
- **Counterfactual rank (U4).** The rank without the era runs only when the era weight is above 0.
- **Stats payload (U5).** All numeric averages are gone: `ratings.average`, the histogram, `byRating`, and the per-genre and per-person `average`. Per-genre and per-person `rated` is gone too. `genres`, `directors` and `actors` are flat top-5 lists by seen titles. `mostLoved` also leaves out genres with no loved title.
- **Interim `Stats.tsx` (U5).** It lost the average tile, the histogram and the "Best rated" column. Their copy keys and CSS were removed.
- **Theme counts (U5).** Catalog counts include only films that are visible and embedded, the same condition as a pack. Counts are cached per suitability rule (none, kids, each teen age).
- **`no_pack` error (U5).** `?pack=<id>` answers 404 `no_pack` in three cases: a hidden theme, `series`, and a pack not offered to this viewer.
- **Hidden films in badges (U5).** Badges count a rated film after an admin hides it.
- **Onboarding film count (U5).** `onboardingFilms` still returns 15. The change to 30 is U7's (U7 Files).
- **Two names for the loved threshold.** The threshold is 8 in both. `LOVED_MIN_RATING` (rating.ts, client-safe) and the existing `LIKED_RATING` (profile.ts, server) are separate constants.
- **Review pass (after U11).** Changes decided after the final run, with the review fixes.
  - **Family lean for children.** For a viewer under 13 on a bare mood that names no topic, a film with no family-leaning genre (`family`, `animation`, `comedy`, `adventure`, `fantasy`, `music`; `FAMILY_GENRES` in `src/engine/age.ts`) gets `kidsFamily = -0.25` in its score and components. The mood axes are not used: they read "In the Mood for Love" as light and calm. The term does not shrink, removes no film and is absent with no year and from 13. The age evaluation adds P4 (blocking): when a child's top 30 for a generic query holds five family-leaning films, every top-5 pick has a family-leaning genre. Cozy, born 2016: before "In the Mood for Love", Freaky Friday, Happy Feet, The Parent Trap, Elf; after Freaky Friday, Happy Feet, The Parent Trap, Elf, City Lights. At 0.15 and 0.2 a 2016 viewer still had a non-family pick ("Conclave") with twelve family-leaning films in the top 30.

    | Birth year | P1 | P4 | Median year: prior / ageEra 0 / no year | P2 | P3 |
    |---|---|---|---|---|---|
    | 2016 | 75/75 | 60/60 | 1995 / 1978.5 / 1987 | ok | 3/3 |
    | 2011, 2008, 1990, 1960 | as above | — | as above | ok | 3/3 |

  - **Phone Taste first screen.** This replaces "Theme chips wrap and never scroll sideways" (U7) below 640 px: the chips sit in one row that scrolls sideways, a focused chip scrolls into view whole, and the "N more" chip and `data-extra` are gone. The head is compact (`hero-compact`), the lead is shorter, and the chip and search labels are hidden on a phone only (`visually-hidden-narrow`). 390x844 shows four whole films after the year step; 1440x900 still shows five.
  - **Status line.** On a phone the toast sits at the top of the screen, so it does not cover the controls of the card below the one just rated. A desktop keeps it at the bottom centre.
  - **Header search.** The visually hidden submit button is gone; Enter submits the one-field form.
  - **Review fixes.** A marks import skips every event of a film whose latest event in the file is `not_seen`, as migration 0004 does. The CLI rejects a `--born` or `--ref-year` that is not a year. A year change aborts a pack load, and a failed pack returns the active chip to the films the grid shows. A failed year save rethrows a plain error, so `route()` never logs the year in a query's parameters.

---

## API as built (part A)

All routes are under `/api/v1`, `runtime = 'nodejs'`, `dynamic = 'force-dynamic'`, and go through `route()` in `src/server/api.ts`.

Common rules:
- **Session.** The device profile comes from the signed `cm_device` cookie. The first call sets it with `Set-Cookie`.
- **Caching.** Every answer is `cache-control: no-store`.
- **Maintenance.** While a restore runs, every route answers `503 maintenance`.
- **Errors.** `{ "error": { "code", "message", "issues"? } }`. Codes: `invalid_json`, `invalid_request` (with `issues: [{ path, message }]`), `unknown_film`, `unknown_series`, `unknown_theme`, `no_pack`, `model_unavailable`, `maintenance`, `server_error`.

| Method | Path | Request | Response | Errors |
|---|---|---|---|---|
| GET | `/profile` | — | `ProfileSummary & { birthYear: number \| null }` | — |
| PATCH | `/profile` | `{ birthYear: integer 1900..current UTC year \| null }`, strict; `null` removes it | `ProfileSummary` (no `birthYear`) | 400 `invalid_json`, `invalid_request` (a non-integer, a string, 1899, next year, `{}`, extra fields) |
| DELETE | `/profile` | — | `{ reset: boolean }`, cookie cleared; the year goes with the row | — |
| GET | `/onboarding` | — | `{ films: FilmView[], ratings: FilmRating[], minMarks: 10, birthYear: number \| null, themes: ThemeOffer[] }`. `films`: 15 films that pass the viewer's rule (U7 makes it 30), then any rated film not among them | — |
| GET | `/onboarding?pack=<themeId>` | — | `{ films: FilmView[], ratings: FilmRating[] }`. Up to 24 films, by sitelinks desc, `pop_pct` desc, id; each film is visible, embedded and passes the viewer's rule. `ratings` covers only these films | 400 `unknown_theme` (id not in the registry), 404 `no_pack` (hidden theme, `series`, or fewer than 10 suitable films for this viewer) |
| POST | `/onboarding` | `{ marks: [{ filmId, kind: 'love' \| 'seen' \| 'dislike' }] (≤ 100), cleared?: filmId[] (≤ 100) }`, at least one entry; `cleared` deletes those films' love, seen and dislike rows | `ProfileSummary` | 400 `invalid_request` (`not_seen` included), `unknown_film` |
| POST | `/reactions` | `{ filmId, kind: 'love' \| 'seen' \| 'dislike' \| 'watchlist' \| 'hide' \| 'not_this', rating?: 1–10 (seen only), requestId? }` | `ProfileSummary` | 400 |
| DELETE | `/reactions` | `{ filmId, list: 'history' \| 'watchlist' \| 'hidden' \| 'not_this' }` | `ProfileSummary` | 400 |
| PUT | `/series/watch` | `{ seriesId, seasonsSeen?: n \| 'full', rating?: 1–10 \| null }` | `WatchState`: `{ seriesId, seasonsSeen, full, rating, episodesSeen, minutes, estimated }` | 400 `unknown_series`, `invalid_request` |
| GET | `/badges` | — | `Badge[]`: two per visible theme, in registry order, `rated` first | — |
| GET | `/stats` | — | `Stats` (below) | — |
| POST | `/recommend` | unchanged | unchanged, plus `understood.suitability?: 'family' \| 'teen'` | unchanged |

**Types.**
- `ProfileSummary`: `{ marked, tasteFilms, liked, minMarks: 10 }`.
  - `marked`: films whose latest kind is `love`, `seen` or `dislike`, from any screen (KTD12).
  - `tasteFilms`: films that shape the taste (loved, disliked, watchlisted, rated). "It was OK" does not count.
  - `liked`: loved films.
- `FilmRating`: `{ filmId, level: 'loved' \| 'ok' \| 'not_for_me' }`.
- `ThemeOffer`: `{ id: ThemeId, pack: boolean }`. It lists only visible themes, those with at least 10 catalog titles. `pack` is false for `series`, and for a minor's theme with fewer than 10 suitable films.
- `Badge`: `{ themeId, kind: 'rated' \| 'loved', count, goal: 10, earned }`. `count` can pass the goal; show `min(count, goal)/goal`.
  - Films count as rated when the latest kind is `love`, `seen` or `dislike`, and as loved only when it is `love`. A legacy `seen` row at 7 is rated, not loved.
  - Series count as rated when the rating is not null, and as loved from a rating of 8.
- `ThemeId`, in registry order: `action`, `comedy`, `drama`, `science_fiction`, `horror`, `thriller`, `romance`, `animation`, `documentary`, `crime`, `fantasy`, `classics`, `1970s`, `1980s`, `1990s`, `2000s`, `2010s`, `2020s`, `franchise`, `series`. The registry is `THEME_IDS` in `src/server/themes.ts`. Import it there only as `import type`: the module is server code.

**Rating levels: read and write.** Use `src/server/rating.ts`. It has no runtime imports, so client components can use it.

| Level | Film write (`POST /reactions`) | Series write (`PUT /series/watch`) |
|---|---|---|
| Loved it | `kind: 'love'` | `rating: 9` |
| It was OK | `kind: 'seen'`, no rating | `rating: 6` |
| Not for me | `kind: 'dislike'` | `rating: 3` |

- **Film write.** Use `levelKind(level)` for the kind.
- **Film clear.** Send `DELETE /reactions { filmId, list: 'history' }`. A watchlist mark under the rating comes back.
- **Film read.** Use `ratingLevel(kind, rating)`. A `seen` row with a legacy 1–10 rating reads in bands: 8–10 loved, 5–7 ok, 1–4 not for me. Sources:
  - `ratings` from `/onboarding`;
  - `seenKind` and `rating` in search `TitleState`;
  - `kind` and `rating` of `history` entries in `/profile/lists`.
- **Series write.** Use `SERIES_LEVEL_RATING[level]` for the rating.
- **Series clear.** Send `rating: null`.
- **Series read.** Use `seriesLevel(rating)`.
- **`RATED_KINDS`** is `['love', 'seen', 'dislike']`.
- **Legacy `POST /reactions` behaviour.** `kind: 'seen', rating: ≥ 8` is still stored as `love`.

**Stats.**

```ts
{
  seen: { films, series, episodes },
  time: { filmMinutes, filmsMissingRuntime, seriesMinutes, seriesMissingTime, totalMinutes, estimated }, // unchanged
  levels: { films: { loved, ok, notForMe }, series: { loved, ok, notForMe } },
  rated, // films with a level and rated series; show "Most loved" from 5 (minimums.favourites)
  mostLoved: [{ genre, loved, rated }],
  genres: [{ genre, films }],
  directors: [{ id, name, films }],
  actors: [{ id, name, films }],
  decades, unknownYear, timeline, timelineEarlier, lowData, // unchanged
  minimums: { favourites: 5, rated: 3, personFilms: 2 },
}
```

- `levels.films` reads legacy 1–10 ratings in their bands. `levels.series` counts only rated series.
- `mostLoved` holds up to five genres. Each has at least `minimums.rated` rated titles, films and series alike, and at least one loved. Order: loved share, then loved count, then genre id.
- `genres`, `directors` and `actors` are the top five by seen titles. A person needs `minimums.personFilms` titles.

**Examples.**

```jsonc
// GET /api/v1/onboarding (e2e fixture, adult)
"themes": [{ "id": "comedy", "pack": true }, { "id": "drama", "pack": true }, { "id": "thriller", "pack": true },
           { "id": "crime", "pack": true }, { "id": "2000s", "pack": true }, { "id": "2010s", "pack": true }]

// GET /api/v1/onboarding?pack=drama (e2e fixture: 22 films)
{ "films": [{ "id": "Q47221", "title": "Taxi Driver", "year": 1976, "runtimeMin": 114, "genres": ["crime", "drama", "thriller"],
              "primaryGenre": "crime", "excerpt": "A lonely, sleepless veteran driving a ni…",
              "wikipediaUrl": "https://en.wikipedia.org/wiki/Taxi_Driver", "look": { "tone": 5, "intensity": 3 } }, …],
  "ratings": [{ "filmId": "Q47221", "level": "loved" }] }

// GET /api/v1/badges (one entry)
{ "themeId": "drama", "kind": "loved", "count": 7, "goal": 10, "earned": false }
```

**Themes on the catalogs.**
- **Full catalog (12,000 films, 2,998 series).** All 20 themes are visible. A 2016 viewer gets packs for every theme except `documentary` (6 suitable) and `series`.
  - Title counts: drama 6,756; comedy 2,915; series 2,998; action 2,539; 2010s 2,546; 2000s 2,520; classics 2,340; thriller 2,289; crime 1,976; romance 1,692; 1990s 1,618; franchise 1,409; horror 1,399; science_fiction 1,149; 1980s 1,119; fantasy 1,049; 2020s 993; 1970s 864; documentary 200; animation 79.
- **e2e fixture (48 films, 8 series).** Six themes are visible: comedy 12, drama 22, thriller 15, crime 13, 2000s 11, 2010s 17. A viewer under 18 gets `pack: false` on every theme. The most suitable films for a 14-year-old is drama with 8.

**Copy and chips (`src/i18n/en.ts`).**
- **Themes.** `t.themes[id]` = `{ label, what, rated, loved }`. `rated` and `loved` are the two badge names. Descriptions: `t.badges.rated(t.themes[id].what, goal)` gives "Rate 10 dramas", and `t.badges.loved(…)` gives "Love 10 dramas".
- **Era reason.** `t.reasons.eraFit` is "From the years your taste in films took shape". It shows only for a viewer with a year of birth and a mood request whose text names no topic (narrowed R19, see Deviations). It is never sent to the LLM. A pick it leads is never reworded.
- **Suitability chip.** `t.understood.suitability.family` / `.teen` render "Family-safe" and "Teen-safe". `UnderstoodChips` already renders the chip with `data-testid="understood-suitability"`.
- **Removed keys.** `t.stats` lost `average`, `outOf`, `fromRated`, `noRatings`, `histogramTitle`, `histogramLabel`, `bestRated` and `bestRatedNote`. `favouriteMeta` now takes `(count)`. `t.onboarding.notSeen` is gone.

**Admin.** `GET /api/admin/profiles` rows gain `ageBand: 'under_13' | 'teen' | 'adult' | null`. The year itself is never sent. `ratings` counts rated films (latest kind in `RATED_KINDS`). A reset clears the year.

**For the screens and specs.**
- The interim `Stats.tsx` has no `stat-average` tile and no `stats-histogram`. Until U8 and U10, the e2e assertions on them (`stats.spec.ts`, `series.spec.ts`) and on "Haven't seen" fail.
- `npm run eval:age -- --dir <folder>` prints the KTD15 table and writes `eval/reports/age.json`.

## UI as built (part B)

U6 and U7 as shipped on `feat/taste-ratings-badges-age`. U8 (Stats), U10 (browser specs) and U11 (docs) build on this.

### Components and hooks

| Name | File | Props / signature | Example |
|---|---|---|---|
| `RatingChoice` | `src/components/RatingChoice.tsx` | `{ title: string; value: RatingLevel \| null; onChange(next: RatingLevel \| null): void; prompt?: string; tile?: boolean }`. A tap on the checked level calls `onChange(null)`. `prompt` adds the visible line "Seen it? Rate it" (cards); `tile` draws icons only (Taste grid), the words stay as the radio names in a visually hidden span. | `<RatingChoice title={film.title} value={ratings.levelOf(film.id)} prompt={t.rating.prompt} onChange={(l) => void ratings.rate(film, l)} />` |
| `LEVEL_ICONS`, `nextLevel` | same | `Record<RatingLevel, LucideIcon>` (Heart, Meh, Frown); `nextLevel(current, tapped)` | `const Icon = LEVEL_ICONS[level]` |
| `RatingLegend` | same | no props; one `aria-hidden` line with the three icons and words, above icon-only controls | `<RatingLegend />` |
| `useRatings` | `src/components/useRatings.ts` | `useRatings({ say, requestId?, onSaved?(s: Summary), toasts = true })` returns `{ levelOf(id, initial?), rate(film, level \| null, initial?), countRated(initial: Map), settled(): Promise }`. Every tap goes through one serial queue (last tap wins, a failure reverts and shows `t.actions.failed`); every save calls `rememberSummary`. With `toasts`, a save shows "Rated X: Loved it." with Undo. | `const ratings = useRatings({ say: setToast, onSaved: setLive })` |
| `storedRating`, `levelOf`, `storedLevel`, `StoredRating` | same | stored kind + old 1-10 rating ⇄ level | `ratings.levelOf(e.film.id, storedRating(e.kind, e.rating))` |
| `createSaveQueue` | `src/components/save-queue.ts` | `createSaveQueue<V>(show)` → `{ set(id, next, before, save), settled() }` | used by `useRatings` |
| `rateFilm`, `ratingRequest` | `src/components/feedback-client.ts` | `rateFilm(filmId, level \| null, extra?)` → POST `/api/v1/reactions` with the level's kind, or DELETE `{list:'history'}` for null; returns the profile summary | `await rateFilm(id, 'loved')` |
| `seriesRatingBody` | `src/components/SeriesCard.tsx` | `(seriesId, level \| null)` → PUT `/api/v1/series/watch` body, rating 9/6/3 or null | `putWatch(seriesRatingBody(s.id, level))` |
| `Badges` | `src/components/Badges.tsx` | `{ badges: readonly Badge[]; celebrate?: ReadonlySet<string> }`; six shown, then "Show all N". Also `sortBadges`, `newlyEarned(before, after)`, `badgeKey` (`"drama:rated"`), `badgeName`, `BADGES_SHOWN`. | `<Badges badges={await api<Badge[]>('/api/v1/badges')} />` |
| `BirthYearField` | `src/components/BirthYearField.tsx` | `{ initial: number \| null; step?: boolean; testId: string; onDone?(year: number \| null): void }`; PATCH `/api/v1/profile`. `step` adds Skip. Also `birthYearError(value, thisYear)`. | `<BirthYearField initial={birthYear} testId="history-age" />` |
| visitor helpers | `src/components/visitor.ts` | `AGE_ASKED_KEY = 'cinematch.ageAsked'`, `showAgeStep(year, asked)`, `ageAsked()`, `markAgeAsked()`, `forgetAgeAsked()`; the flag never holds the year | `showAgeStep(taste.birthYear, ageAsked())` |

Screens: `PickList` (Tonight, Similar) gets `onRated?(s: Summary)`; `SearchResults`, `SeriesCard`, `ProfileLists` (My list, History, watched series) render `RatingChoice`. `ResetProfile` takes `{ birthYear, onReset }` and holds the History year field; on History it comes after all the lists.

Taste tiles are compact: a thumb cover (`FilmCover variant="thumb"`) beside the visible title (`h3.film-tile-title`, two lines, then an ellipsis) and "year · genre", with the icon-only levels below. A tile is 130 px tall: 8 whole films per screen at 390x844, 20 at 1440x900. A rated tile rings its cover in the level colour (accent for Loved it). Removed: `RatingPicker`, `SeenToggle`, the 1-10 selects, the History kind badges and every "Haven't seen" string.

### i18n keys (`src/i18n/en.ts`)

- `rating.{loved, ok, not_for_me, group(title), prompt, saved(title, level), cleared(title), seriesCleared(title)}`
- `onboarding.{title, lead, gridTitle, progress(n, goal), progressDone(n), themesTitle, wellKnown, packError, search*, continue, saving, loading, error}`
- `age.{title, optional, why, label, placeholder, save, skip, remove, saved(year), removed, failed, errors.{empty, digits, early, future}}`
- `badges.{title, lead, count(earned, all), rated(what, goal), loved(what, goal), progress(count, goal), earned, won(names), showAll(n), showFewer}`; names in `themes.<id>.{label, what, rated, loved}`

### CSS prefixes

`rating-choice*` (cards.css; `.rating-choice-tile` on Taste), `rating-legend`, `film-tile*` (`film-tile-head`, `film-tile-title`, `film-tile-meta`, `[data-level]`) and `.film-tiles.is-loading`, `theme-packs` / `theme-chip*`, `badges*` (`[data-celebrate]` animates only under `prefers-reduced-motion: no-preference`), `age*`, `taste-bar`, `profile-panels` (screens.css).

### Hooks for browser specs

| What | Locator |
|---|---|
| Rating control (every card, list row, tile) | `getByTestId('rating-choice')`, role `radiogroup`, name `Your rating of <title>` |
| Levels | role `radio`, names `Loved it`, `It was OK`, `Not for me`; also `[data-level="loved"\|"ok"\|"not_for_me"]`; state in `aria-checked`. Only the checked level (else Loved it) has `tabindex=0`; arrow keys move focus. |
| Rated tile | `getByTestId('onboarding-film')` with `data-film-id` and `data-level` once rated; the title is a visible `h3` (heading name = full title). Tile levels have no visible words: use the role names or `data-level`. |
| Year step (first Taste visit) | `getByTestId('age-step')`; input `birth-year-input` (label `Year of birth`); buttons `age-save` (Save), `age-skip` (Skip) |
| Year field on Taste / History | `taste-age` / `history-age`; `age-remove` (Remove) once a year is set; status line `role=status` |
| Theme packs | `pack-default` (Well-known), `[data-testid="theme-chip"][data-theme="<id>"]`, `aria-pressed`; on a phone all chips sit in one row that scrolls sideways (Review pass) |
| Badges | section `badges`; items `badge` with `data-badge="<theme>:<rated\|loved>"`, `data-earned`, `data-celebrate` (just earned); `badge-name`, `badge-progress` ("7/10") |
| Progress and finish | `progress` ("N of 10 rated", then "N rated"); `onboarding-continue` ("Show my picks", never disabled, "Saving…" while saves finish) |
| Toast | `toast`; on Taste a new badge says `Badge earned: <names>!` |

### For Stats (U8)

- Badges: render `<Badges badges={…} />` with the rows of GET `/api/v1/badges`; no new component or style is needed.
- Three-way split: labels from `t.rating.{loved, ok, not_for_me}`, icons from `LEVEL_ICONS` (or `<RatingLegend />` as a key), order from `RATING_LEVELS`; map stored rows to levels with `levelOf(storedRating(kind, rating))` (old 1-10 ratings fall into their band).

## UI as built (U8)

- `Stats` loads `/stats` and `/badges` together with one abort signal. Either failure shows the error state; retry reloads both. Aborted requests cannot update the next screen.
- `StatsView` renders loading, error, empty and ready states. No rated titles (`rated === 0`), including watched but unrated series, shows an invitation to Taste. Series-only ratings remain visible.
- `RatingSplit` uses `levels.films` and `levels.series`, `RATING_LEVELS`, `LEVEL_ICONS` and the shared rating labels. `ratingShares` uses largest-remainder rounding: whole percentages total 100 for a nonempty split, zero otherwise. Counts are already banded by the server.
- Existing title counts, time and time split, timeline, decades and flat top-five genre/person lists remain. `mostLoved` shows from `rated >= minimums.favourites`; each row shows loved/rated and its rounded loved percentage. An empty qualifying list explains `minimums.rated`.
- The existing `Badges` component renders earned and unearned badges, capped progress and expansion. The Taste link remains available even when no badge theme is visible. No new badge styles or component.
- CSS uses theme tokens, shrinkable grid children, wrapping long names and count text, and 44px minimum button heights. Headline skeletons and tiles use two columns on wide screens. Browser/theme viewport checks are deferred to U10; no browser was run for U8.

### Copy

`stats.lead` is now "Counted from the films and series you rated on this device."
New keys: `stats.filmRatings`, `seriesRatings`, `noRatings`, `levelCount(count, percent)`, `mostLovedTitle`, `mostLovedEmpty(min)`, `lovedMeta(loved, rated, percent)`, `earnBadges`.
Updated keys: `stats.loading`, `emptyTitle`, `empty`, `toTaste`, `lowData`. Removed unused `stats.toTonight`. Rating words reuse `rating.{loved,ok,not_for_me}`; badge copy reuses `badges` and `themes`. No averages, histogram, numeric rating picker, or best-rated column remain.

### Browser hooks and accessible names

- States: `stats-loading` (`role=status`), `stats-error` (`role=alert`, button "Try again"), `stats-empty` (heading "No ratings yet", link "Rate films you know" to `/onboarding`). Ready wrapper: `stats`.
- Headlines: `stat-films`, `stat-time`.
- Rating sections: `stats-film-ratings` / heading "Film ratings", `stats-series-ratings` / heading "Series ratings". Rows have `data-level="loved|ok|not_for_me"`; definition terms are "Loved it", "It was OK", "Not for me". Values are count and whole percent.
- Badge hooks are unchanged: section `badges` / "Your badges"; `badge` with `data-badge`, `data-earned`; `badge-name`, `badge-progress`. Expansion buttons "Show all N" / "Show fewer" have `aria-expanded`. `stats-earn-badges` is the link "Earn more badges on Taste" to `/onboarding`.
- Time: `stats-time-split` / "Where the time went"; rows `time-films`, `time-series`, `time-total`.
- Lists: `stats-genres` / "Favourite genres", `stats-directors` / "Directors", `stats-actors` / "Actors". Each contains `by-count`. `stats-low-data` replaces these below the seen threshold.
- `stats-most-loved` / "Most loved genres"; `stats-decades` / "Decades"; `stats-timeline` / "Last 12 months". Timeline items have month/year and title count accessible labels.
- Every section uses `aria-labelledby` pointing to `<testId>-title`, except shared Badges (React-generated id) and the time split (`time-split-title`).

### Verification

Added 11 unit/component cases in `src/components/__tests__/stats-format.test.ts`, using the existing static-markup test pattern and the current flat Stats payload. Updated one existing Stats copy test in `src/i18n/__tests__/ui-text.test.ts`. Existing server Stats tests already use the U5 payload and remain unchanged. Gate result recorded after execution below.

Acceptance: `bash scripts/gate.sh` printed `PASS` on attempt 2 (2026-11-29). No build, server, browser, network calls, commits or branch changes.
