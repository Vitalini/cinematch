---
title: New Releases - Plan
type: feat
date: 2026-12-24
origin: .docs/brainstorms/2026-12-22-fresh-films-and-gamification.md
artifact_contract: ce-unified-plan/v1
product_contract_source: legacy-requirements
execution: code
---

# New Releases - Plan

The lists are not called "In cinemas now"; KTD1 says why.

## Goal Capsule

- **Objective:** a person who opens Tonight sees which films came out in the last 8 weeks, which of them had a cinema release, and which come next. The data is open, needs no key, and does not change the mood picks.
- **Honesty rule:** the product never says that a film is showing now. No source of this plan can prove it (KTD1).
- **Means:** a small table of its own, filled once a day from English Wikipedia and Wikidata (KTD1, KTD2), read by one public route and one profile route (KTD6).
- **Authority:** the origin file and `.docs/brainstorms/2026-12-22-redesign-requirements.md` (3.12, 3.13, step S5) for the product; this file for the method and for the changes to them listed in "Changes to the earlier requirements".
- **Shape:** 6 units in 3 pull requests: U1; U2 to U4; U5 and U6. U7 is optional, needs a TMDB token, and is its own pull request.
- **Stop conditions:** guard E prints any difference; a film without an age tag reaches a viewer under 18 or a With-kids request; V5 or V6 fails.
- **Finish:** three green pull requests, each with its review done. Merges and the live rollout wait for an explicit instruction. U7 is not part of the finish.

---

## Product Contract

### Summary

The app gets a list "New releases" (the last 8 weeks, worldwide, any channel) and a list "Coming soon" (the next 90 days).
Each film says how it came out when a source states it: "Cinema release", "Streaming", "Television", "Home video", or "Channel not stated".
Tonight shows three films of the first list as a shelf, and links to both lists.
Every row opens in place: the existing card detail for a film of the catalogue, a short fact panel for any other film.

### Problem Frame

The catalogue holds 12,584 films, 282 of them from the last 24 months.
A fresh film enters only with 54,000 article views over 30 days and a runtime on Wikidata.
A film released this week has neither, so the most talked-about releases are missing.
The stored release date is the earliest date, often a festival premiere, so it cannot say when a film came out for the public.
Open data gives release days. It gives no showtimes, so it cannot answer "what is on at a cinema near me today".

Measured on 2026-12-24 with the rule of this plan: 262 films came out in the last 8 weeks. Of the 100 most viewed, 56 have a source that confirms a cinema release, 11 have only streaming, television or video evidence, and 33 have no stated channel. 30 of the 100 are in the committed tag file.

### Requirements

Lists:

- R1. "New releases" holds films whose first reported public release is 0 to 56 days old, in any country and by any channel. It shows the 100 with the most article views in 7 complete days (KTD1, KTD3).
- R2. "Coming soon" holds films whose first reported public release is 1 to 90 days ahead. It shows the 100 with the most views, ordered by date. It has no taste order and no rating.
- R3. The date alone moves a film. On its release day it leaves "Coming soon" and can stand in "New releases" at the same moment, with no refresh. It leaves "New releases" 57 days after its release.
- R4. A row has a channel mark only from a source statement (KTD1). "Cinema release" means that the film ran in cinemas somewhere. No text says "now in cinemas", "showing" or "playing".
- R5. Both lists show the day of their data ("As of 24 December 2026"). When that day is more than 2 days old, they also say "This list was not updated since 14 December. Newer films can be missing."

Age:

- R6. A film without an age tag is never shown to a profile under 18, nor when With kids is in force. A film outside the catalogue has no age tag. With kids is in force by the chosen chip or by the "About you" answers, and the server decides it.
- R7. A film with an age tag passes the same suitability rule as the picks.
- R8. "Coming soon" shows no films under R6. The screen says why; Tonight does not link to it.

Tonight (step S5):

- R9. A shelf "New releases" stands after the ask block with three rows and one line: "First reported release worldwide. Not a cinema programme." It links to the full list and to "Coming soon".
- R10. The order is by views. Films that are seen, hidden, or of a never genre are left out. The full list offers "For your taste" as a second order when the profile has a taste, and says how many films it covers.
- R11. Every row opens in place. A film of the catalogue shows the existing card detail and "Add to list". Any other film shows a fact panel: release days with country, channel and source, genre, runtime, and the Wikipedia link. The panel leaves out what is not known. It has no rating, no reaction, no "Add to list" and no estimated age.
- R12. A film that joined the list after the last visit has the mark "New". The marks stay through a reload and go at the next visit. A film gets the mark once, also when it drops out of the first 100 and returns.
- R13. A strip above the title says how many films are new to the list since the last visit. It has "Show them" and "Close". It never shows on a first visit, and after Close it returns only for a later film. It has no countdown and no pressure words.
- R14. The shelf and the strip are absent when the lists were never filled. A failed load says so with "Try again". Old data, no data and "no film fits this profile" have three different texts.

Screens:

- R15. A screen `/new-releases` holds two views, "New releases" and "Coming soon".
- R16. "Coming soon" groups films by month and shows 20 rows, then "Show 20 more". A row reads "Expected 26 March 2027 · Science fiction". The lead says that dates can change.
- R17. The "New releases" view has the filter "Cinema releases" (R4 marks only). Its lead says: the list is worldwide; the day is the first one that the sources report; "Cinema release" does not mean that a cinema shows the film today; re-releases and late openings in one country are not in the list.

Service:

- R18. `GET /api/v1/fresh?window=now|soon` answers without a cookie, a profile or a stored trace, and can be cached. `now` is documented as "released in the last 56 days". It is the source for the later public API and the tool `fresh_films`.
- R19. The daily refresh is one command and one Admin job. A failed, partial or offline refresh keeps the last good lists.
- R20. The mood picks do not change.
- R21. README, About and NOTICE name the sources and the limits.

### Acceptance Examples

- AE1. A film has a festival date on 2 October, a release in Hungary on 3 December and one in the United States on 4 December. On 24 December it is in "New releases" with "First reported release: 3 December 2026, Hungary".
- AE2. A film from 1986 or 2006 returns to cinemas this month. It is in neither list, and R17 says so.
- AE3. A profile with a birth year that makes it 15 opens Tonight. The shelf holds only films with an age tag that passes the teen rule. There is no "Coming soon" link.
- AE4. The network is off for ten days. The lists still open, show the old "As of" day and the text of R5, and hold no film older than 56 days. A film that was due on day three stands in "New releases" from day three.
- AE5. A person visits on 14 December and on 24 December. The strip reads "3 films are new to this list since 14 December." A reload keeps the marks. Close removes the strip for this set.
- AE6. A film is postponed from 20 December to 20 February before it was released. The next refresh moves it to its new month in "Coming soon".
- AE7. Wikidata says "streaming media" for the United States day of a film. The row says "Streaming", never "Cinema release".
- AE8. The profile answered "I watch with kids". It opens Tonight and touches no chip. The first shelf that appears already holds only films that pass the With-kids rule.

### Success Criteria

- V5: the live lists hold 100 "New releases" and at least 60 "Coming soon" on the day of the rollout.
- V6: the check against sources outside Wikipedia, Wikidata and TMDB passes on the days, the marks and the omissions.
- Guard E prints identical picks and an identical top 20, before and after a refresh that filled the table.

### Scope Boundaries

Out of this plan, and what each one can build on:

- **Follow and email.** Hook: `new_release.id` (a Wikidata id that never changes), `release_date`, `releases`, `first_listed_at`.
- **Streaks, badges and other game parts.** Hook: `first_listed_at`; a reaction to a catalogue film needs nothing new.
- **Public API access from other origins, and the tool server.** Hook: `releaseList()` in `src/server/releases.ts` and R18. A field that asks for cinema films must be called `cinemaRelease`, not `inCinemas` (R4).
- **Typed "in cinemas now" on the ask box.** Hook: the address `/new-releases?channel=cinema`.

Considered and not built:

- **"Showing now".** It needs a dated listing of exhibitors for one market, under a licence that allows this use. None of the sources below is one. With such a source, a film without a current listing is "unknown", never "now".
- Showtimes, ticket links and cinemas near the person: the same reason.
- A country setting. All dates by country are stored in `releases`, so a later setting needs no new data.
- Tags on entry. The local tagger gives neither the family flag nor the age that R6 needs.
- A timer inside the server (KTD5).
- Entry of these films into the catalogue with less evidence (KTD2).

### Changes to the earlier requirements

| Earlier text | Change | Reason |
|---|---|---|
| 3.12: shelf "Fresh films", up to 24 months | "New releases", up to 8 weeks, with a mark for a confirmed cinema release | the owner asked what is showing now; this is the nearest statement that open data proves |
| 3.12: three rows before a mood, four after | three always | one rule, less movement on the page |
| 4.7: screen "All fresh films" | the first view of `/new-releases` | one list, one screen |
| 3.13: "Not filtered by age." | R6 and R8 | a film without an age tag is never shown under 18 |
| R18 of the origin: film leaves the day after release | leaves on its release day | "New releases" takes it over by the date alone |

---

## Planning Contract

### Sources

Checked on 2026-12-24. "Now", "soon" and "country" say whether the source gives that fact. No source here says what a cinema shows today.

| Source | Now | Soon | Country | Licence and terms | Key | Limits | Verdict |
|---|---|---|---|---|---|---|---|
| English Wikipedia infobox (`Film date`, `gross`), through the API | release day | yes | often | CC BY-SA 4.0 text; dates and sums are facts, the article is linked | no | serial requests, 50 titles each, `Retry-After` | **used**, first source of days; a gross confirms a cinema run, but not before the first release day |
| English Wikipedia categories (`2026 films`, `2027 films`, `Upcoming films`; streaming, television and video films) | candidates | candidates | no | as above | no | 500 names per request | **used** for candidates and for the streaming mark |
| Wikidata release dates with place and channel (P577, P291, P437) | release day | few | yes | CC0 | no | 60 s per query | **used**, second source of days; also type, genre, runtime. P437 is stated for only 8 of 262 films |
| Wikimedia article views | rank | rank | no | CC0 | no | 50 titles per request | **used** for the cap and the order |
| Wikipedia page "2026 in film" | partly | partly | United States mostly | CC BY-SA 4.0 | no | one page | rejected: free-form tables, and the infobox holds the same dates |
| TMDB release dates by country and type | release day and type | yes | yes | non-commercial, notice required, cache at most 6 months, no use with machine learning | yes | no fixed number published | optional, U7: marks for the token holder's own screen, never for entry, order or the public route. Its "now playing" list is also a window of release dates, not showtimes |
| OMDb | no list | no list | no | CC BY-NC 4.0 | yes | daily quota | rejected: no such list |
| Trakt calendars | yes | yes | yes | terms page not readable by a plain request, so not verified | yes | about 1,000 calls per 5 minutes, not verified | rejected: key, and terms not verified |
| IMDb files | year only | no | no | personal, non-commercial | no | daily files | rejected: licence, and no day |

The default works with no key. No page is scraped: all reads go through the public APIs.
TMDB terms: https://www.themoviedb.org/api-terms-of-use. OMDb: https://www.omdbapi.com/.

### Measurements behind the decisions

One reading on 2026-12-24. The last complete view day was 2026-12-22: 260 of 262 films had a count for it, and only 108 had one for 2026-12-23. "Views" below are the sum of 16 to 22 December.

| What | Number |
|---|---|
| Films with a first release day in the last 56 days, both sources merged by KTD1 | 262 |
| Of them, dated in the window by Wikidata alone | 89 |
| Films in the window by Wikidata alone that the merge leaves out, because of an earlier day in the infobox or a date before the 24 months | 9, for example Minotaur (`Q137612975`): Italy 29 October on Wikidata, France 14 October in the infobox |
| First 100 by views: views of the first, the 60th and the 100th | 7,999,786; 19,393; 5,686 |
| First 100: a source confirms a cinema release | 56 (55 by a gross in the infobox, 4 by P437, 3 by both) |
| First 100: only streaming, television or video evidence | 11 |
| First 100: no stated channel | 33 |
| First 100: in the committed tag file | 30. This is not the number of cards; U3 counts those |
| All 262: P437 stated on any date | 8 films. 2 of 499 date statements are deprecated |
| "Coming soon", 90 days | 118 |
| Same film dated by both sources | 213: same day 157, at most 7 days apart 190 |
| Infoboxes read with a release field | 2,326: one `Film date` 2,303, `Start date` 15, plain text 6, another template 2; two places joined in one slot 28 |
| Pages read for the infobox | 2,603 titles, 53 requests; the 2,133 titles of 2026 took 284 s with polite pauses |
| Old 30-day floor (54,000) against its 7-day share (12,600) | 80 against 76 films; 16 films differ |

### Key Technical Decisions

**KTD1. The list claims a first reported release, and a cinema mark only with evidence. It never claims a current run.**

- The day:
  - A release day counts when it is exact to the day and is either placed in a country or, in the infobox, has no place. A day placed at a festival, a city or a venue is stored and shown in the panel, but does not count as the public release. A day placed at a platform counts only when the film has no day in a country and none without a place.
  - A deprecated Wikidata statement is not read. A month or a year is not a day.
  - All days of both sources are kept, each with its source. When both date the same country, the infobox day counts.
  - The release day is the earliest day that counts. Its label is "First reported release", with the country when known.
  - A film with any date before the 24-month window (`freshWindow`) is a re-release and is left out.
- The channel, from evidence only:
  - `cinema`: a P437 of theatrical release (`Q47544021`) or limited release (`Q3491297`) on a date that is not in the future; or a sum of money in the infobox field `gross`. The template defines that field as the revenue of the theatrical run. A gross counts only when the first release day is not in the future.
  - `streaming`: a P437 of streaming media (`Q220499`) or video on demand (`Q723685`); a platform as the place of an infobox day; or a category of streaming films or of a platform's original films.
  - `tv` and `video`: a category of television films or of direct-to-video films.
  - A dated statement of any channel, P437 or a platform day, gives no mark before its own day. It stays in `releases` with its day, and only the fact panel shows it. A category has no date, so this rule does not touch it.
  - A film can have more than one channel. The row then shows each, for example "Cinema release · Streaming".
  - No evidence gives "Channel not stated". A country, a distributor's name or the words of the article are not evidence.
- Claim: no "Cinema release" mark is false, and the day is right within a week for at least 18 of 20 films.
- Evidence: 56 of the first 100 films get the cinema mark without a key. The first form of this decision ("first public release day at most 56 days ago means in cinemas now") failed. Four checked films had an earlier cinema day than both sources (1, 1, 1 and 7 days), and at least four streaming releases passed because Wikidata gives them a country. A film can also still run after day 56, and a listed one can have left the cinemas.
- What would prove it wrong: V6 finds one "Cinema release" mark that an outside source contradicts; or more than 2 of 20 days are off by more than 7 days.
- Rejected: the name "In cinemas now" (no source proves a run today); leaving streaming films out (one that also ran in cinemas would be lost, and a person wants to know them); every film without streaming evidence counted as a cinema film (33 of 100 have no statement); Wikidata alone (it dates 89 of the 262); the stored earliest date (festivals).

**KTD2. The lists live in their own table `new_release`, outside `film`.**

- Claim: a table that no film step and no engine query reads leaves the picks identical, and still lets a film without runtime, plot or tags be listed.
- Evidence: 70 of the first 100 films are not in the tag file. The catalogue needs a runtime, an English label, a plot, an embedding and tags. A new `film` row changes popularity percentiles, similarity scales and the candidate pool: 56 added films changed 6 of 92 golden results (README, "Fresh films"). `tv_series` is the precedent of a table kept apart.
- What would prove it wrong: guard E differs on the same frozen catalogue before and after a refresh that filled the table; or a reader of `film` is found that must know these films.
- How it stays out of the pick pool: `createPgSource` and `loadCatalog` read only `film`, `film_embedding`, `film_mood` and the overrides. A listed film that is also in `film` was in the pool before and stays there under the old rules. No file in `src/engine/` changes. The refresh writes no row of `film` or `film_mood`, so it tags nothing.
- Rejected: a new value of `film.lane`. It needs relaxed runtime and tag rules in the main table and moves the picks.

**KTD3. No view floor and no permanent pass. The first 100 by views of 7 complete days.**

- Views say how much people read about a film. They do not say that a cinema shows it, so they set only the order and the cap.
- All candidates of both windows are stored, about 380 rows. The cap of 100 is applied when the list is read, after the date window and the age rule. So a film that drops out and returns keeps its history, and a new opening needs no refresh to appear.
- The 7 days end on one common day for all films: the last day with a count for at least 90% of the candidates. The request asks for 12 days to have a reserve. A tie is broken by the numeric id.
- When the common day is more than 4 days old, the refresh keeps the earlier views, updates the dates, and logs it. A film without views stays in the list after the others. Late views never remove a film.
- Rejected: 12,600 views in 7 days as the share of the 30-day floor (16 of 262 films differ, and an opening week is not an average week); the floor passed once and kept (it fills the cap with old winners); views per day since release (it favours films one day old).

**KTD4. "Coming soon" has a cap, not a floor.**

- An unreleased film has few views, and the list is ordered by date, not by views.
- The 100 most viewed of the next 90 days are shown. A film with only a month or a year is not listed.

**KTD5. The refresh is a command and an Admin job; the machine's own scheduler runs it daily.**

- The app has no timer today and makes no request on its own. That stays.
- Without a daily run no new film gets in. The product says so by itself after 2 days (R5), and the Admin job list shows the last run.
- `npm run setup` runs the refresh once at its end, so a new copy starts with full lists. A failure there prints one line and does not fail the setup.
- The job needs no model and changes no catalogue table, so it makes no 420 MB backup and does not rebuild the search index.
- Rejected: a timer in the server. It would send requests without a person's decision and needs its own retry and lock rules.

**KTD6. Two routes over one function.**

- `GET /api/v1/fresh` is public and holds no taste. `GET /api/v1/profile/fresh` uses the device profile, orders by R10 and is never cached.
- One route for both would make a shared cache hold a personal order.
- The public route cannot know the profile, so no screen uses it, also not as a fallback after an error.
- The public answer gives `minAge` (a number, or null for "not rated") and takes `audience=family|teen`. No year of birth is ever in an address.

**KTD7. Views are the order; taste is a second order that a person chooses.**

- Taste needs an embedding and tags. As the default it would put about 70 of the 100 films below every matching catalogue film.
- "For your taste" on the full list runs the shipped engine: `recommend` with `onlyIds`, documentaries allowed, and `k` equal to the number of ids. Its reasons go through `cardLines`, as on the cards. The other films follow by views under the line "Not compared with your taste".
- No weight and no engine rule changes. No request is logged.
- Rejected: newest release first as the default. On 24 December the first three rows would be films with 305,074, 17,371 and 11,310 weekly views, and the three most read releases of the month would not be on Tonight.

**KTD8. The last visit is known only to the browser.**

- `profile.last_seen_at` changes with every request, so it cannot mark a visit.
- The browser keeps the start of this visit, the start of the one before and the time of the last use. A visit ends after 30 minutes without use.
- "New" compares `listedAt` with the start of the visit before. `listedAt` is `first_listed_at`; for a film that came out after the last refresh it is the release day. "Reset profile" clears the keys.

**KTD9. TMDB may add marks, only on the token holder's own screen (U7, optional).**

- The terms allow a non-commercial display with the notice and a cache of at most 6 months. They forbid use with machine learning. So TMDB data never enters the list, the order, the filter, the engine or the public route. This is the rule of the present poster layer.
- Without a token: the full lists, and the cinema mark on about 56 of the first 100 films.
- With a token: a cinema mark and the cinema day by country also for films where the open sources state no channel, with the TMDB credit. The number is not measured; U7 measures it.
- With or without a token: no statement that a film is on today.

### High-Level Technical Design

```mermaid
flowchart TB
  subgraph refresh [Daily refresh: command or Admin job]
    C[Category names] --> I[Infobox days, gross, categories]
    W[Wikidata days in the window] --> M[Merge days and channels by KTD1]
    I --> M
    M --> F[Wikidata facts: type, genre, runtime, all days with channel]
    F --> V[Article views, 7 complete days]
    V --> G{Guards of every window and source}
  end
  G -->|pass: one transaction| T[(new_release)]
  G -->|fail| K[keep the last good rows]
  T --> S[releaseList in src/server/releases.ts: window, age, cap]
  FI[(film, film_mood, overrides)] -->|join by id: age, card| S
  S --> P["GET /api/v1/fresh (public)"]
  S --> R["GET /api/v1/profile/fresh (views, or taste on request)"]
  R --> U[Tonight shelf, strip, /new-releases]
```

A film's life:

```mermaid
stateDiagram-v2
  [*] --> Soon: dated within 90 days
  [*] --> Recent: came out within 56 days
  Soon --> Recent: the release day comes, by the date alone
  Soon --> Soon: date moves
  Recent --> Soon: a source corrects the day to the future
  Recent --> [*]: 57 days after release
```

### Data

Table `new_release`, migration 0009. No foreign key to `film`: a film deleted from the catalogue stays listed without a card.

| Column | Type | Meaning |
|---|---|---|
| `id` | text, primary key | Wikidata id |
| `title` | text | display title |
| `article` | text | English Wikipedia article name, for the link |
| `release_date` | date | the release day of KTD1 |
| `release_country` | text, null | two-letter country of that day |
| `releases` | jsonb | every day of both sources: day, country or null, place kind (`country`, `event`, `platform`, `none`), channel or null, source (`infobox` or `wikidata`), source revision |
| `channels` | text[] | `cinema`, `streaming`, `tv`, `video`; empty when not stated |
| `channel_evidence` | jsonb | for each channel the statement: `p437`, `gross`, `platform` or `category`, with its value |
| `genre_buckets` | text[] | the existing genre buckets; empty when unknown |
| `runtime_min` | integer, null | Wikidata, else the infobox |
| `tmdb_id` | integer, null | the TMDB id on Wikidata (P4947), used only by U7 |
| `views_7d` | integer, null | views in the 7 complete days; null when there is no count |
| `views_through` | date, null | the last of these days |
| `first_listed_at` | timestamptz, null | when a refresh first saw it inside the first 100 of "New releases"; null before that, and again when its day moves to the future |
| `refreshed_at` | timestamptz | the last refresh that saw it |

An index on `release_date`. The table holds about 380 rows.
The refresh writes its day, its counts by window and source, and the views day to the existing `setup_step` table under the name `new-releases`. "As of" reads that day; no row there means "never filled".
"New releases" reads release days from today minus 56 days to today. "Coming soon" reads days from tomorrow to today plus 90 days. The cap comes last.

### Refresh

| Step | Requests, expected |
|---|---|
| Names in `Category:Upcoming films` and in `Category:<year> films` for each year the two windows touch | 6 to 8 |
| Infobox text, revision and Wikidata id of about 2,600 articles, 50 per request | about 53 |
| Wikidata: films with any date in the windows | 1 |
| Wikidata: facts of the 350 to 450 candidates | 2 to 4 |
| Categories of the candidates, with all continuations | about 15 |
| Views of the candidates | 8 to about 77: one answer holds the counts of at most 5 articles that the server has not stored yet |
| **Total** | **90 to 160, one at a time. Two full runs of 2026-12-24 made 91 requests in 50 s and 147 requests** |

The source can answer slower: 43 of the infobox requests once took 284 s. A retry counts as a request.

Measured for the views on 2026-12-24: 50 articles that nobody had asked for took 10 requests, 5 counts in each answer; the same 50 articles directly after that took 1 request. A run without the views makes 82 requests. So the number depends on the server's store and not on the code.

- All reads end before the first write. The write is one short transaction: upsert the rows of this run, delete rows whose day is outside both windows.
- A row that a good run no longer returns is hidden (its `refreshed_at` is older than the run) and kept until its window ends. So `first_listed_at` survives a gap.
- A failed request after the client's own retries stops the run. An answer with a missing page record or an open continuation is a failed request, also with status 200.
- **Guards.** Each one alone stops the run before the write, keeps the last good rows and names the number in the error:
  - "New releases" candidates: at least 100, and at least half of the last good run.
  - "Coming soon" candidates: at least 60, and at least half of the last good run.
  - Films dated by the infobox, and films dated by Wikidata, each counted alone: at least half of the last good run; on a first run at least 100 and 40.
  - Of the infoboxes with a release field, at least 90% give a day, a month or a year.
- The step row marks a finished UTC day. A second run on that day ends at once with 0 requests and 0 writes; `--force` runs it again. The cache of an Admin job is deleted on success, so the marker, not the cache, gives this. A run that kept earlier views (KTD3) does not set the marker, so a later run on the same day tries again.

### Assumptions

- The two categories, the `Film date` template and the API stay as they are. The guards catch a change.
- "Today" is `requestDay()`, the UTC day, as in the picks.
- The visual style changes in parallel. The screens here use only the components that exist.

---

## Implementation Units

| Unit | Title | Pull request | Depends on |
|---|---|---|---|
| U1 | Table and windows | 1 | none |
| U2 | Days and channels from two sources | 2 | U1 |
| U3 | Refresh: command, job, setup | 2 | U2 |
| U4 | Lists as a service and two routes | 2 | U1, U3 |
| U5 | Tonight: shelf, marks, strip | 3 | U4 |
| U6 | `/new-releases`, documents, full gate | 3 | U5 |
| U7 | Optional: TMDB marks for a token holder | 4 | U6 and a token |

Every unit ends with one commit, and `bash scripts/gate.sh` prints `PASS`.

### Pull request 1

A schema change is its own first pull request.

### U1. Table and windows

- **Goal:** an empty `new_release` table and the two date windows, with no change for a person.
- **Requirements:** R1 to R4, R20.
- **Dependencies:** none.
- **Files:** this plan as `.docs/plans/2026-12-24-new-releases-plan.md`; `src/db/schema.ts`; `drizzle/0009_*.sql` with its snapshot and journal entry; `src/data/releases/window.ts`; `src/db/__tests__/new-release-migration.test.ts`; `src/data/releases/__tests__/window.test.ts`.
- **Approach:** generate the migration with `npm run db:generate`. The file adds one table and one index and touches nothing else. `window.ts` holds `RECENT_DAYS = 56`, `SOON_DAYS = 90`, `recentWindow(today)` and `soonWindow(today)` as pure functions. They are not in `src/engine/`, so that folder stays unchanged.
- **Patterns to follow:** the comment and shape of `tvSeries` in `src/db/schema.ts`; `src/db/__tests__/fresh-migration.test.ts`; `src/engine/fresh.ts`.
- **Test scenarios:**
  - A database at migration 0008 with fixture films opens: `new_release` exists with 0 rows, and a checksum of `film`, `film_mood` and `film_embedding` is the same before and after.
  - Today 2026-12-24: the "New releases" window is 2026-10-29 to 2026-12-24, and the "soon" window is 2026-12-25 to 2027-03-24.
  - The two windows never overlap and leave no day between them, for each day of a year.
  - A window over a year end and over 29 February has the right number of days.
  - Two rows with the same id: the second insert fails.
- **Verification:** the migration holds only `CREATE TABLE` and `CREATE INDEX`; the quiet gate prints `PASS`.
- **Next unit needs:** the column names above and `window.ts`.

### Pull request 2

Separate because the data and the routes can be live and checked before a screen shows them.
**Waits on:** the merge of pull request 1.

### U2. Days and channels from two sources

- **Goal:** for a given day, the release day, all release statements, the channels with their evidence, and the facts of every candidate film.
- **Requirements:** R1, R2, R4. **Covers** AE1, AE2, AE7.
- **Dependencies:** U1.
- **Files:** `src/data/releases/infobox.ts` (parse the `released`, `gross` and `runtime` fields); `src/data/releases/merge.ts` (days and channels of KTD1); `src/data/wikipedia/client.ts` (read category names, and first sections with ids, revisions and categories); `src/data/wikidata/queries.ts` (films dated in a window; facts with place, channel and rank of each date); tests beside them with synthetic answers.
- **Approach:**
  - The parser reads balanced braces and brackets, not raw `|` signs. It removes comments and references, resolves links, and reads the `Film date` parameters in groups of year, month, day, place, with empty and numbered slots. It skips named parameters such as `df=y` and `ref1=`. It never throws.
  - `Start date` is read apart: its fourth value is an hour, not a place. Plain text is read only as a full English date ("4 December 2026", "December 4, 2026") with a place in brackets after it.
  - A date such as 04/12/2026 and an impossible day are refused. Each form that is not read is counted and logged with the article name. An unknown place is kept as an event. It never becomes "no place", because that would count.
  - A place becomes a country through the runtime's own English region names plus a short alias list (UK, USA, Czech Republic, Turkey). A slot is split at "and", "/", "&" or a comma only when every part is a country. A short list names the platforms (Netflix, Prime Video, Apple TV, Disney+, Hulu, Peacock, Paramount+, HBO Max).
  - The Wikidata place becomes a country by its ISO code; a city or a festival has none. The query returns rank, precision and P437 for each date. Only precision 11 is a day. The existing helper `parseReleaseDates` also accepts months, so this unit does not use it for the release day.
  - The film types are the existing `FILM_CLASSES`. This drops list articles and series from the categories.
  - The test texts are written for the tests with invented titles. No text of an article is copied into the repository.
- **Patterns to follow:** `releasedQuery` with its named subquery, which avoids the server's time limit; `titleResolver` and `getAll` for batches.
- **Test scenarios, days:**
  - `{{Film date|2027|2|12|United Kingdom|2027|2|19|United States}}` gives two days with GB and US.
  - A slot "United Kingdom and United States", and one "United Kingdom/United States", give the day for GB and for US. "New York and Los Angeles" gives an event, not a public release.
  - `{{Film date|df=y|2027|01|22|Poland|ref1=<ref>…</ref>}}` gives one day with PL. A linked festival name with a `|` inside the link stays one place.
  - `{{Film date|2026|4||Festival|2027|1||United States}}` gives no day, because both are exact only to the month.
  - `{{Film date|2027|1|22|Sundance}}` gives no day that counts; `{{Film date|2026|12|25}}` gives one without a country.
  - `{{Start date|2026|12|4|18}}` gives 4 December and no place.
  - "04/12/2026" and `{{Film date|2026|2|30}}` give no day and one logged form each. An unclosed template gives no day and no error.
  - Two templates in one field, and a list around them, give all their days or one logged form. They never give a wrong day.
  - Covers AE1: festival 2 October on Wikidata, Hungary 3 December, United States 4 December in the infobox gives the release day 3 December with HU, and `releases` holds all three with their sources.
  - Covers AE2: dates 1986 and 2026-11 give no candidate.
  - Different days for the United States: the infobox day counts, and both are stored. A deprecated Wikidata day is in neither.
  - A list article in `Category:Upcoming films`: left out by type.
- **Test scenarios, channels:**
  - Covers AE7: a United States day with P437 streaming gives `streaming` only. The country gives no cinema mark.
  - P437 limited release gives `cinema`. The same on a future day gives no mark.
  - `gross = $26 million` gives `cinema`, and none for a film whose first release day is in the future ("Tender Loving Care", 2027-02-12). An empty field, a comment, "TBA" and "$0" give none.
  - A gross and an infobox day at "Netflix" give `cinema` and `streaming`; the Netflix day is not a public release day when an earlier country day exists.
  - A film whose only day is placed at a platform: that day counts, and the channel is `streaming`.
  - A category of a platform's original films and a United States day without a channel: `streaming`, and the film is kept.
  - A country day and nothing else: no channel. A streaming company as the distributor and nothing else: no channel.
- **Verification:** all cases pass without network; the quiet gate prints `PASS`.
- **Next unit needs:** one function that takes the clients and the day and returns the candidates with statements, channels and the counts by source and form.

### U3. Refresh: command, job, setup

- **Goal:** one command or one button fills the table; a failure leaves it as it was.
- **Requirements:** R1 to R5, R12, R19. **Covers** AE4, AE6.
- **Dependencies:** U2.
- **Files:** `src/data/releases/refresh.ts` (guards, write, command); `src/data/wikipedia/views.ts` (a second function that returns the counts by day); `src/server/admin/job-kinds.ts`; `src/data/setup.ts`; `package.json` (`releases:refresh`); `src/data/releases/__tests__/refresh.test.ts`; the job tests in `src/server/admin/__tests__/`.
- **Approach:**
  - The constants `LIST_CAP = 100`, `VIEW_DAYS = 7`, `VIEW_RESERVE_DAYS = 12`, and the guard numbers of "Refresh", each with its reason.
  - The new views function returns one count per day and does not add them. The present `views()` adds the days that are there and caches the sum, so a part of a week would look like a week. `views()` and its cache keys stay as they are for the fresh lane.
  - `refresh.ts` finds the common last day (KTD3) and adds the 7 days.
  - The command mirrors `freshCommand`: with a server on the folder it submits the job `new-releases-refresh`; options `--dir`, `--day` and `--force`; `--report <file>` also writes what V6 needs: every listed id with its day, statements, revisions, channels with evidence, views and views day.
  - The job has `needsModel: false`, `network: true`, `changesCatalog: false`, and the label "Refresh new releases".
- **Patterns to follow:** `src/data/wikidata/fresh.ts` for the command and the summary line; `withFreshCache`; `.docs/solutions/` on bounded live transactions.
- **Test scenarios:**
  - Views: 40% of the films have a count for the last day and 99% for the day before: the week ends on the day before for all films, and `views_through` says so.
  - The common day is 5 days old: the old views stay, the new dates are written, and the day is not marked as finished.
  - A film without any count is stored with null and comes last.
  - A film leaves the first 100 and returns a week later: `first_listed_at` is the first day.
  - A good run does not return a stored film whose window is open: it is hidden, and it returns later with its old `first_listed_at`.
  - Covers AE6: the day moves to the future: `first_listed_at` becomes null and the film is in the new month.
  - A tie of views is broken by the numeric id.
  - Stored 262 and 118. A run finds 0 and 118: it stops, names the window, and changes nothing. A run finds 262 and 40: it also stops.
  - A run finds enough films, but 0 dated by Wikidata: it stops and names the source. The same for the infobox, and for 80% of readable release fields.
  - A request fails in the last step, and a batch answers 200 without 3 of its pages: the table and the step row are the same as before.
  - A second run on the same day, by the command and by the job: 0 requests, 0 changed rows. `--force` makes requests.
  - The job runs on a server without the model, makes no backup, and `catalogVersion` stays the same. No row of `film` or `film_mood` changes.
  - A call of `views()` gives the same requests and the same cache keys as before.
  - Setup without a network ends with exit code 0 and one line about the lists.
- **Verification:** the quiet gate prints `PASS`. V5 is one real run on a scratch copy of a catalogue folder, never the live one. Then V6 on its report file. The commit message has the counts. The pull request has three more numbers from that folder: listed films that are in `film`, of these the ones with both age tags, and the ones that open a full card; for the first 100 and for the first 3.
- **Next unit needs:** the filled scratch folder and its report file.

### U4. Lists as a service and two routes

- **Goal:** both lists over HTTP, safe by age, public and personal.
- **Requirements:** R3 to R8, R10, R18, R20. **Covers** AE3, AE4, AE8.
- **Dependencies:** U1, U3.
- **Files:** `src/server/releases.ts`; `src/server/api.ts` (`handleFresh`, `handleProfileFresh`); `src/app/api/v1/fresh/route.ts`; `src/app/api/v1/profile/fresh/route.ts`; `src/db/load-fixture.ts` and `fixtures/catalog/new-releases.jsonl`; `src/server/__tests__/releases.test.ts`; `src/server/__tests__/api.test.ts`; `src/server/__tests__/birth-year-privacy.test.ts`.
- **Approach:**
  - `releaseList(db, { window, today, rule })` reads the rows of the last good run by date and joins the effective `film` and its effective mood row by id. A film hidden in Admin is left out for everybody.
  - **Age comes first:** before the cap, the order, the counts and the panel. With any suitability rule a row needs a film in the catalogue, `m.family` not null, `m.tag_min_age` not null, and `suitabilitySql`. The two null checks are explicit here, because `suitabilitySql` demands them only for the fresh lane.
  - The public item: `id`, `title`, `releaseDate`, `country`, `releases`, `channels`, `genres`, `runtimeMin`, `articleUrl`, `views7d`, `minAge`, `inCatalogue`, `listedAt`. The answer: `window`, `asOf`, `viewsThrough`, `stale`, `items`. "New releases" is ordered by views, "Coming soon" by date.
  - `minAge` is the higher of the tag age and the rating age. It is null when the film has no age tag, also when a rating exists.
  - Public headers: `cache-control: public, max-age=300` and an `ETag` from the body; a matching `If-None-Match` gets 304. The handler reads and sets no cookie. `audience=family` maps to the With-kids rule and `audience=teen` to the teen rule at 13.
  - The personal route takes `company` with the values of the picks. **When it is absent, the server applies the preset of the profile with `requestCompany`,** as `recommend` does. The answer names the `company` that was used.
  - The personal item adds `film` (the existing `FilmView`, or null) and `onList`. With `order=taste` it adds `why`, `whyTitle` and `reasons` (KTD7), and the answer adds `compared`, the number of films in the taste order.
  - `empty` in the personal answer says why there are no items: `never-filled`, `stale` or `no-match`.
  - A listed film outside the catalogue is checked against never genres by `genre_buckets`; with no genre it stays, for adults only.
  - Fixture rows store a distance in days from the load day, at least 5 days from a window edge, so browser tests do not depend on the date. Their titles are invented or already in the fixture catalogue.
- **Patterns to follow:** `handleHealth` for a route without a session; `recommendForProfile` for the profile, the views and the lines; `filmViews`.
- **Test scenarios:**
  - `window=now` and `window=soon` answer 200 with the fixture rows; a missing or another window answers 400 `invalid_request`; so does `audience=adult`.
  - The public answer has no `set-cookie`, also with a valid cookie in the request; the number of profiles and `last_seen_at` do not change. It has no field with TMDB data.
  - The second request with the `ETag` answers 304 with an empty body.
  - Covers AE3, negative cases for birth years 8, 15 and 17 and for With kids, each absent from `items` and from every count: a film outside the catalogue; a main-lane film without a mood row; a main-lane film and a fresh-lane film with a mood row without tags; a film with `family` but no `tag_min_age`, and the reverse; a tagged film that the rule refuses.
  - Covers AE8: a profile whose answers preset kids, with no `company` in the request, gets the same ids as an adult profile with `company=kids`. With `company=any` it gets the adult list.
  - `window=soon` for a viewer under 18, and with kids by the preset, gives 0 items.
  - 130 rows in the window, the 40 most viewed not allowed for a teen: the teen list is taken from the other 90, not from what is left of the first 100.
  - The default order is by views, also with ratings. `order=taste`: every listed film appears once, and `compared` counts the films that the engine returned.
  - An admin-hidden film is in neither answer.
  - Covers AE4: the clock moves over midnight to the release day of a "soon" film without a refresh: it is in `now` at once and not in `soon`, with `listedAt` on that day. The clock moves 57 days: `now` is empty, `stale` is true, and `asOf` is the old day.
  - An empty table without the step row: `asOf` is null and `empty` is `never-filled`.
  - The birth year is in no address, log row or answer.
- **Verification:** the quiet gate prints `PASS`. V2: guard E on one copy of the frozen catalogue with the empty table, then on the same copy after a refresh filled it; both runs print identical picks. On the scratch folder of U3 the public "now" answer comes in under 200 ms and the personal one under 1,000 ms after the first call.
- **Next unit needs:** the two routes and the fixture rows: at least 6 "New releases", 3 of them with cards, 1 with a passing age tag, 1 of each channel and 1 without a channel, and 25 "Coming soon" films over 3 months.

### Pull request 3

Separate because it is the only part that the parallel visual work touches.
**Waits on:** the merge of pull request 2. It rebases on the redesign branch when that lands first.

### U5. Tonight: shelf, marks, strip

- **Goal:** Tonight shows the new releases, and what is new to the list since the last visit.
- **Requirements:** R4 to R6, R8 to R14. **Covers** AE3, AE5, AE7, AE8.
- **Dependencies:** U4.
- **Files:** `src/components/ReleaseShelf.tsx`; `src/components/ReleaseRow.tsx`; `src/components/ReleaseStrip.tsx`; `src/components/visits.ts`; `src/components/Tonight.tsx`; `src/components/ResetProfile.tsx`; `src/i18n/en.ts`; `src/styles/screens.css`; `src/components/__tests__/visits.test.ts`; `e2e/new-releases.spec.ts`.
- **Approach:**
  - `ReleaseRow` is a `FilmRow`, and every row has `onOpen`. With a card its child is `FilmDetail`, and the action is "Add to list". Without one its child is the fact panel of R11, built only from the item. No `FilmView` is made up for it.
  - The facts line reads "Released 4 December 2026 · Cinema release · Comedy". The mark "New" is the `end`. "Channel not stated" stands only in the panel, so a row stays short.
  - The shelf is a section after `div.ask`: the heading "New releases", the line of R9, three rows, then two `LinkRow`s: "All 100 new releases" and "Coming soon". It loads after the first paint and does not delay the picks.
  - **Company:** the shelf sends `company` only when the person chose a chip (`companyField`). Before the profile has loaded it sends nothing, and the server applies the preset. A change of the chip clears the rows, the strip and the "Coming soon" link at once, then asks again. Each request has a number, and an answer that is not the last one is dropped.
  - "No match" reads "No new release fits your profile now." and keeps the links that R8 allows. Old data has the text of R5.
  - The strip stands above the title, at most two lines. It appears only before the first tap, so nothing moves under a finger. "Show them" moves the focus to the shelf heading. It counts only films that this profile sees.
  - `visits.ts` holds KTD8 and the last closed `listedAt`. Its clock is an argument. When storage is blocked there are no marks and no strip.
- **For a later restyle:** the existing classes are `film-row`, `film-row-title`, `film-row-meta`, `film-row-line`, `film-row-end`, `film-row-panel`, `link-rows`, `link-row`, `section-title`, `state`, `view-switch` and `lists-month`. The only new ones are `release-shelf`, `release-strip` and `release-facts`; they set spacing and use existing tokens for everything else.
- **Patterns to follow:** `ProfileLists.tsx` for loading, rows and adding to a list; `LoadState.tsx`; `visitor.ts` for the keys.
- **Test scenarios:**
  - No stored visit: no strip and no marks. The next visit has the first one as "before".
  - Use at minute 0, 29 and 58 is one visit; a gap of 31 minutes starts a new one.
  - Covers AE5: the visit before was on 14 December and three films joined later: the strip gives 3 and that date. After a reload the marks and the strip are there; after Close the strip is gone and the marks stay. One more film later: the strip returns with 1, in the singular.
  - A tap opens a row with a card and a row without one; a second tap closes it. The panel of a film without genre and runtime has neither label, and has no rating, reaction or "Add to list".
  - Covers AE7: a streaming film has no "Cinema release" on the row or in the panel.
  - "Add to list" puts the film on My list and the button shows the saved state.
  - Covers AE3 in the browser: a 15-year-old's shelf shows only the film with the passing tag and no "Coming soon" link.
  - Covers AE8: the profile answer is held back by 3 seconds, and the preset is kids: no film outside the With-kids rule is on the page at any moment.
  - The chip goes to With kids while an adult request is still open: the adult answer comes last and is not shown.
  - Back from another screen: the chosen company is kept, and the shelf matches it.
  - The route answers 500: the shelf shows the error with "Try again", the mood picks still work, and no request goes to the public route.
  - `asOf` is null: no shelf and no strip. Data 3 days old: the text of R5.
  - "Reset profile" removes the visit keys. The layout shift on Tonight with a strip is at most 0.1.
- **Verification:** the quiet gate prints `PASS`; `e2e/new-releases.spec.ts` passes alone, once.
- **Next unit needs:** `ReleaseRow` and the texts.

### U6. `/new-releases`, documents, full gate

- **Goal:** the two full lists, the public documents, and the proof for the whole plan.
- **Requirements:** R5, R8, R10, R15 to R17, R20, R21.
- **Dependencies:** U5.
- **Files:** `src/app/(pages)/new-releases/page.tsx`; `src/components/ReleaseList.tsx`; `src/components/tabs.ts`; `src/i18n/en.ts`; `e2e/consumer-routes.ts`; `e2e/new-releases.spec.ts`; `src/components/__tests__/tabs.test.ts`; `README.md`; `NOTICE`; `src/components/AboutContent.tsx`; `CHANGELOG.md` (under the present undated section).
- **Approach:**
  - One page with `view-switch`, as `src/app/(pages)/list/page.tsx`: `/new-releases` and `/new-releases?view=soon`. `?channel=cinema` sets the filter of R17. The path belongs to the Tonight tab.
  - A company chosen on Tonight goes with the links as `?company=`. Without it the server applies the preset, also for an address that is opened directly.
  - "New releases" shows all rows by views, with "For your taste" when the profile has a taste, and the line "30 of 100 films compared with your taste". "Coming soon" has month headings, 20 rows and "Show 20 more"; the focus goes to the first new row.
  - R8 text: "Films that are not out yet have no age rating, so this list is not shown for viewers under 18 or with kids."
  - README: a line on what the lists are and are not, the command with an example line for a daily schedule, the sources, the cap, and the limits of KTD1. The admin table names the new job. NOTICE and About name the release days, gross facts and article links from Wikipedia and Wikidata.
- **Patterns to follow:** `HiddenFilms.tsx`, `BackLink.tsx`, `byMonth` in `list-view.ts`.
- **Test scenarios:**
  - `/new-releases` shows the same ids in the same order as the personal route, and "As of" with a full date.
  - The filter "Cinema releases" shows only films with that mark. A film with both channels stays; one without a channel goes.
  - `/new-releases?view=soon` shows 20 of the 25 fixture films under month headings; "Show 20 more" shows the rest and the button goes.
  - A "soon" row has no rating control, no reason and no "Add to list".
  - A 15-year-old, and a profile with the kids preset, open `/new-releases?view=soon` by address and see the R8 text and no title. A reload gives the same.
  - A choice of "Any" on a kids-preset profile stays through "All 100 new releases", a reload and Back.
  - Failed, old, never filled and no match show four different texts.
  - No text of the two screens and the shelf has the words "in cinemas now", "showing" or "playing", apart from the lead of R17.
  - The design, tap-target and narrow-screen specs pass on both addresses at 320 px. The tab of `/new-releases` is Tonight.
- **Verification:** see "Verification Contract".
- **Next unit needs:** none; the rollout below.

### Pull request 4, optional

Starts only when the owner has a TMDB token and asks for it. Nothing above waits for it.

### U7. Optional: TMDB marks for a token holder

- **Goal:** more films show a confirmed cinema release, on the token holder's own screens.
- **Requirements:** R4 and KTD9.
- **Dependencies:** U6, a token.
- **Files:** `src/db/schema.ts` and one migration (`tmdb_release`: `id`, `tmdb_id`, `days` jsonb, `fetched_at`); `src/data/tmdb/client.ts`; `src/data/tmdb/releases.ts`; `src/data/tmdb/purge.ts`; `src/server/releases.ts`; `src/components/ReleaseRow.tsx`; `README.md`; tests beside them.
- **Approach:**
  - After a refresh and only with a token: one request to `/movie/{id}/release_dates` for each listed film with a `tmdb_id`, at the existing request rate. Types 2 (limited) and 3 (theatrical) on a day that has passed give "Cinema release · TMDB" and the days by country in the panel.
  - Rows older than the existing age limit are fetched again or not shown. `tmdb:purge` deletes them. The present TMDB notice stands on each screen that shows a mark.
  - Only the personal route returns the mark, in its own field `tmdb`. `channels`, the filter, the order and the public answer do not change.
- **Test scenarios:** type 3 yesterday gives the mark, and type 3 tomorrow or type 4 gives none; no token gives no request and no change; the public answer is the same byte for byte with and without rows; the filter gives the same ids; purge empties the table; the engine input has no TMDB field.
- **Verification:** the quiet gate prints `PASS`; V2 again; the pull request says how many of the first 100 films gained a mark.
- **Next unit needs:** none.

---

## Verification Contract

| # | Check | When | Passes when |
|---|---|---|---|
| V1 | `bash scripts/gate.sh` | each unit | prints `PASS` |
| V2 | `npx tsx src/eval/arms.ts --guard E --dir <copy of the frozen catalogue> --checksum-apart`, with the empty table and after a refresh filled it | U4 and U6 | picks and top 20 identical both times |
| V3 | changed files under `src/engine/` and `eval/` against the merge base | U6 | none |
| V4 | age tests of U4 and U5 | U4 to U6 | no film without both tags under 18 or with kids |
| V5 | the real refresh on a scratch folder | U3 | at least 100 "New releases" and 60 "Coming soon" candidates; every guard passes; at most 180 requests with retries; at most 15 minutes |
| V6 | the outside check below | U3 | all four parts pass |
| V7 | `DATABASE_URL=pglite:<copy of the frozen catalogue> PW_PORT=4317 bash scripts/gate.sh --full` | once, at the end of U6 | prints `PASS` |

**V6, the outside check.** It can fail, and a failure stops the plan.

1. **Freeze.** The report file of V5 is fixed before any check. Its SHA-256 is in the pull request.
2. **Draw.** Films are sorted by the SHA-256 of `new-releases:<asOf>:<id>`. The first 20 of the 100 listed films are the sample. To them come the next 10 films with the cinema mark, and every film with only a streaming, television or video mark.
3. **Outside sources only:** a distributor, a cinema chain or listing, a box-office chart, a platform's own page, or a press report. Wikipedia, Wikidata, TMDB and pages that copy them do not count. Each verdict has its address. The check is independent of the work on U2 and U3.

| Part | Question | Passes when |
|---|---|---|
| a. Days, 20 films | Is an earlier public release found anywhere? | at most 2 of 20 are off by more than 7 days. The number of films off by 1 to 7 days is reported, and R17 already says "first reported" |
| b. Marks, all drawn films | Does an outside source contradict the mark, or does none support it? | 0 contradicted marks, and at most 2 cinema marks without support |
| c. Unknown | For how many of the 20 is there no outside source? | at most 5. With more, V6 is not passed, because it measured too little |
| d. Omissions | Take the first 10 films of the latest weekend chart of the United States and of one other country, and keep those that first opened in the last 56 days. Are they in the list? | at most 1 is missing, and its cause is named |

On a failure: stop, report the films, and change the rule of KTD1, not the limits here. A failure of b removes the evidence type that caused it. After a change, a new run gets a new draw; the old sample is not used again.

**Results of V6.** Both draws are for the lists of 2026-12-24, with the same limits.

| | First draw | Second draw, after the change of the rule |
|---|---|---|
| Seed | `2026-12-24` | `2026-12-24-b` |
| Report, SHA-256 | `5ad2998b2343c54ea18013c5143c02c817bed7a6fa4767360c2f500f3b41e8e3` | `d116d0cb51ae1a30059d827f4978a5fb4138eedcc1f5287bb541967618b808a7` |
| a. Days, 20 films | 17 same, 3 off by 1 to 7 days, 0 over 7: passes | 18 same, 2 off by 1 to 7 days, 0 over 7: passes |
| b. Marks | 37 marks: 36 supported, **1 contradicted** ("Ink"), 0 cinema marks without support: **fails** | 33 marks (19 cinema, 14 streaming) on 39 films: all supported: passes |
| c. Unknown | 0: passes | 0: passes |
| d. Omissions | 0 missing (United States, United Kingdom): passes | 1 missing, "The Fox" (United States, Australia): passes at the limit |
| Verdicts from a search result alone | not counted here | 1, the day of "Guarding Stars" |
| **V6** | **failed** | **passed** |

- Off in the second draw: "Club Kid" (listed 6 November, France 4 November) and "I Play Rocky" (listed 5 November for Germany; the first day found is 6 November, and Germany opened on 26 November).
- Sources disagree on "The Angry Birds Movie 3": one gives Poland 22 December, a day before the listed day. It counts as "same"; as "off by 1 day" the result is no different.
- Some supported days and marks rest on an announcement of a day that has passed.
- Cause of "The Fox": its article is only in the category of 2025 films, because a festival showed it in October 2025, and Wikidata has only the festival day. So no query finds the article. Its infobox has the Australian day, 26 November 2026, and its 9,119 views would put it in the first 100. Any film with a festival year before its release year can be lost in this way.
- Seen beside the two charts: "Everest: The Other Side" (United States, 30 October) is not stored. Wikidata places its festival day of 3 September in the country Italy, so that day counts as the release. Its 3,747 views are below the last of the 100 (5,651), so it would not be listed in any case.
- Neither cause was corrected: a new rule would need a new draw.

Opening a folder applies the new migration, so V2 and V7 run on a copy of the frozen catalogue.
If V5 gives too few films, stop and report the counts; do not lower a guard to reach a number.

## Definition of Done

- R1 to R21 hold, with AE1 to AE8 covered by tests.
- V1 to V7 passed, and their outputs are in the pull requests.
- No key, account or model is needed for any part.
- Tracked files hold no absolute path, personal name, address or secret.
- Code of abandoned attempts, scratch folders and test texts that no test reads are removed.
- Each pull request had its review. No unit merged anything.

---

## Rollout and Rollback

LIVE is the checkout that serves port 4310. Start only on an explicit instruction, after the three merges.

1. Note `GET /api/v1/health`: the film count, the series count and the catalogue version.
2. Stop the server with its own stop action. Copy its data folder while it is stopped.
3. Update LIVE to `main`, run `npm ci` and `npm run build`, and start it. The start applies migration 0009.
4. Check that health gives the three values of step 1.
5. Run `npm run releases:refresh`. It submits the job to the server.
6. Check `GET /api/v1/fresh?window=now`: 100 items, `stale` false and today as `asOf`. Open Tonight once.
7. Add the daily run of step 5 to the scheduler of the machine, after 06:00 UTC. On the next day, check that `asOf` has moved.

**Rollback:** stop the server, return LIVE to the earlier commit, build and start. The earlier code never reads the extra table, so the data folder can stay. If the start fails, put the copy of step 2 back; only reactions made after step 2 are lost.
**Stop without a rollback:** remove the daily run. The lists empty themselves by date within 90 days.

---

## Risks and Open Questions

| Risk or question | Decision |
|---|---|
| The owner asked "what is showing now", and the list says "New releases" | the nearest true statement. The filter "Cinema releases" gives the films with a confirmed cinema run in the last 8 weeks. A real "now" needs a licensed listing for one market |
| The first reported day is some days late (4 films seen, 1 to 7 days) | accepted; the label says "First reported release"; V6 part a sets the limit |
| 33 of the first 100 films have no stated channel | accepted; the panel says so. U7 can close a part of the gap for a token holder |
| A gross is entered for a film that never ran in cinemas | a gross before the first release day is ignored; for the rest V6 part b: one false mark removes this evidence |
| A new cinema film has no gross in its first days | it has no mark until the article gets one; the next refresh reads it |
| A late opening in one country, a return to cinemas, or an opening in two cities is missing or has a later day | accepted; R17 names it |
| The list is worldwide; the person sees films that do not run near them | accepted; the countries are stored and a setting is a later step |
| About 70 of 100 films may have no card | accepted; each row opens its facts. They enter the catalogue by the existing refresh when they qualify |
| No daily run is set up | the lists shrink by date and say that they are old (R5) |
| Wikipedia limits the requests (seen: 429 with a wait of 8 s) | the existing client waits as told and sends one request at a time |
| The template or a category changes | the guards keep the old lists and the job shows the error |
| An article is wrong or vandalised | the next refresh corrects it; an admin can hide a film that is in the catalogue |
| A film outside the catalogue cannot be hidden in Admin | accepted for now; its row leaves by date |
| A never genre is unknown for a film without a genre | the film stays visible, for adults only |
| The restyle lands first | U5 rebases; it adds three classes and no colour |
| The route keeps the name `fresh` and the value `now` | the tool is called `fresh_films` and the origin uses it; R18 fixes the meaning in the documents |
| The later public API could name `cinemaList` and a field `inCinemas` | the names are `releaseList` in `src/server/releases.ts` and `cinemaRelease`, which reads `channels` |
| The copy of the frozen catalogue for guard E | a local folder that git ignores; U4 and U6 need it, and it is not part of the repository |

**Owner steps:** none are needed. Optional: step 7 of the rollout; without it the lists change only after "Refresh new releases" in Admin. Optional: a free TMDB token for non-commercial use, which starts U7.

---

## Deviations from the plan

| Unit | The plan said | What was built, and why |
|---|---|---|
| U2 | `FILM_CLASSES` tells what is a film | `RELEASE_CLASSES` adds the class "film project" for these lists only: most planned films have that class, and "Coming soon" had 85 films without it. `FILM_CLASSES` did not change |
| U2 | a gross in the infobox is evidence of a cinema run | not for a film whose first release day is in the future. Such a film gets the mark only from a stated theatrical or limited release that has begun. Recorded case: "Tender Loving Care", 2027-02-12 |
| U2 | the first reported day | four films opened 1 to 7 days before the first day in either source. They are recorded test cases, and the list gives the reported day |
| U3 | the job caches through `withFreshCache`, a folder per job | one folder `new-releases` for the job, the command and the setup, removed by a good run. After a failure the next run takes the answers it has, also when it is another job |
| U3 | a run that keeps the earlier views does not mark the day as finished | its `setup_step` row has the status `pending` and the day of the lists; `done` closes the day. "As of" reads the day with either status |
| U3 | a streaming statement or a platform day gives its mark, whatever its date | it gives no mark before its own day. The first draw of V6 failed on part b, with 1 contradicted mark: "Ink" had `streaming` from a statement dated 2027-01-08, while it ran in cinemas. A channel statement says nothing about the present before its own date, as a gross says nothing before the release. The limits of V6 did not change. 1 of 382 films lost a mark; no other film changed its marks |
| U3 | V6 draws by `new-releases:<asOf>:<id>` | the second draw uses `new-releases:2026-12-24-b:<id>`, because the day is the same and would draw the same films. The seed was fixed before the rule change |
| U3 | at most 120 requests | at most 180. The first figure came from one run in which the server had most views stored. The measurement is under "Refresh" |
| U3 | after a failure the next run takes the answers it has | not after a refusal by the guards: a source answered in part, so its answers are removed and the next run asks again. A failed request still keeps them |
| U3 | a run with views writes them for each film | a film without a count in this run keeps its earlier views and their day. "As of" of the views also stays when a run has no complete week |
| U2 | a place that is no country and no platform is an event | a country with the kind of release ("United States (limited)") is the country. Words for a public release without a country ("Theatres", "Worldwide", "International", "Limited") are a public day without a country. Festivals, cities and venues stay events. On the recorded answers 5 films were added, 382 stayed with the same day, country and marks, so no film of V6 changed |
| U4 | `company` takes the values of the picks | it also takes `any`, which AE8 and U6 use: no With-kids rule, whatever the preset. The age rule of the profile stays. The picks do not take `any` |
| U4 | the item has the fields `id` to `listedAt` | it also has `cinemaRelease`, true when `channels` holds `cinema`, so a later public API needs no other name. False means "not stated", never "not in cinemas" |
| U4 | `soon` has no taste order | `window=soon&order=taste` is a 400, not an order that is ignored |
| U4 | the fixture loader fills the lists | the two fixture commands fill them, as of the day they run. `loadFixtureCatalog()` does not, so other tests keep an empty table; a test calls `loadFixtureReleases(db, day)` |
| U4 | no README change in this unit | two rows in the route table, with the meaning of `now` (R18) |
| U5 | the shelf loads after the first paint | after the first answer (or failure) of the profile request. A request without a device cookie starts a profile, so two at once on a first visit would start two |
| U5 | the way to the shelf is the page itself | a button "New releases / Worldwide · Last 8 weeks" (class `release-entry`) stands under the row of five picks, in the first phone screen of an answer; at 1000 px and wider under the actions. It moves the focus to the shelf and says nothing of the mood. It has the ground colours of three pictures and no picture, because an answer decodes at most six |
| U5 | "Add to list" is the action of a row with a card | the button stands in the open panel. On a narrow phone it leaves no room for the title and the facts |
| U5 | no "Coming soon" link under 18 or With kids | also none until the profile has answered. The profile call gives Tonight only whether an age rule applies, never the year. These viewers read "Only films with a suitable age rating appear for this profile." |
| U5 | the strip stands above the title | it lies on the picture between the header and the title, so nothing moves when it comes or goes |
| U5 | marks compare with the visit before | the date in the strip stays the visit before also after Close; only the count starts from the last closed film |
| U5 | the files of the unit | also `FilmCard`, `PickList` (the place of the button), `FilmArt`, `FilmRow` (the shelf loads a picture only on the screen), `tonight-request.ts` and `cards.css` |
| U5 | the way to the shelf only in the open pick | a line over the moods leads there before a request. On a phone under 801 px high, and for a typed request or a film, the way in the open pick is one line on its picture, so the dock never covers it. Under the open chooser the pick has no way of its own: the line is there |
| U6 | the R8 text names viewers under 18 | "This profile needs an age rating for each film. Upcoming films don't have one yet." with a button to the recent releases: the reason without an age |
| U6 | a row opens in place | on a phone, and several may be open, so nothing jumps under the tap. At 1000 px and wider the film stands beside the list, and Escape goes back to its row |
| U6 | "As of 24 December 2026" | "As of 24 December 2026 (UTC)", because the day of the data is a UTC day |
| U6 | an old list says so | the text and the reason of a short list stand under the filter and the order, and the lines above keep their height, so nothing moves when the answer comes |
| U6 | two orders | a profile without a taste reads the order as text and gets no control with one choice |
| U6 | sizes come from the type scale | two sizes more in `tokens.css`, `--text-pane` and `--text-pane-long`: the title of the film beside the list, and a long title or the text of an empty list. The list of sizes in `tokens.test.ts` has them |
| U6 | nothing in Tonight changes | picks that load are at least as high as the screen: the shelf under them was seen to move when a late answer arrived |
| U6 | the files of the unit | also a picture for the head of the page, drawn by `scripts/scenes.ts`, `useReleases.ts` (shared with the shelf), `FilmRow` and `ReleaseRow` (the wide view) |

---

## Independent recheck

Each finding was compared with its source: the page, the Wikidata statement, the article text, or the code line. "Local" means the data of the reading of that day.

### Confirmed

| # | Finding | Evidence | Change |
|---|---|---|---|
| 1 | A release day is not a run, so "in cinemas now" is not proved | no source in "Sources" holds showtimes | KTD1, title, R1, R4, R9, R15 to R17, AE2, route texts |
| 2 | Four release days are wrong | outside pages: [Violent Night 2](https://www.abusdecine.com/critique/violent-night-2/) and [Behemoth!](https://www.offi.fr/cinema/evenement/behemoth-108661.html) France 2 December, not 3; [The Debut](https://www.cineart.nl/films/the-debut) Netherlands 10 December, not 11; [Madden](https://www.thewrap.com/creative-content/movies/nicolas-cage-john-madden-movie-prime-video-release-date/) cinemas 11 November, not 18. The sample was chosen to be hard, so this is a failure and not a rate | "First reported release"; V6 part a |
| 3 | Four streaming releases pass because a date has a country | Steps and Clashing Through the Snow: P437 is streaming on their dates. Guarding Stars and The Man with the Bag: a streaming category and a United States date on Wikidata. The measuring script read countries only from the infobox and dropped three of the four; the written rule kept them | channel from evidence, no exclusion; AE7 |
| 4 | 40 + 33 is not 71 | the two lost films are Minotaur (`Q137612975`; infobox: France 14 October) and The Only Living Pickpocket in New York (`Q134114136`; Wikidata: Hungary 22 October). For each, the other source moves the day before the window | the measurements are replaced |
| 5 | "About 4 of 64" streaming films was not measured | true; it was an estimate from categories | measured: 56 cinema, 11 other channel only, 33 not stated |
| 6 | "Showing now" needs a licensed listing; no evidence means unknown | follows from 1 | Scope Boundaries |
| 7 | V6 was read against the articles and could not see their errors | the first form said "against their articles" | V6 is new: freeze, seeded draw, outside sources, unknowns, omissions |
| 8 | Late openings, returns and city openings are missed | All of a Sudden: the infobox has Japan and France, no United States day. Only Living Pickpocket: 23 October is placed at two cities | named in R17 and Risks |
| 9 | The infobox holds the earliest event, the producing countries and platform days; it is no country calendar | the documentation of the template says so | KTD1, Sources |
| 10 | Two countries in one slot are lost | Wild Horse Nine: "United Kingdom and United States". Ebenezer: "United Kingdom/United States". Local: 28 of 2,326 fields | U2 parser and tests |
| 11 | Other date forms need their own rules | local: 15 `Start date`, 6 plain, 2 other of 2,326 | U2 parser, log, guard of 90% |
| 12 | Keep country, channel and source for each statement; refuse deprecated dates and months; read P437 | 2 of 499 statements are deprecated; `parseReleaseDates` in `src/data/wikidata/queries.ts` accepts precision 10. P437 is stated for only 8 of 262 films, so the gross is added as evidence | `releases`, `channel_evidence`, U2 |
| 13 | Do not copy article text into the test files | the first form of U2 used recorded answers | synthetic texts |
| 14 | 12,600 in 7 days is not the 30-day floor | local: 76 and 80 films pass, 16 differ. Mouse and Killing Castro pass only the week, Heartland only the month | KTD3: no floor |
| 15 | 23 December was not a complete day, and `mapViews` adds the days that are there | a count for 108 of 262 films on that day, 260 on the day before. Way of the Warrior Kid: 11,487 with it, 13,549 for the complete week | common last day, reserve days, a function by day |
| 16 | A pass that is kept fills the cap with old winners | Give Me Some Sugah went from 11,141 to 216,680 views in one week, so a week can change the order fully | KTD3: the cap at read time |
| 17 | Keep the table apart, and run guard E also with a filled table | README: 86 of 92 golden queries kept their picks after 56 added films | KTD2, V2 |
| 18 | 25 tagged films are not 25 cards | `filmViews` in `src/server/films.ts` joins mood and text as optional, and the tag file does not say what a local catalogue holds | the claim is gone; U3 counts joins, tags and cards |
| 19 | Taste first buries films outside the catalogue | 70 of 100 have no tags to compare | KTD7: views first, taste on request |
| 20 | Rows without a card need their own detail | `FilmRow` already shows children | R11, U5 |
| 21 | Do not tag on entry | the local tagger writes `familyOk`, not `family` and `tag_min_age` | KTD2, Scope Boundaries |
| 22 | The age check needs a catalogue film and both tags, in both lanes, before every count | `suitabilitySql` demands tags only for the fresh lane | U4: rule before the cap, negative tests |
| 23 | The kids preset did not reach the shelf | `Tonight.tsx` starts with no company, and `companyField` then sends nothing. The first form of the route knew only `company=kids` | R6, AE8, U4 preset on the server, U5 late answers |
| 24 | The public route must not stand in for the personal one | it knows no profile | KTD6, U5 test |
| 25 | 64 + 100 films can become 0 + 100 and pass the half rule | 100 is more than half of 164 | guards for each window and source |
| 26 | "New" could repeat after a film leaves and returns | the first form of the write deleted films that were not listed | history kept, R12, U3 tests |
| 27 | The second run of a day has no cache in the Admin job | `withFreshCache` in `src/server/admin/job-kinds.ts` deletes it on success | marker of the finished day |
| 28 | Without a daily run no film enters, and nothing said so | KTD5 has no timer by choice | R5 text, `stale`, rollout step 7 |
| 29 | A film is in no list between midnight and the refresh | "soon" ended by date, and "now" needed the refresh | R3, KTD3, AE4 |

### Confirmed in part

| # | Finding | Evidence | Change |
|---|---|---|---|
| 30 | API manners: agent name, lag limit, `Retry-After`, all continuations, retries in the budget | the first three are already in `src/data/wikipedia/client.ts`. The continuation of categories and the count of retries were not in the plan | "Refresh", V5 |

### Rejected

| # | Finding | Evidence |
|---|---|---|
| 31 | Release order as the default | local, 24 December: the first three rows would have 305,074, 17,371 and 11,310 weekly views, and the three most viewed releases of the list (7,999,786, 1,869,363 and 549,745) would not be on Tonight. Order by views solves the buried films too (KTD7) |

Not checked, because no decision depends on them: the earlier listings of Wild Horse Nine in South Africa and of The Hunger Games: Sunrise on the Reaping in Belgium.
