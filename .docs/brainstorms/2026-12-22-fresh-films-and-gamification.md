---
title: Fresh Films, Alerts, Game Mechanics and Developer Surface - Plan
type: feat
date: 2026-12-22
topic: fresh-films-and-gamification
execution: code
---

# Fresh Films, Alerts, Game Mechanics and Developer Surface - Plan

## Goal Capsule

- **Objective:** A person who asks for a mood sees a film from the last two years among the first cards, has honest reasons to come back, and can ask to hear when a film that suits them is out. A developer can call the same recommendation engine from their own app.
- **Product authority:** This file. It covers current films in the picks, game mechanics, opt-in emails, Follow with release alerts, a public API and an MCP server. The recommendation algorithm is the product. Each product choice below carries its reason.
- **Standing constraints:** no account, no request-time language model, no paid service, no secret needed for a local run. The With-kids rules do not change. The evaluation of PR #36 stays valid and arm D stays frozen.
- **Changed on 2026-12-22:** the earlier rules "no notifications" and "no server-side personal data" no longer hold. Opt-in email is now in scope. The email address is the only new personal datum.
- **Open blockers:** none for planning. The items in "Operator steps" block only real sending and public hosting, not the code.

---

## Product Contract

### Summary

CineMatch adds a fresh lane to the catalogue, keeps one place for a fresh film in mood picks, and shows a shelf of new films ordered by taste. Three game mechanics, a Coming soon list with Follow, and two opt-in emails give reasons to return. The HTTP API becomes a documented product with stateless calls, and a local MCP server exposes the same engine as tools.

### Problem Frame

"Make me laugh" returns a film from 2005 as its first pick. The measurement below shows this is the normal case. No first pick of any of the 12 moods is newer than 2016, and no pick at all is from 2025 or 2026.

The catalogue is not the main cause. It holds 229 films from 2025 and 2026, and 37 of them fit "funny". The ranking has no term for recency. A century of films competes on equal terms, so a film from the last two years is 1.8% of the catalogue and appears at that rate.

The catalogue has a second, smaller gap. Films enter by sitelinks, the count of wiki pages linked to the film's Wikidata item. A new film needs months to pass the floor of 17, and Wikidata has no runtime for half of the films released since September. Films that people read about now can be absent.

The app gives no reason to return. Theme badges exist, but nothing changes between two visits, and nothing tells a person that a film for them is out.

The engine has two clients today, the screens and a command-line tool. A third party cannot use it. Every call needs a cookie profile, and no description of the API exists for machines.

### Measured facts

Measured on 2026-12-22 against a local server (catalogue `wd-2026-12-04`, 12,528 films), the committed tag file, Wikidata and the Wikimedia pageviews API.

**Catalogue by release year**

| Year | 2018 | 2019 | 2020 | 2021 | 2022 | 2023 | 2024 | 2025 | 2026 |
|---|---|---|---|---|---|---|---|---|---|
| Films | 267 | 237 | 172 | 179 | 178 | 169 | 144 | 139 | 90 |

- The years 2010 to 2018 hold 260 to 289 films each. The count falls to about half by 2024.
- Shares by release band: to 1969 18.8%, 1970-89 16.1%, 1990-2009 34.9%, 2010 on 30.1%. Films from 2020 on are 8.5% (1,071). Films from 2025 and 2026 are 1.8% (229).
- Median sitelinks are 25 for the 2020s and 22 to 26 for every other decade. The lowest value in the catalogue is 16.

**How the catalogue is selected** (`src/data/wikidata/ingest.ts`, `src/data/wikidata/queries.ts`, `src/data/setup.ts`)

- The pool is every Wikidata film with a publication date from 1920 to the end of the current year, an English Wikipedia article and a runtime of 60 to 300 minutes.
- The pool is sorted by sitelinks and the top 12,000 are kept. 528 animated films came later from an id list with a floor of 20 sitelinks.
- The release date is the earliest publication date on Wikidata, so a festival premiere counts as the release.
- Check against Wikidata today: 1,300 films with an English article have a first date in 2026. 701 have a runtime. 129 pass the floor of 17 sitelinks with a runtime. 263 more have a runtime and 5 to 16 sitelinks.
- Of 314 films released from 2026-09-01 to 2026-12-22, 154 have a runtime, 34 pass today's rule and 25 are in the catalogue.
- English Wikipedia top 1,000 articles of November 2026: 44 are film articles. 28 match a catalogue title and 16 do not (matched by title, so approximate).

**Picks today** (empty profile, solo, first five of each of the 12 moods, 60 picks; the table shows five of the 12 lists)

| Mood | Five picks (year) |
|---|---|
| funny | Wallace & Gromit: The Curse of the Were-Rabbit (2005), The Naked Gun (1988), Home Alone (1990), Big (1988), Rio (2011) |
| cozy | Winnie the Pooh (2011), The Philadelphia Story (1940), Gigi (1958), Notting Hill (1999), My Neighbor Totoro (1988) |
| adrenaline | Mad Max: Fury Road (2015), Speed (1994), John Wick: Chapter 4 (2023), X2 (2003), Enter the Dragon (1973) |
| tense | The French Connection (1971), Nightcrawler (2014), The Silence of the Lambs (1991), In the Name of the Father (1993), The Invisible Man (2020) |
| mind_bending | Arrival (2016), Eternal Sunshine of the Spotless Mind (2004), Donnie Darko (2001), Everything Everywhere All at Once (2022), Nausicaa of the Valley of the Wind (1984) |

- Median year of the 60 picks: 1993.5. By band: to 1969 8, 1970-89 16, 1990-2009 20, 2010 on 16.
- From 2020 on: 4 of 60. From 2023 on: 1 of 60. From 2025 or 2026: 0 of 60.
- First pick from 2010 on: 2 of 12 moods (2015 and 2016). First pick from 2020 on: 0 of 12.
- Well-fitting fresh films exist. Tag fit of 0.7 or more among 2025-26 films: tense 99, moving 75, adrenaline 61, scary 46, dark_gritty 44, feel_good 38, funny 37, romantic 24, epic 22, mind_bending 16, calm_beautiful 4, cozy 3.

**How the ranking treats the release year today** (`src/engine/weights.ts`, `src/engine/mmr.ts`, `src/engine/age.ts`, `src/data/derive.ts`)

- No recency term exists. The score is taste, mood, quality, popularity and novelty.
- The era cap allows 2 films per release band in every 5 picks. The four bands are to 1969, 1970-89, 1990-2009 and 2010 on. So at most 2 of 5 picks are from 2010 or later, and the newest band is 17 years wide.
- The age prior (weight 0.1) applies only with a year of birth. Stated eras from About you add 0.1 and aim for 3 of 5 picks.
- Quality is a percentile inside the release band. Popularity is the percentile of sitelinks over the whole catalogue.
- Typed words for recency are not read. "new comedy" returns Funny People (2009) first, "a comedy from 2025" is not read as a year, and "what is in cinemas now" returns Modern Times (1936) first. A decade ("of the 2020s") is read.

**Game mechanics today** (`src/server/themes.ts`, `src/components/Badges.tsx`, `src/server/stats.ts`)

- 40 badges: "rated 10" and "loved 10" for each of 20 themes. They are counted from ratings at read time; nothing is stored.
- A person sees them on Stats (earned count, six badges with a "7/10" meter, Show all) and on Taste, with a short celebration when one is earned.
- Stats also shows counts, time watched, the rating split, favourites, decades and a 12-month timeline.
- Nothing changes between two visits without the person's own ratings. Tonight shows no game element. No streak, level, challenge or message exists.

**Unreleased films today**

- The catalogue holds none that could be found. The selection needs a runtime and the sitelink floor, and its year bound ends on 31 December of the current year. Of 13 films with a first date after the catalogue build, 0 are in the catalogue.
- Wikidata lists 35 films with an English article and a future publication date: 4 for the rest of December, 24 for 2027 and 7 for 2028. 3 of them have a runtime.
- English Wikipedia lists far more: `Category:Upcoming films` has 512 pages and `Category:2027 films` has 229.

**HTTP API today** (`src/server/api.ts`, `src/server/session.ts`, README "HTTP API")

- 11 paths under `/api/v1`: recommend, search, films/search, onboarding, badges, reactions, series/watch, profile, profile/lists, stats and health.
- A call without the signed device cookie creates a profile row and sets the cookie. No recommendation call works without that state.
- Errors share one envelope with 9 codes. Recommend responses carry `engineVersion` and `catalogVersion`.
- Missing: a machine-readable description, a film-facts call by id, rate limits, cross-origin headers, and any call that stores nothing. No MCP server and no email code exist.

**Free sources for "current now"**

| Source | What it says | Licence and duties | Verdict |
|---|---|---|---|
| Wikidata publication date (P577) | when a film was or will be released | CC0 1.0; no attribution duty; a User-Agent on requests | used: fresh window, release alerts |
| Wikimedia pageviews API (English Wikipedia) | how many people read a film's article per day | data CC0 1.0; a User-Agent with contact details; one request at a time | used: trend signal |
| English Wikipedia categories (`Upcoming films`, `<year> films`) | which films are announced | text CC BY-SA 4.0; a membership list is a fact; link to the article | used: Coming soon candidates |
| Wikidata awards and box office | acclaim and takings | CC0 1.0 | not used: sparse and late for new films |
| TMDB trending and now playing | what is in cinemas | API key and TMDB terms, non-commercial | not available: the key is an operator step not done |
| IMDb datasets | ratings and votes | personal, non-commercial use; no redistribution | rejected |
| OMDb, Trakt, JustWatch | ratings, watch lists, streaming offers | a key, or no public API | rejected |

### Key Decisions

- **A fresh film is defined by its release date, and "people talk about it now" by article views.** Both come from sources already in the stack or under CC0. Governs R1, R3.
- **Fresh films enter by a second lane, not by a lower floor for everything.** A lower sitelink floor would add thousands of obscure old films. Governs R2.
- **The ranking gets a kept place for one fresh film, not a recency weight.** A place is one checkable property; a weight spreads over every pick and mixes with the age and stated-era terms. Governs R6, R7, R10.
- **The library character stays.** Current films come beside the library, not instead of it, and an older first pick has value. One of five is the guarantee; a second fresh film arrives only by score. Governs R6.
- **A film without committed tags is never shown to a minor or on a With-kids request.** No untagged film exists today, so every current outcome is identical and the With-kids rules stay as they are. Governs R5.
- **Game mechanics reward what improves the picks.** Each one makes a person rate or come back to real new content. None uses a counter that can be lost. Governs R13 to R17.
- **Email needs a confirmed address.** Without confirmation a typed address could belong to another person, which is sending without opt-in. Governs R21.
- **Unsubscribing from everything deletes the address.** A flag would keep personal data with no purpose. Governs R22, R25.
- **A release alert depends only on the Coming soon record.** It does not wait until the film enters the catalogue, so missing runtimes do not delay it. Governs R24.
- **The developer surface is stateless and has no API keys.** A key needs an account, which the product does not have. A limit per client address replaces it. Governs R30, R32.
- **Screens are clients of the engine.** Every new behaviour is a service call first; the screens, the API and the MCP tools read the same call. Governs R11, R31, R36.
- **MCP runs as a local process first.** A remote server needs a public host, which is an operator step. Governs R35.

### Actors

- A1. Person: uses the screens on their own device with a cookie profile.
- A2. Operator: runs the server, the refresh and the checks; owns the email provider when one exists.
- A3. Developer: calls the API or the MCP tools from another app.
- A4. Scheduled check: a local command the operator's scheduler starts.

### Requirements

**Fresh films in the catalogue**

- R1. A fresh film is a film whose release date is in the 24 months before the day of the request and not after it.
  - **Acceptance:** with a fixed request date, a film released 23 months earlier is fresh and one released 25 months earlier or one day later is not.
- R2. The refresh adds fresh films that the sitelink selection misses, chosen by their article views.
  - **Acceptance:** after a refresh, every fresh film among the month's 1,000 most viewed English Wikipedia articles is in the catalogue when Wikidata has its runtime; no film older than the fresh window enters by this lane.
- R3. Each fresh film stores a trend signal: its English Wikipedia article views of the last 30 days and the day they were read.
  - **Acceptance:** the refresh log names the count of films with a new signal; a film with no article views record keeps a null signal and is ordered last.
- R4. One local command and one admin job run the refresh, and both work while the server is up.
  - **Acceptance:** the command exits 0 with the server running on the same data folder; a second run on the same day adds nothing and changes no pick.
- R5. A film added by the fresh lane without committed tags uses the existing fallback axes, and is left out for a minor's profile and for a With-kids request until it has tags.
  - **Acceptance:** arm D picks are identical before and after this rule on the unchanged catalogue; on the refreshed catalogue, 0 untagged films appear in With-kids or minor picks.

**Fresh films in the ranking**

- R6. On a request that names only a mood, a feel or constraints, at least one of the five picks is a fresh film, placed in the first two cards, when the well-fitting set of that request holds one.
  - **Acceptance:** for the 12 moods with an empty profile, every mood whose well-fitting set holds a fresh film shows one in the first two picks; the pick still passes every filter of the request.
  - **Measured on 2026-12-24, verdict fail:** the rule was one marked fresh film in second place, beside the ranked picks (arm G). On the new mood set the mean change was -0.067 with a lower bound of -0.108 (limit -0.05), and the fresh film fitted on 8 of 12 moods (limit 10). The rule is not in the app. The numbers are in `.docs/plans/2026-12-24-arm-g-plan.md`, "As built: the result".
- R7. The kept place does not apply when the request names years, a seed film, a person or a topic, or when the About you eras are stated and leave out the newest era.
  - **Acceptance:** such requests return the same picks with and without the fresh rule.
- R8. A film that the kept place brought in carries a reason that names its release month and year.
  - **Acceptance:** the reason appears on that film only, and on no fresh film that the score alone placed.
- R9. Typed recency words bound the release date and show in Understood: "new", "recent" and "latest" mean the fresh window of R1, and "this year", "last year" and a four-digit year mean that year.
  - **Acceptance:** "new comedy" returns only fresh comedies and "a comedy from 2025" only films of 2025; the cases are added to the text checks before the parser changes.
- R10. The ranking change is scored as new arms against the frozen arm D, with every threshold written down before a pick of the new arm exists.
  - **Acceptance:** arm E is arm D's rules on the refreshed catalogue and arm F adds R6 to R8; `eval/arms/D.json` is byte-identical; no existing label changes; new unjudged pairs go to one blind judging round with the same 60 controls.
  - **Acceptance:** the gate passes when the lower bound of the bootstrap interval of F minus D is at least -0.05 on the main and the mood set, the R6 and R7 properties hold, and no With-kids pick exceeds the checked limits.

**Fresh shelf**

- R11. Tonight shows a shelf of fresh films for the profile, ordered by the profile's taste first and the trend signal second, without seen, hidden or never-genre films.
  - **Acceptance:** an empty profile sees the shelf ordered by the trend signal; a profile with 10 loved films of one genre sees a different order; the same service call feeds the API and the MCP tool of R31 and R35.
- R12. The shelf marks the films that entered the catalogue after the person's last visit.
  - **Acceptance:** after a refresh that adds three fitting films, the next visit marks those three; a second visit on the same day marks none.

**Game mechanics**

- R13. Stats shows the hit rate: of the films CineMatch picked and the person later rated, how many were Loved it, It was OK and Not for me.
  - **Acceptance:** with 10 rated picks split 6, 3 and 1, Stats shows those three counts; misses are shown as plainly as hits; with no rated pick the panel explains how it fills.
- R14. Tonight asks "Seen it?" for at most three films that the person put on My list at least seven days ago and did not rate.
  - **Acceptance:** rating a film or dismissing the question removes it; a dismissed film is never asked again.
- R15. Each release year from 2025 on with at least 10 catalogue films is a theme with the two standard badges, so the current year's films are a collection to fill.
  - **Acceptance:** a profile with 10 rated films of 2026 has the 2026 "rated" badge; the badge stays earned in every later year; no year before 2025 becomes a theme.
- R16. Stats shows the count of calendar weeks of the current year with at least one film rated or marked seen.
  - **Acceptance:** the count only grows inside a year; earlier years stay visible; no screen or email mentions a week without a film.
- R17. No screen and no email uses a countdown, a loss warning, invented scarcity or a reward that expires.
  - **Acceptance:** a review checklist with these four items passes for every new screen part and every email template; the copy check is part of each pull request that adds one.

**Coming soon and Follow**

- R18. A Coming soon list shows announced films that are not released, with the expected date when one is known and a link to the English Wikipedia article.
  - **Acceptance:** the list holds the announced films with the most article views, at most 100; a film with only a year shows the year; a film leaves the list on the day after its release date.
- R19. A person can follow and unfollow a film on the Coming soon list; the follow belongs to the profile.
  - **Acceptance:** a follow survives a reload; deleting or resetting the profile removes its follows.
- R20. When a followed film is released, the app shows it as released on the next visit, with or without email.
  - **Acceptance:** on the first visit after the release date the film appears under Released with a link; when the film is in the catalogue the rating and My list controls work on it; nothing is added to My list without a tap.

**Email**

- R21. A person can give an email address and choose each kind of email; an address receives nothing but one confirmation message until its link is opened.
  - **Acceptance:** an unconfirmed address receives no digest and no alert; an unconfirmed address is deleted after 7 days; a profile whose year of birth makes the person under 18 is not offered the opt-in.
- R22. The address lives only in the local database beside the profile, and the person can delete it in one step.
  - **Acceptance:** the address is absent from cookies, browser storage, recommendation logs, the marks export and server logs; the admin lists show only that email is on; deleting or resetting the profile deletes the address; the README states that a backup holds it.
- R23. The "new for you" email lists at most five fresh films that entered the catalogue since the last one and fit the profile's taste, each with its reason line.
  - **Acceptance:** at most one such email in seven days; none when no film qualifies; none for a profile with fewer than five taste-shaping films; a film is never announced twice to one profile.
- R24. The release alert email tells a person that a film they follow is out, once per film.
  - **Acceptance:** the alert goes out on the first check after the release date; alerts of one check are one message per person; a film whose date moved later sends nothing until the new date.
- R25. Every email ends its own kind with one click, with no login and no second step.
  - **Acceptance:** the link works without the cookie; the message carries the standard one-click unsubscribe headers; unsubscribing from the last kind deletes the address.
- R26. Sending goes through one transport interface with two transports: a local outbox that writes each message to a file, and SMTP.
  - **Acceptance:** with no settings the outbox is used and the admin shows its messages with the recipient masked; SMTP is on only with credentials in `.env.local`; no test and no committed file holds a real address or a credential; outbox files older than 30 days are removed.
- R27. One local command runs the scheduled check: it finds the new-for-you films and the released follows and hands the messages to the transport.
  - **Acceptance:** the command works while the server is up; a second run on the same day sends nothing; the README names the weekly schedule after the refresh and gives one scheduler example.

**HTTP API as a product**

- R28. `api/v1` has a machine-readable OpenAPI description that the repository tests against the real routes.
  - **Acceptance:** a contract test fails when a route, a field or an error code differs from the description; the description is served by the app.
- R29. Recommend, search, similar films, film facts and the fresh list answer stateless calls: the taste comes in the request, no cookie is read or set, and nothing is stored.
  - **Acceptance:** 100 stateless calls create 0 profile rows and 0 log rows tied to a person; the same body returns the same picks as a cookie profile with the same ratings.
- R30. A stateless call is open to other origins; a call that uses the cookie stays same-origin.
  - **Acceptance:** a browser page on another origin can read a stateless response and cannot read a cookie-bound one.
- R31. Film facts by id and the fresh list are new calls for people and developers.
  - **Acceptance:** film facts returns title, year, release date, runtime, genres, directors, cast, mood axes, moods, the estimated minimum age, the excerpt and its article link.
- R32. Each client address has a request limit, and a refused call says when to retry.
  - **Acceptance:** the default is 60 stateless calls per minute per address; the 61st answers 429 with the code `rate_limited` and a `Retry-After` header; the operator can change the limit in the settings.
- R33. `v1` only grows: a change that removes or renames a field, or changes a meaning, goes to a new version path.
  - **Acceptance:** the README states the rule; the contract test of R28 fails on a removed field.
- R34. The API documentation states the licence of each field's source and the attribution a consumer owes.
  - **Acceptance:** the excerpt is named as CC BY-SA 4.0 text that needs the article link; facts and tags are named as CC0.

**MCP server**

- R35. A local MCP server over standard input and output exposes five read-only tools.
  - **Acceptance:** an MCP client lists the five tools of the table below and gets a result from each on the fixture catalogue.
- R36. A tool returns exactly what the matching stateless API call returns for the same input.
  - **Acceptance:** one test compares each tool with its API call on the fixture catalogue.
- R37. The README shows how to add the server to an MCP client and what each tool takes and returns.
  - **Acceptance:** the documented command starts the server on a fresh clone with the fixture catalogue and no key.

**Documentation and privacy**

- R38. The README, the About page and `NOTICE` state the new data sources, the email data and the changed promise about personal data.
  - **Acceptance:** the data table lists the pageviews API and the Wikipedia categories with their licences; "No account, local data" names the opt-in email address as the one exception; the personal-data scan of the gate still passes.

### MCP tools

| Tool | Input | Output |
|---|---|---|
| `recommend` | `mood` or `text`, optional `maxRuntimeMin`, `company`, `k`, `taste` (loved, disliked and seen film ids) | picks with id, title, year, runtime, genres, reason lines, article link and a fresh flag; what was understood; engine and catalogue versions |
| `search_films` | `query`, optional `limit` | films with id, title, year and genres |
| `similar_films` | `film` (id or title), optional `modifier`, `k`, `taste` | the resolved seed and picks in the shape of `recommend` |
| `film_facts` | `id` | the facts of R31 |
| `fresh_films` | optional `mood`, `k`, `taste` | fresh films with release date, reason lines and article link |

A remote MCP server would need an HTTP transport endpoint in the app, the limits of R32, an origin check and a public host with TLS. Sign-in is needed only if a tool ever reads a profile.

### Key Flows

```mermaid
flowchart TB
  WD[Wikidata dates] --> RF[Refresh]
  PV[Wikipedia article views] --> RF
  CAT[Wikipedia categories] --> RF
  RF --> CA[Catalogue with fresh lane]
  RF --> CS[Coming soon list]
  CA --> EN[Engine]
  EN --> SC[Screens]
  EN --> API[Stateless API]
  EN --> MCP[MCP tools]
  CA --> CK[Scheduled check]
  CS --> CK
  CK --> TR[Transport: outbox or SMTP]
```

- F1. Weekly refresh
  - **Trigger:** A4 starts the refresh command.
  - **Actors:** A4, A2
  - **Steps:** Read release dates and article views. Add fresh films with facts, text, vector and axes. Update trend signals and the Coming soon list. Stamp a new catalogue version.
  - **Covered by:** R1 to R5, R18
- F2. Mood request with a fresh film
  - **Trigger:** A1 taps a mood.
  - **Actors:** A1
  - **Steps:** The engine ranks as today. When the well-fitting set holds a fresh film, the best one takes a place in the first two cards and shows its release reason.
  - **Covered by:** R6 to R8
- F3. Follow to release alert
  - **Trigger:** A1 follows a film on Coming soon.
  - **Actors:** A1, A4
  - **Steps:** The follow is saved. On the first check after the release date the film is marked released. The app shows it on the next visit. A confirmed address with alerts on gets one email.
  - **Covered by:** R19, R20, R24, R27
- F4. Email opt-in to unsubscribe
  - **Trigger:** A1 enters an address and picks the kinds.
  - **Actors:** A1, A2
  - **Steps:** One confirmation message goes out. The link confirms the address. Emails follow the rules of each kind. One click on a link ends a kind; ending the last kind deletes the address.
  - **Covered by:** R21 to R25
- F5. Developer call
  - **Trigger:** A3 calls a stateless endpoint or an MCP tool with a taste in the request.
  - **Actors:** A3
  - **Steps:** The service ranks with the given taste. Nothing is stored. The answer carries versions and source links.
  - **Covered by:** R29 to R36

### Acceptance Examples

- AE1. **Covers R6.** Given an empty profile and 37 fresh films that fit "funny", when the person taps Make me laugh, then one of the first two cards is a film released in the last 24 months and the other four follow today's rules.
- AE2. **Covers R6.** Given the mood "cozy" with no fresh film in its well-fitting set, when the person taps it, then the five picks are today's picks and no weaker film is pulled in.
- AE3. **Covers R7.** Given About you eras "Classics" only, when the person taps a mood, then no place is kept for a fresh film.
- AE4. **Covers R5, R6.** Given a With-kids request and a fresh family film without committed tags, when the picks are built, then that film is absent and a tagged fresh family film can take the place.
- AE5. **Covers R24.** Given a followed film dated 2027-03-12 whose date moves to 2027-06-04 before March, when the check runs on 2027-03-13, then no alert is sent and Coming soon shows the new date.
- AE6. **Covers R23.** Given a subscribed profile with two ratings, when the weekly check runs, then no "new for you" email is sent and the opt-in part says how many ratings are missing.
- AE7. **Covers R21, R22.** Given an address typed but never confirmed, when seven days pass, then the address is gone and no message other than the confirmation was sent.
- AE8. **Covers R29.** Given a stateless recommend call with ten loved film ids, when it returns, then the profile table and the recommendation log have no new row.

### Screens this adds

The design track decides layout and wording. This list names what it must include.

- Tonight: the fresh films shelf (R11) with a "new since your last visit" mark (R12).
- Pick card: a fresh mark and the release reason line (R8).
- Understood chips: a release-date chip for "new", "recent" and a year (R9).
- Tonight: the "Seen it?" question for up to three films (R14).
- Stats: the hit-rate panel (R13) and the film-weeks line (R16).
- Badges on Stats and Taste: year badges and a year pack on Taste (R15).
- Coming soon: a list with expected dates and a Follow control (R18, R19). Its entry point is a new screen or a part of Tonight.
- Following: followed films with the states Coming and Released (R20), inside My list or beside it.
- Email opt-in part: address field, one switch per kind, the states unconfirmed and confirmed, and Delete address (R21, R22). It sits with About you and History.
- Two landing pages: address confirmed, and unsubscribed (R21, R25).
- Three email templates: confirmation, new for you, release alert (R21, R23, R24).
- Admin: the Outbox page (R26), the refresh and check jobs (R4, R27), and an email on-or-off column in the profile list (R22).
- Developer page: the API description and the MCP setup, linked from About (R28, R37).

### Rejected options

- TMDB trending or now playing: needs a key that is not available, and TMDB data may not reach the ranking here.
- IMDb datasets: personal, non-commercial licence with no redistribution.
- OMDb, Trakt, JustWatch: a key or no public API.
- Wikidata box office and awards as "current": sparse and late for new films.
- Parsing "2026 in film" list pages: fragile tables; the categories give the same set through the API.
- A lower sitelink floor for the whole catalogue: thousands of obscure old films for a few new ones.
- A recency weight in the score: hard to state as one property, and it mixes with the age and era terms.
- Splitting the 2010-on band in two: changes band shares and still guarantees no fresh film.
- A shelf only, with no ranking change: the mood button, where the problem shows, stays the same.
- Newest first: removes the library value and the measured precision.
- A request-time language model for "what is hot": forbidden.
- A streak that resets, points and levels, a leaderboard, a daily limited pick, tasks that unlock features: loss or urgency, or they need an account.
- A predicted match percentage on cards: a design choice for the redesign track, and the score is not a calibrated probability.
- Browser push: needs a key pair and a push service; email covers the request.
- Email with no confirmation step: can write to another person's address.
- Adding a followed film to My list at release: changes the taste vector without a tap.
- API keys and developer accounts: the product has no account; a limit per address replaces them.
- A client library or GraphQL: no demand measured; the OpenAPI file lets a developer generate a client.
- A remote MCP server first: needs public hosting, an operator step.

### Delivery split

PR1, PR2 and PR3 ship together as one pull request (decision of 2026-12-22). For the others, each pull request holds at most three plan units, and a schema change is its own pull request. Pull requests are ordered by value. PR5, PR10 and PR11 share no file with PR6 to PR9 and can run beside them.

| PR | Title | Plan units | Covers | Waits on |
|---|---|---|---|---|
| PR1 | Schema for fresh films | U1 trend signal, added-at date and catalogue-lane fields | R3 | - |
| PR2 | Fresh films in the catalogue | U1 fresh lane selection and article-views client; U2 refresh command and admin job with the untagged-film guard; U3 arm E frozen and the arm F thresholds written into the plan | R1 to R5, R10 (first part), R38 (data table) | PR1 |
| PR3 | A fresh film in every mood | U1 kept place and release reason in the engine; U2 recency words in typed requests with their text checks; U3 arm F scored with one judging round and the gate lines | R6 to R10 | PR2 |
| PR4 | Fresh shelf | U1 fresh list service and API call; U2 shelf and marks on Tonight; U3 fixture films with dates and the browser specs | R11, R12, R31 (fresh list) | PR2, design track |
| PR5 | Game mechanics | U1 hit rate and film weeks on Stats; U2 year themes and badges; U3 the "Seen it?" question | R13 to R17 | design track |
| PR6 | Schema for follows and email | U1 upcoming films, follows, email subscription and the sent-message ledger | R18, R19, R21, R22 | - |
| PR7 | Coming soon and Follow | U1 Coming soon build inside the refresh; U2 follow calls and the released state; U3 the list and the Following part | R18 to R20 | PR2, PR6, design track |
| PR8 | Email foundation | U1 transport interface with outbox and SMTP; U2 opt-in, confirmation, one-click unsubscribe and deletion; U3 admin Outbox page and privacy text | R21, R22, R25, R26, R38 (privacy) | PR6 |
| PR9 | Alerts | U1 scheduled check command and job; U2 "new for you" selection and template; U3 release alert and template | R23, R24, R27, R17 | PR4, PR7, PR8 |
| PR10 | API as a product | U1 stateless calls, film facts and cross-origin rule; U2 limits and the error code; U3 OpenAPI description, contract test and documentation | R28 to R34 | PR4 |
| PR11 | MCP server | U1 local server with five tools; U2 parity test and README setup | R35 to R37 | PR10 |

### Scope Boundaries

**Deferred for later**

- A remote MCP server and a public hosted API instance.
- Browser push notifications.
- A year-in-film recap page.
- Runtime from a second source for films that Wikidata leaves empty.
- Series in the picks, posters and a film page: unchanged operator steps.
- Emails in a language other than English.

**Outside this work**

- Any change to the With-kids rules, the age rules or the existing golden labels.
- Screen design: layout, wording and visuals belong to the design track.
- A recommendation that uses data from TMDB or any keyed service.
- Accounts, sign-in and social features.

### Dependencies / Assumptions

- The engine has no clock. The request date reaches it as an input, so the same input still gives the same five films.
- PGlite allows one process per data folder. A command that runs while the server is up must act through the server, as the admin jobs do.
- The fixture catalogue has 48 films with no fresh one at a fixed date. Browser and parity tests need dated fixture films and a fixed clock.
- The gate scans for email addresses. Tests and templates use reserved example addresses.
- A fresh film without committed tags gets the zero-shot axes. A later offline tag pass with the existing tools upgrades it. No pass runs at request time.
- Wikidata and Wikipedia requests stay serial, cached and identified by a User-Agent, as today.
- The design track delivers the screen parts before the second unit of PR4, PR5 and PR7 starts. The service and API units do not wait.

### Operator steps

These do not block the code. Each one blocks only the item it names.

- Email provider: an account, a sender domain with SPF, DKIM and DMARC, and its cost. Blocks real sending; the outbox works without it.
- Sender identity for the footer: a name and a postal address, and the privacy text. Blocks real sending.
- A scheduler entry on the host for the weekly refresh and check. Blocks automatic runs; the commands work by hand.
- A public host for the API or a remote MCP server. Blocks third-party use without self-hosting.
- A judge for the arm F round. Blocks the merge of PR3 only.
- A cadence for the offline tag pass over fresh films.
- The TMDB key stays optional and unchanged.

### Open risks

- **Wikidata lags for new films.** 160 of 314 films released since 2026-09-01 have no runtime, so a film people read about can be absent for weeks.
- **The query service can be down.** On 2026-12-22 it refused requests with a limit of one per minute. A refresh or an alert can be late.
- **Upcoming data are thin.** Wikidata has 35 future-dated films against 512 pages in the Wikipedia category, and category members have no exact date. Dates move.
- **The earliest date can be a festival premiere.** A film can count as fresh, or trigger a release alert, before anyone can watch it.
- **Zero-shot axes are weaker than committed tags.** Mood precision rose from 0.800 to 0.933 when tags replaced them, so an untagged fresh film can fit the mood worse.
- **Fresh picks are unlabelled.** They count as misses until one judge labels them; the labels stay provisional.
- **Article views are not taste.** They favour English-language releases and spike on news, so they order fresh films and never set the fit.
- **A kept place in the first two cards can put a weaker film on top.** Precision at five does not see position; precision at two is reported beside it.
- **The email address is the first personal datum on the server.** The public promise changes, backups hold the address, and the law asks for a consent record and a sender identity.
- **Coming soon is not age-filtered.** Announced films have no tags and no rating, so the list behaves like search, which the README already names as unfiltered.
- **An open stateless API can be scraped.** A limit per address is weak behind shared addresses and proxies.
- **The programme is 11 pull requests.** Screen units wait for the design track.

### Outstanding Questions

**Resolve Before Planning**

- None.

**Deferred to Planning**

- The article-views floor and the size of the fresh lane, from the measured distribution of views.
- Which Wikidata publication date reads as "released" when a film has a festival date and a wide-release date.
- How a command reaches the running server: the admin job endpoint, or another in-process path.
- How a stateless call is told from a cookie call: separate paths or a request field.
- Whether the MCP server opens the data folder itself or calls a running server.
- The exact numbers of the arm F properties beyond the margin in R10, fixed before any arm F pick exists.
- Where the fresh mark and the Coming soon entry point sit, with the design track.

### Sources

- `src/data/wikidata/ingest.ts`, `src/data/wikidata/queries.ts`, `src/data/wikidata/extra.ts`, `src/data/setup.ts`: catalogue selection and the release-date rule.
- `src/engine/weights.ts`, `src/engine/mmr.ts`, `src/engine/about.ts`, `src/engine/age.ts`, `src/data/derive.ts`: release year in the ranking.
- `src/engine/filters.ts`: the untagged-film rule behind R5.
- `src/server/themes.ts`, `src/components/Badges.tsx`, `src/server/stats.ts`, `src/components/Stats.tsx`: game mechanics today.
- `src/server/api.ts`, `src/server/session.ts`, `src/db/schema.ts`: the API envelope, the cookie profile and the stored data.
- `src/server/admin/job-kinds.ts`: the admin jobs that already change the catalogue in the server process.
- `catalog/film-tags.jsonl`: mood fits of the 2025 and 2026 films.
- `eval/arms/D.json` and `.docs/plans/2026-12-03-catalogue-axes-plan.md` ("Evaluation as built", "B7"): the frozen arm and the earlier era measurement.
- Local server reads on 2026-12-22: `POST /api/v1/recommend` for 12 moods and six typed requests, `GET /api/v1/badges`, and the read-only admin title list sorted by year.
- Wikidata Query Service, one read on 2026-12-22: films with a first date from 2026 to 2028.
- Wikimedia Analytics API: top articles of November 2026, one per-article read, and its access policy (data under CC0 1.0, a User-Agent required).
- English Wikipedia category sizes read through the MediaWiki API on 2026-12-22.
