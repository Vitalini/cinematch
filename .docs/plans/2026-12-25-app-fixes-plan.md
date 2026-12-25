---
title: App Fixes - Plan
type: fix
date: 2026-12-25
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# App Fixes - Plan

## Goal Capsule

- **Objective:** close the known defects of the app. A first mark is never lost. A person under 18 does not meet a film outside the picks that the picks refuse. Undo in Search restores what was there. Nothing moves when the profile arrives. The checks that guard the look can fail.
- **Means:** one endpoint starts a profile, and no other request can (KTD1). The app's lookups use the age rule of the picks (KTD2). The rest is small and local.
- **Authority:** the owner decisions below, then the project's hard rules, then this plan.
- **Start:** PR A can start now. PR B can start when PR A is merged; its U5 waits for the "New releases" screens. PR C starts after those screens are on `main`. See "Order with the parallel work".
- **Shape:** 7 units in 3 pull requests. PR A (U1, U2, U3) is the start and the end of a profile. PR B (U4, U5) is the age rule. PR C (U6, U7) is the screens, the checks and the Admin job button.
- **Stop conditions:** a unit needs a migration, a new stored field, or a change in `src/engine/`, `src/server/candidates.ts` or `src/server/public/` (tests excepted); the ranking guard differs; an adult answer changes. Stop and report. Do not work around it.

---

## Product Contract

### Owner decisions, already taken

- The profile is anonymous. The device cookie is the only thing that binds it. There is no tracking and no sign-in.
- The year of birth and the "About you" answers never leave the machine. They are not kept in the browser.
- The public API stays apart from profiles: no cookie, no profile, nothing stored.
- The ranking that ships is frozen. These fixes do not touch it.
- Layout shift is 0.

### Requirements

- R1. First requests that run in parallel in one browser use one profile. A mark saved through any of them is there after a reload. KTD1 names the one exception.
- R2. Opening a page or a link stores nothing on the server and sets no cookie. A profile starts with the first thing a person gives: a mark or an answer. Picks asked for without a profile are answered and not kept.
- R3. Only one app request can start a profile, and the server enforces it. After a delete the old id does not come back, and R1 holds for the next profile. The one exception is a restored backup from before the delete.
- R4. For a profile under 18, the app does not name a film that the picks refuse, unless the person marked that film. This covers results, offers, starting points, notes and explanations. It does not cover the words the person typed in this request, the article text of an admitted film, or a fixed example in the interface.
- R5. For an adult profile, and for one without a year of birth, every answer is the same as today.
- R6. The page says that titles are limited by age. The line shows on every search of such a profile, not only when something was left out.
- R7. Undo of a rating in Search restores the list mark and the rating under it.
- R8. Layout shift is 0 on Stats and Tonight when the profile arrives, at 390 and 1440 px.
- R9. The focus ring of every Admin tab is whole at 390 and 1440 px.
- R10. A test fails when the theme script runs after the page body starts.
- R11. The three weak checks fail on the fault they are named for.
- R12. The five picks and the public API do not change. For a profile, what is stored does not change. Without a profile less is stored than today: no picks and no typed text.
- R14. Each failed save says why, on every screen that saves. No text says that a person has nothing when the server only knows that this browser shows no profile.
- R13. The button of every Admin job starts its job.

### Acceptance examples

- AE1 (R1, R2). A new browser opens `/you`. The server has no new profile and the browser no cookie. The person marks three films at once. After a reload the three marks are there, and there is one new profile.
- AE2 (R3). A person deletes the profile and, on the same page, two marks start together. One new profile exists, with a new id and both marks.
- AE3 (R4, R6). A 15-year-old searches the exact title of a film the picks refuse. The film is not in the results. The line "Teen-safe titles only" shows. The same search with no year of birth finds the film.
- AE4 (R4). The same person opens `/?like=<that film>`. The page answers as for an unknown film.
- AE5 (R4). The same person rated that film before entering the year of birth. It stays in the history and can be removed there.
- AE6 (R7). A loved film is put on the list in Search, then rated "It was OK", then Undo. The row says it is on the list. Taken off the list, it is "Loved it" again.
- AE7 (R4). A person with no year asks for films like a film that is refused at 15, then enters a year that makes them 15. Tonight does not open with that film, Search does not offer the old searches, and Back does not show the old results.
- AE8 (R13). The button "Refresh new releases" starts the job. The switch "back up first" may be on.
- AE9 (R2). A new browser opens `/?like=<id>` from a link. Five films show. There is no new row, no log line and no cookie. A mark on one of the cards starts the profile and is saved.
- AE10 (R14). A browser that refuses cookies saves a mark, an answer, a list change or a season. Each screen shows the text about the cookie. Picks work.

### Scope out

- **"A new French comedy"** cannot work: the catalogue stores no country and no language. This plan only records it.
- **With kids on lookups by name.** See KTD2.
- **Age data for series.** The catalogue has none.
- **Renewal of the 400-day cookie.** Today it is set once and never renewed. That stays.
- **The two major updates of pull request 43.** U7 records why, and what they need.
- **A limit on how many profiles a program can start.** There is none today. The new design starts fewer, and it removes the empty ones (KTD1).

---

## Planning Contract

### Evidence: each reported defect

| # | Reported | Root cause | Test that fails before the fix | Size | Unit |
|---|---|---|---|---|---|
| 1 | The age rule is missing outside the picks | `src/server/api.ts` 107-154: search, person, seed and loved films read the title index with no age rule | Table test over every surface with a 15-year-old profile | M | U4, U5 |
| 2 | Two first requests start two profiles | `src/server/session.ts` 61: every request without a cookie inserts a profile. Stats alone sends three at once (`Stats.tsx` 29) | 8 parallel first marks of a new browser: 1 row, 8 marks | L | U1, U2, U3 |
| 3 | After Undo a film drops out of the list | `src/components/useRatings.ts` 77 and 84: Undo saves the old rating that the list mark hid, and the newest mark wins | Browser: AE6 | S | U6 |
| 4a | Stats shifts by 0.075 | `src/components/Stats.tsx` 41-54 and 81-103: two causes, see below | Browser: shift inside `main` is 0, and the tiles keep their top | S | U6 |
| 4b | "Change limits" moves by 41 px | `src/components/TonightFilters.tsx` 21-24: "Any length" becomes "Solo · Any length", and the button stands after the text | Browser: the button's left edge is the same before and after the profile | S | U6 |
| 5 | Admin tabs clip the focus ring | `src/styles/admin.css` 102-107: `overflow-x: auto` clips on both axes, and the ring needs 6 px (`base.css` 119-120) | Browser: the ring box is inside the scroll box | S | U6 |
| 6 | No test guards the theme script | `e2e/theme.ts` reads `data-theme` only at the end | New browser check with a proof that it can fail | S | U7 |
| 7a | The focus ring check is weak | `e2e/design-rules.spec.ts` 119-122: the expected colour is read from the control itself | A wrong `--focus-ring` on one control fails | S | U7 |
| 7b | The laptop bound of the header is weak | `e2e/header-fit.spec.ts`, last check: `<=` the design value, so a shorter header passes | An exact height | S | U7 |
| 7c | A card need not be visible | `e2e/catalogue.spec.ts` 40-42: only text checks, which a hidden card passes | `toBeVisible` before the text checks | S | U7 |
| 8 | `public/tmdb-logo.svg` is not ignored | `.gitignore` has no such line. `AboutContent.tsx` 82 and `FilmDetail.tsx` 68 use the file | `git check-ignore public/tmdb-logo.svg` | S | U7 |
| 9 | The second major update of pull request 43 | The two updates are not the reported ones, see below | none: configuration | S | U7 |
| 11 | The Admin job "Refresh new releases" answers 400 | `src/components/admin/JobsPanel.tsx` 83 sends `backupFirst` with every start. In `src/server/admin/job-kinds.ts` the job takes only `day` and `force`, and its schema is strict. All other jobs with a button accept the field | For each job with a button, the parameters of the button pass the schema of the job | S | U7 |

**Dropped or corrected parts, with evidence**

- *Title pages* (item 1): there are none. `src/app/(pages)/` holds `about`, `history`, `list`, `onboarding`, `search`, `similar`, `stats`, `you` and Tonight. `similar` only redirects to `/search`. The one address of a film is `/?like=<id>`.
- *Saved lines* (item 1): they do not name only marked films. A line of "Films like this" names the film the request started from, and that film may carry no mark. See KTD2.
- *Undo* (item 3): it is narrower than reported. It needs a film that had a rating before it went on the list. Without an old rating, Undo deletes the new one and the list mark comes back.
- *Stats* (item 4): the missing summary block is only half of the cause. The loading state and the ready state both return a `div` with the tiles in the third child place. So the browser node of the skeleton tiles becomes `.stats-grid`, far below, and counts as moved. This is read from the code. U6 confirms it with the shift's source nodes before the fix.
- *Pull request 43* (item 9): `fast-check` is not in it. That update is on `main` already. The two updates are `typescript` 6.0.3 to 7.1.2 and `secretlint` 14.1.0 to 15.1.0.

**What the second update needs, and the first**

- `secretlint` 15 needs Node 22.18 or newer. The project supports 22.13 (`package.json`, the CI matrix, README, CONTRIBUTING). Its rule preset would have to follow, and new rules can report new findings in the history check. So it needs a decision to raise the Node floor.
- `typescript` 7 cannot be taken at all now. `typescript-eslint` 8.77.0 asks for `>=4.8.4 <6.1.0`. See `.docs/solutions/build-errors/check-linter-peers-before-compiler-upgrades-2026-12-22.md`.

### Evidence: every surface that names a film

| Surface | Code | Today | After PR B for a profile under 18 |
|---|---|---|---|
| Picks | `recommend-core.ts` 259 | Rule applies | Same |
| Onboarding films, themes and packs | `api.ts` 202 | Rule applies | Same |
| New releases, app and Admin | `releases.ts` 75 | Rule applies, With kids too | Same |
| `/search`, `/api/v1/search` | `api.ts` 127 | No rule | Rule applies. Series do not show |
| People block, its counts and its spoken labels | `search.ts` 228-255 | No rule. Refused films decide which two people show | Credits are filtered first, then ranked, counted and cut to two |
| `/search?person=` | `api.ts` 134 | No rule | Rule applies. No admitted film: as an unknown person |
| Title picker, `/api/v1/films/search` | `api.ts` 107 | Reads no profile | Rule applies when the cookie has a profile |
| `/?like=<id>` | `(pages)/page.tsx` 10 | Reads no profile | A refused film is an unknown film |
| Loved films as a start, on Search | `api.ts` 148 | No rule | Rule applies: this is an offer, not a record |
| What Tonight understood: seed, "Did you mean", person | `recommend-service.ts` 132 | Names a refused film, although no pick is one | As in the public API: "unclear" and no picks |
| The series notice of Tonight | `recommend-core.ts` 246 | Names any series | "unclear": the catalogue has no age data for series |
| The check "does the catalogue know this word" | `recommend-service.ts` 147 | Reads the text of all films | Reads the text of admitted films |
| The saved explanation on My list and in History | `reactions.ts` 143-153 | May name an unmarked film | A line that names a film is not returned |
| The last request of Tonight | `tonight-session.ts` 41 | Kept in page memory over a change of age | Forgotten |
| Recent searches | `recent-searches.ts` | Kept in the browser over a change of age or profile | Forgotten |
| Taste after a failed reload | `Onboarding.tsx` 213-227 | Shows the films of the old answers | Shows the error with "Try again", and no film |
| Pages the browser keeps for Back | the router's page cache | Would show old results | Dropped |
| History, list, hidden films, "Not this", own ratings in onboarding | `api.ts` 213, 276 | Own marks | Same: own marks stay |
| Reason lines with a loved film | `reasonFilms` | Own marks | Same |
| "What your ratings changed" (`/recommend/changed`) | `api.ts` 91 | Ids of films already shown; the page shows a count | Same |
| Errors of a mark ("Unknown film"), Undo messages | `reactions.ts`, `useRatings.ts` | The id sent, or the film the person just acted on | Same |
| The open card: article text | `films.ts` 74 | Text of a film that is on the screen | Same: outside R4 |
| Fixed examples ("like Arrival, but newer") | `src/i18n/en.ts` 248 | The same words for everyone | Same: outside R4 |
| Stats and badges | `api.ts` 218 | Counts only | Same |

### Key decisions

#### KTD1. One endpoint starts a profile, and nothing else can

**Decision.** The rule lives on the server. The client only makes it smooth.

1. **`POST /api/v1/session` starts a profile.** With a cookie of a stored profile it answers with that profile and changes nothing. Without one it inserts one profile and sets the cookie. (The Admin import also makes a profile. It sets no cookie.)
2. **A read without a profile answers as for a new visitor.** Search and the release lists give their films, with no marks. Lists and counts are empty. It stores nothing and sets no cookie. "Without a profile" means no cookie, a wrong signature, or the id of a profile that is not stored.
3. **Picks without a profile are such a read.** They are answered and not logged. `requestId` is `null`. Nothing is kept for `/recommend/changed`, and the client does not ask it. So a link such as `/?like=<id>`, a reload and a restored tab never start a profile.
4. **A write without a profile answers 409 `no_profile`, before any effect.** Writes are: a mark, the onboarding marks, the "About you" answers and a series mark. A request that only removes something answers "nothing removed" and does not rebuild the taste.
5. **Each write is one transaction that first locks its profile.** The first statement sets `last_seen_at` and must find the row. No row means 409. So a delete waits for the write, or the write finds no profile. A success is never reported for a profile that is gone.
6. **`api-client.ts` handles the 409 in one place.** It starts a profile and repeats the write once. Only a 409 `no_profile` is repeated. A network failure or any other answer is not, because the write may have happened.

```text
open /you or /?like=    GET ..., POST /recommend (no cookie) --> answers        (no row, no cookie)
three marks             POST /reactions x3 ------------------> 409 x3           (no row)
one start               POST /session (one promise, one lock) -> row A, cookie A
repeat, once            POST /reactions x3 (A) --------------> three marks in A
```

**What a second 409 means.** The answer has a field `cookie`. It is `true` when the request carried a valid cookie whose profile is not stored.

| Second 409 | Meaning | The client |
|---|---|---|
| `cookie: true` | The profile was deleted in that moment, in another tab or in Admin | Shows the usual "That did not save" with "Try again". The next save starts a new profile |
| `cookie: false` | The browser did not keep the cookie | Shows the text about the cookie. This page starts no more profiles until it loads again |

**A browser that refuses cookies.** `navigator.cookieEnabled` is no proof. Before the start, the client writes a short test cookie, reads it back and removes it. When it does not come back, there is no `POST /session` and no row. When only the server's cookie is refused, one row starts for each load of the page, and the clean-up below removes it. The text: "Your browser blocks the cookie that keeps your marks. Allow cookies for this site, then reload the page."

**The delete does not touch the cookie.** Today `DELETE /api/v1/profile` clears it. A late answer would clear the cookie of a newer profile, and no lock helps on plain http. The cookie then holds a dead id: reads answer as for a new visitor, and the next save replaces it. The id opens nothing, and nothing on the server refers to it.

- *Exception:* a restored backup from before the delete brings the row back. The same browser then opens it again and can delete it again, as long as it has not started a new profile. README says so.
- *Admin:* "Use this profile" also sets the cookie. It runs in the same browser lock as `POST /session`.

**Same origin.** The cookie is `SameSite=Lax`, so a post from another site arrives without it. The answer would then replace a valid cookie. So `POST /session` refuses with 403: `Sec-Fetch-Site` other than `same-origin`; without that header, an `Origin` whose host is not the host of the request. It also takes only `application/json`. A command line sends neither header and passes. The id is always made by the server, so nobody can choose one for another person.

**Empty rows: a clean-up, not a limit.** At most once an hour, `POST /session` first deletes the profiles that hold nothing: no mark, no series, no log line, no answers, no year, no name, and not seen for a day. This loses nothing: such a browser gets a new profile with its next save. A limit is rejected. By address, it would stop a family behind one router, and the app keeps no addresses. For all callers together, a flood would lock new people out. A flood can still make rows for one day. Today every request without a cookie makes one, for ever.

**Designs compared**

| Case | Cookie from the page server, insert by id | Start in the client before every profile call | **Chosen: the server refuses, the client starts one** |
|---|---|---|---|
| 8 parallel first saves | 1 row, when the page answer set the cookie | 1 row | 1 row, 8 marks kept |
| Two tabs at the same moment | A saved mark can be lost | 1 row with Web Locks | 1 row with Web Locks |
| No Web Locks (an old browser, or plain http on a home network) | As above | Two rows can start | Two rows can start: see the residual case |
| Cookies blocked | A new row for each request; marks vanish in silence | A new row for each load, or a loop | No row, or one for each load with a save; the page says why; picks work |
| Deleted profile | The insert brings the old id back | A new id | A new id |
| First paint | No extra request | Every page waits for one more request | No extra request. Only the very first save costs two more |
| A link or a reload | A cookie for each reader | A row | No row, no cookie |
| Public API | Outside the matcher | Untouched | Untouched |

**Also rejected**

- *Every write starts a profile, reads do not:* two parallel first writes still race. That is the present defect.
- *Picks start a profile, as today:* a link or a reload would start one without an action, and the typed text of a passer-by would be stored. The cost of the choice: a film saved from the picks before the first save has no reason line in My list, like a film saved from Search today.
- *Merge two fresh profiles:* the server would guess that two profiles are one person.
- *Recognise the browser by its address or traits:* that is tracking.

**The residual case, with its true width.** It needs all of this: no Web Locks, no profile yet, and a first save in each of two tabs while the other tab's `POST /session` is still running. Loading or restoring tabs does not cause it, because no load saves.

- *How long:* from the first `POST /session` until the answer of the second is stored. That is normally one round trip. The limit is the time limit of the call, 10 seconds.
- *What is lost:* every mark and answer that went to the first profile in that time, and not only one. The page showed them as saved. After the next load they are not there, and the person must enter them again.
- *After it:* both tabs use the profile of the last cookie. The other row stays until it is deleted in Admin. The clean-up does not take it, because it holds marks.
- *Who does not have it:* a browser with Web Locks on `https` or on `localhost`.

**What the server cannot do.** A program that sends 8 parallel `POST /session` with no cookie gets 8 empty profiles. The server cannot know that they are one visitor without tracking. The clean-up removes them after a day.

**Claim:** an app request other than `POST /session` never inserts a profile; one browser with Web Locks starts exactly one; a save that the page shows as saved is in the profile of the cookie, except in the residual case.
**What would prove it wrong:** a handler that still inserts; a save past `api-client.ts`; a write with an effect before its 409; an answer other than `POST /session` and "Use this profile" that sets or clears the cookie.

**The end of a profile, and the secret.** Self-delete runs in one transaction, shared with Admin: lock the row, delete the log, delete the profile. Today these are separate statements, so picks that arrive between them can leave their typed text in a log row with no owner. The log line of the picks is written under the same lock. When the profile is gone by then, the picks are answered with `requestId: null` and nothing is stored.

The secret file is written complete to a temporary file and then published under its name; the first writer wins, and the other reads the winner. A file with fewer than 32 characters stops the start with an error that names the file. It is never replaced in silence, because a new secret cuts every browser off from its profile.

**A returning person whose cookie is gone.** The server cannot know that this person was here. So the empty state of My list says what is true for both: "This browser shows no saved or rated films. What you mark is stored on the CineMatch server under an anonymous cookie, and it appears here. Without that cookie, an earlier profile does not open." The empty states of Saved, History and Stats lose the word "yet".

#### KTD2 (check first). One age rule: what the picks refuse, a lookup does not name

**Decision.** The app's lookups use `admittedIds(db, minorRule(viewer))` from `src/server/candidates.ts`. It is the same condition the picks and the public API use. With no rule there is no set and no filter, so adult answers do not change (R5).

**Share the function, not the set.** The public API keeps its own cache. A shared one would show, by the time of an answer, that a child's profile exists on this server. The public API also refuses untagged recent films (`untaggedBefore`). The app's picks do not, so the lookups must not either. Otherwise there would be two rules in the app.

**A small bounded cache.** The rule depends on the age in years: 13 ages under 13 and 5 ages from 13 to 17. That is 18 sets, and 36 with With kids. The runtime keeps the last 4, drops them with the title index, and does not keep a failed load. U4 measures the first and the later search on the full catalogue.

**With kids, decided.** The company of the evening is a choice, not a fact about the person.

- *Profile under 18:* Tonight checks what it understood against the rule of the picks for this request: the age, and With kids when it is on.
- *Adult, or no year, With kids on:* as today. Tonight may name the film the adult typed, or offer the nearest title. No refused film becomes a pick.
- *Search:* the age only. Search does not know the company, and a parent must be able to find and rate their own films.

**Series.** The catalogue has no age data for series, and the rule refuses what it cannot judge. They do not show in the search of a person under 18, and Tonight does not name them. The core of the picks is shared with the public API, whose answers name series. So the refusal is an input that only the app sets.

**Saved explanations.** The log keeps the text of a line and the place of a title in it, but no film id. So a line that names a film cannot be checked. For a profile under 18 it is not returned. The film and its mark stay. The cost: some lines that name a harmless film are missing too.

**What the browser remembers.** When a save changes the year of birth, the page forgets the last request of Tonight, the recent searches and the kept pages. When Admin puts this browser on another profile, it also forgets the films shown and the changed ratings, as "Reset profile" does. Any other open tab keeps what is on its screen until its next request. That is accepted: the server answers by the rule.

**Own marks stay.** History, list and hidden films show what the person put there. Hiding them would leave data the person cannot see or delete.

**Series do not show in the search of a person under 18.** The catalogue has no age data for series, and the rule refuses what it cannot judge. Series marked before stay in the history.

**Claim:** after PR B the app names no film to a profile under 18 that the picks refuse, except films the person marked, within the limits of R4.
**What would prove it wrong:** a surface that is not in the table above; an adult answer that changes; a count or a note that tells a child that something was hidden from this very search.

**Rejected:**

- *Add `untaggedBefore` to the app:* it changes the picks of a minor, and the picks are frozen.
- *Show refused films as locked rows:* it names what the rule hides.
- *Hide all series in silence:* the constant line of R6 says that titles are limited.
- *Apply With kids to an adult's own words:* it changes adult answers, and it gives no child a film.
- *Store the film id with each saved line:* it needs a new stored field, and old lines would still have none.

#### KTD3. Undo restores two marks, not one

Undo saves the old rating again and then puts the film back on the list. Sending only the list mark is rejected: the rating that was undone would stay underneath and come back when the film leaves the list. Deleting the rating is rejected: it deletes the old one too.

#### KTD4. Stats keeps its order; the skeleton gets the missing block

The loading and the ready state get different keys, so no node is reused. The skeleton gets a block of the summary's shape, so the tiles do not jump for the eye either. Moving the summary below the tiles is rejected: it changes the look, which the owner decides.

#### KTD5. The limits line keeps the width of its longest company

A hidden copy of the longest label ("As a couple · Any length") holds the width. The button then stands still for each answer. The cost is a slightly wider gap after "Solo". Rejected: a head script with the stored company (an "About you" answer must not be kept in the browser); hiding the button until the profile arrives (it works at once today); a new key on the button (the score is 0 but the button still jumps).

### Order with the parallel work

| Unit | New releases screens | Film images |
|---|---|---|
| U1 | None: server files | None |
| U2 | `PickList.tsx`, `Tonight.tsx`, `src/i18n/en.ts`: a few lines each. The second to merge rebases. A source check in U2 fails when a new screen shows the old text for every failed save | None |
| U3 | README and CHANGELOG lines. Its new browser spec may need the helper `startProfile` | `src/server/runtime.ts` with its U3: other functions |
| U4 | `src/i18n/en.ts`, small | `src/server/runtime.ts` with its U3, small |
| U5 | `ResetProfile.tsx` and its `visits.ts`: U5 starts after that merge | None |
| U6 | `Tonight.tsx` is not edited here; `screens.css` and CHANGELOG are shared | Files of its U5 only if it changes `SearchResults.tsx` |
| U7 | `e2e/header-fit.spec.ts`, two lines there | `job-kinds.ts` is read, not edited. Its two new jobs do not take `backupFirst` either, and the test of U7 covers them. README and e2e files of its U6 |

No unit here touches `FilmCard`, `FilmArt`, `FilmRow`, `tonight-request.ts`, `cards.css`, the `/new-releases` page, `src/data/tmdb/`, `src/db/schema.ts` or a migration.

**Order:** PR A, then PR B, then PR C. PR A and U4 merge before unit 3 of the film images, or rebase after it.

---

## Implementation Units

### U1. The server: one endpoint starts a profile

- **Goal:** R1, R2, R3, by KTD1, on the server. PR A.
- **First step:** commit this plan as `.docs/plans/2026-12-25-app-fixes-plan.md`.
- **Files:**
  - new `src/app/api/v1/session/route.ts`
  - `src/server/session.ts`: `startSession` (with the same-origin rule and the clean-up), `readSession`, `writeProfile`; `resolveSession` and `clearCookieHeader` go
  - `src/server/api.ts` (each of its handlers takes one of the three), `src/server/recommend-service.ts` (`profileId` or `null`; `requestId: string | null`), `src/server/admin/profiles.ts` (the shared delete)
  - tests: new `src/server/__tests__/session.test.ts`; a helper `newProfile(rt)` for the tests that take the cookie from a first call: `api`, `themes`, `birth-year-privacy`, `changed-by-ratings`, `reactions`, and others that fail for this reason
- **Approach:**
  - `readSession` gives the profile id or the nil id. The queries answer empty for the nil id, so no read gets a second code path. A stored profile still gets a new `last_seen_at`.
  - `writeProfile(rt, req, run)` opens the transaction of KTD1, point 5, and gives `run` the transaction. Inside it use only the transaction: the local database has one connection, and a query past it would wait for ever. The check of the film and the summary run outside.
  - The checks of the body and of the film come first (400). So a bad request starts no profile.
  - A removal without a profile returns before `rebuildTaste`: the nil id would break its foreign key.
  - The 409 has `cookie: true` or `false`. The code `no_profile` is used for nothing else.
  - The same-origin rule is a small function of its own. The rule of Admin compares the whole origin, and a proxy that hides `https` would then stop every new visitor.
- **Tests that fail today:**
  - Every read of `/api/v1/`, and the picks for a mood, a text and a film, with no cookie, a tampered one, and the cookie of a deleted profile: 200, no `Set-Cookie`, no new row, no log line. Search and the release list give the films of a new visitor. Picks have `requestId: null` and the same five films as a new profile. `changed`: 404.
  - Every write in the same three cases: 409 with the right `cookie`, and no row in any table. Every removal: 200, "nothing removed", no row.
  - A delete runs between the check of the cookie and the write of `PATCH`, a mark, the onboarding marks and a series mark: 409, no row, never 200. The same moment for the log line of picks: 200, `requestId: null`, no log row without an owner.
  - A late database error in a mark leaves no half of it.
  - `DELETE /profile`: no `Set-Cookie`; log, marks and profile are gone in one step; the Admin delete uses the same function.
  - `POST /session`: no cookie, one row and a cookie; the same cookie again, same id and no `Set-Cookie`; a deleted id, a new id. Refused with no row: `cross-site`, `same-site`, a foreign `Origin` without `Sec-Fetch-Site`, a form content type. Passed: `same-origin` behind a proxy that hides `https`, and a command line.
  - The clean-up takes an empty profile not seen for a day. It keeps: one seen today, and one each with a mark, a series, a log line, an answer, a year, a name. It runs once in an hour.
  - A source check: outside tests, only `session.ts` and the Admin import insert into `profile`; only `POST /session` and "Use this profile" write the cookie.
- **Tests that stay green:** a valid cookie keeps the profile; `separation.test.ts` with no edit.
- **Accept:** `PASS` from the quiet gate; `git diff --stat main -- src/server/public src/engine src/db drizzle` is empty.
- **Next unit needs:** `POST /api/v1/session`, the field `cookie` of the 409, `requestId: null`, `newProfile`. Until U2 a new browser cannot save. The branch is not rolled out in between.

### U2. The browser: start once, repeat once, and say why

- **Goal:** R1, R2, R14, by KTD1, in the browser. PR A. Depends on U1.
- **Files:**
  - `src/components/api-client.ts` (`ensureProfile`, the test cookie, the one repeat, `saveFailure(err)`), `src/i18n/en.ts` (the text about the cookie; the empty states)
  - each place that saves: `save-queue.ts` and `useRatings.ts` (ratings on every screen), `useRowChanges.tsx` (My list, History, Search, series), `PickList.tsx` (list, "Not this", "Hide", Undo), `HiddenFilms.tsx`, `AboutYou.tsx` (answers and loved films)
  - `usePicks.ts`, `PickList.tsx` and `Tonight.tsx` for `requestId: null`; `src/components/admin/ProfilesTable.tsx` ("Use this profile" in the lock)
  - tests: new `src/components/__tests__/api-client-profile.test.ts`, the tests of `save-queue` and `usePicks`; new `e2e/profile-start.spec.ts`
- **Approach:**
  - All saves of the page share one promise while it runs. It ends in every case, also after an error, and the next 409 starts a new one. Where Web Locks exist, the call runs inside one lock for all tabs. In the lock it always asks the server, which answers with the profile of the present cookie.
  - The start has its own limit of 10 seconds. A caller that aborts leaves the wait and does not stop the start for the others. The limit of a caller covers its whole save.
  - `saveFailure(err)` gives the key of the text: `cookieBlocked`, else the present one. The save queue returns this key instead of always `failed`. `AboutYou` keeps its own two texts for the other failures.
  - "This page starts no more profiles" is a value in memory. A page that comes back from the browser's Back cache clears it.
  - With `requestId: null` the client leaves the field out of a mark, because the server takes a UUID or nothing. Tonight does not ask `/recommend/changed` and gives the reserved line back.
- **Tests that fail today:**
  - With a fake server: 8 parallel saves give one `POST /session` and 8 repeats. A second 409 with `cookie: true` gives the usual text, and the next save starts again. With `cookie: false`: the text about the cookie, and no second `POST /session`. No test cookie: no `POST /session` at all.
  - A network failure, a time limit, 500 and 503 of a save are not repeated. An aborted caller does not stop the start of the others. A failed start lets the next save try again.
  - For each place in the list above: a blocked cookie shows its text. A source check: `t.actions.failed` is used only by the helper.
  - A mark on a card with `requestId: null` sends no `requestId`.
  - Browser: AE1, AE2, AE9, AE10. Two pages of one new context save at the same moment: one profile, both marks. A `DELETE` whose answer is held back until the next profile exists: its marks are there after a reload. A tab left open over a delete saves into the new profile.
  - Browser, blocked cookies: once with a page script that makes `document.cookie` refuse, and once with an answer of `POST /session` that the test makes itself, without a cookie. Do not forward the real answer: the test tool would store its cookie.
- **Accept:** `PASS` from the quiet gate; `e2e/profile-start.spec.ts` passes alone in the browser of the project.
- **Next unit needs:** other browser specs that save through `page.request` before a profile exists fail until U3.

### U3. The secret file, the browser specs and the documents

- **Goal:** the last part of KTD1, and a green full gate for PR A. Depends on U2.
- **Files:**
  - `src/server/runtime.ts` (`cookieSecret`) and `runtime.test.ts`
  - new `e2e/profile-helpers.ts` with `startProfile(page)`, which calls `POST /api/v1/session`; the specs that write through `page.request` before the page has a profile, or that need a logged reason line: `tap-targets`, `seen`, `hidden-films`, `lists`, `about-you`, `trust`, `catalogue`, `first-paint`, `search`, `you`, `series`, `lighter`, `stats`, and `consumer-routes.ts`, `screens.capture.ts`
  - texts: README (a row for `POST /api/v1/session`; the 409; picks without a profile are not stored and have `requestId: null`; `DELETE` keeps the cookie; the clean-up; the exception of a restored backup; what a changed `COOKIE_SECRET` or a lost `data/secret` does), CHANGELOG "Unreleased", the "Open risk" paragraph of `.docs/solutions/developer-experience/wait-for-the-device-cookie-2026-12-24.md`
- **Approach:**
  - The secret: write a temporary file in the same folder with mode 0600, publish it with a hard link, remove the temporary file. "Already exists" means: read the winner. `COOKIE_SECRET` still wins over the file. The two callers do not change.
  - Remove the two waits that exist only for the cookie: `openYou()` in `hidden-films.spec.ts` and the first load of the "tuned by" test in `first-paint.spec.ts`.
- **Tests that fail today:**
  - A secret file that is empty or short: an error that names the file, and the file is unchanged.
  - Several processes ask for a missing file at once: all get the same value, and no temporary file stays.
- **Tests that stay green:** an existing valid file is returned and not touched. These tests run without `COOKIE_SECRET`. The browser servers set it, so browser specs prove nothing about the file.
- **Accept:** the full gate prints `PASS`; `git diff main -- src/db drizzle` is empty; the `curl` example of `/api/v1/recommend` in README works with no cookie.
- **Next unit needs:** the helper `startProfile`.

### U4. One age rule for every answer of the server

- **Goal:** R4, R5, R6, by KTD2. PR B.
- **Files:** `src/server/runtime.ts` (`admitted(rule)`), `src/server/api.ts`, `src/server/search.ts`, `src/server/recommend-service.ts`, `src/server/recommend-core.ts` (the type of `allowed`, which may answer "no limit", and an input that refuses series), `src/server/reactions.ts` (saved lines), `src/app/(pages)/page.tsx`, `src/app/(pages)/search/page.tsx`, `src/components/SearchResults.tsx` (the line), `src/i18n/en.ts`, CHANGELOG, README (the known limit "Search, title pages and History are not age-filtered"). Tests: `search.test.ts`, `api.test.ts`, `reactions.test.ts`, `birth-year-privacy.test.ts`, `runtime.test.ts`, `e2e/taste-age.spec.ts`.
- **Approach:**
  - One helper answers "the admitted set of this profile, or none". Every surface of the table calls it. No surface builds its own condition.
  - `queryPeople`, `personHit` and `personFilms` take the same `only` option as `queryIndex`. With `only`, filter the credits first, then rank, count and cut. Without it, the code path is the present one.
  - `knowsWord` gets the admitted set. For an adult it gets none, as now.
  - The title picker and `/?like=` read the profile through `readSession`.
  - Tonight passes `allowed` and the series input only for a profile under 18. The viewer comes from the profile that this same request reads, not from a second read.
  - The line uses the words the picks use: "Teen-safe titles only", "Child-safe titles only".
- **Tests:**
  - One table test runs every server surface of the evidence table for ages 10, 15 and 30 and for no year. It asserts that each named film is in the picks' set or was marked by the person. Fails today.
  - Ages 30 and none: answers, order and shape are deep-equal to those without the helper, and `admitted` is never called. With kids on, too.
  - Two people match, and the one with more credits has only refused films: the other shows. Fails today.
  - A person with one admitted film of three: the count and the spoken label say 1. A person with none: as an unknown id.
  - `/?like=` of a refused film gives the unknown-film note and does not name it. The answer equals the one for an id that does not exist.
  - A 15-year-old who types "like <refused film>", or the title of a series: "unclear", no picks, no title in the answer. A word that only refused films hold: "unclear". An adult gets the same answers as before. So does the public API.
  - A saved line that names an unmarked refused film is not in the lists of a 15-year-old, and is there for an adult. The same after the mark on the named film is removed.
  - An own rating of a refused film stays in the history, and can be deleted.
  - The cache holds at most 4 rules. A catalogue refresh clears it. A failed load is not kept.
  - The log, and the text sent to a language model when that option is on, hold neither the age nor the rule.
  - Browser: AE3 and AE4.
- **Accept:** `PASS` from the quiet gate; the ranking guard says picks identical; `git diff main -- src/engine src/server/candidates.ts` is empty; `src/server/public/` changes at most in tests; the pull request gives the time of the first and the tenth search, with and without a year, on the full catalogue.
- **Next unit needs:** nothing from the code. U5 is the browser half of the same rule.

### U5. The browser forgets what the new age or profile may not show

- **Goal:** R4 in the browser, by "What the browser remembers" of KTD2. PR B. Starts after the New releases screens are on `main`.
- **Files:** new `src/components/forget-visit.ts` (what to forget after a change of age, and after a change of profile); `src/components/AboutYou.tsx`, `src/components/Onboarding.tsx`, `src/components/ResetProfile.tsx`, `src/components/admin/ProfilesTable.tsx` (they call it); tests `tonight-session.test.ts`, a new test for `forget-visit.ts`, `e2e/taste-age.spec.ts`, `e2e/about-you.spec.ts`, and one Admin spec for the switch of the profile.
- **Approach:**
  - After a save whose year differs from the year the form opened with: `keepRequest(null)`, `forgetSearches()`, and `router.refresh()` for the kept pages. The ratings changed on Taste stay, because they are the person's own marks.
  - After Admin "use profile" for this browser, and after "Reset profile": all of it, with the films shown and the visits of New releases.
  - Check with the Back test that `router.refresh()` drops the kept pages. If it does not, open the next page with a full load.
  - Taste: a failed reload after a save shows the existing error state with "Try again", and none of the old films. This holds for everyone. It is an error screen, not an answer, so R5 stands.
- **Tests that fail today:**
  - Browser: AE7, with Back.
  - Browser: the reload after a saved year fails. No film shows, the error does, and "Try again" brings the films of the new age.
  - Browser: Admin puts the browser on another profile. Tonight and Search start with nothing of the first one.
- **Tests that stay green:** a save that does not change the year keeps the last request and the recent searches.
- **Accept:** the full gate prints `PASS`; the ranking guard says picks identical.
- **Next unit needs:** nothing.

### U6. Undo, layout shift and the Admin ring

- **Goal:** R7, R8, R9, by KTD3 to KTD5. PR C.
- **Files:** `src/components/useRatings.ts`, `src/components/SearchResults.tsx`, `src/components/Stats.tsx`, `src/components/TonightFilters.tsx`, `src/styles/screens.css`, `src/styles/admin.css`, CHANGELOG. Tests: `stats-format.test.ts`, `tonight-filters.test.ts`, `e2e/search.spec.ts`, `e2e/first-paint.spec.ts`, `e2e/admin-overview.spec.ts`.
- **Approach:**
  - Undo: the row tells `useRatings` that a list mark hid the old rating. Undo then saves the rating, waits, and saves the list mark. When the second save fails, the existing error shows with its retry.
  - Stats: first record the source nodes of the shift at 1440 px. Then add the keys and the summary block of the skeleton. The loading words keep their place in the reading order, but take no room above the tiles.
  - Tonight: the visible text and a hidden copy of the longest label share one grid cell. The copy is hidden from screen readers and holds no test id.
  - Admin tabs: 6 px of padding with an equal negative margin, so the line under the tabs does not move.
- **Tests:**
  - Browser: AE6, read back from `/api/v1/profile/lists`. Fails today.
  - Browser: Undo with no old rating, as today.
  - Browser, 390 and 1440 px, with a filled profile and a held answer: the shift inside `main` on `/stats` is 0; the tiles keep their top within 1 px at 1440 px. Fails today at 1440 px.
  - Browser, 390 and 1440 px, for a stored company of each kind: the shift is 0, and the left edge of `#filters-toggle` is the same before and after the profile. Fails today.
  - Each shift check has a step that moves a node and expects a shift above 0. See `.docs/solutions/developer-experience/prove-a-layout-shift-check-can-fail-2026-12-24.md`.
  - Browser: for each focused Admin tab, its box plus 6 px lies inside the scroll box, at 390 and 1440 px. Fails today.
- **Accept:** `PASS` from the quiet gate; the changed specs pass alone; pictures of Tonight and Stats before and after at 390 and 1440 px are in the pull request.
- **Next unit needs:** nothing.

### U7. Checks that can fail, the Admin job button, and the housekeeping

- **Goal:** R10, R11, R13, and items 8, 9 and 10. PR C. Depends on U6 (`e2e/first-paint.spec.ts`).
- **Files:** `src/components/admin/job-format.ts`, `src/components/admin/JobsPanel.tsx`, `src/server/admin/__tests__/job-kinds.test.ts`, `e2e/admin-jobs.spec.ts`, `e2e/first-paint.spec.ts`, `e2e/design-rules.spec.ts`, `e2e/header-fit.spec.ts`, `e2e/catalogue.spec.ts`, `.gitignore`, CHANGELOG, `.github/dependabot.yml`, README (known limits: country and language are not stored).
- **Approach:**
  - Theme: store `light`. A script that starts before the page records `data-theme` when `<body>` gets its first child. Expect `light`. A second step serves the same page with the theme script moved to the end of the body, and expects `dark`. That step proves that the check can fail.
  - Ring: read the expected colour from the tokens on `:root`. Allow the night accent only inside the areas that `layout.css` names. Then set a wrong ring on one control in the test and expect a fault.
  - Header: the exact height, 66 px and 90 px. Measure both first. If a width gives another value, find out why before the number changes.
  - Card: bring the Totoro card into view with the helper of `pick-helpers.ts`, expect it visible, then check its text.
  - Job button: one function in `job-format.ts` builds the parameters of a start. It sends `backupFirst` only when the job changes the catalogue. The answer of `/jobs` already says so (`changesCatalog`), and the job runner reads the field only then. Rejected: letting the job accept a field it ignores.
  - `.gitignore`: one line for `public/tmdb-logo.svg` under the local data.
  - Dependabot: ignore major updates of `typescript` and `secretlint`, each with its reason, in the style of the PGlite entries.
- **Tests:**
  - The four specs above. Each tightened check is shown to fail once on its fault, and the pull request says how. The configuration lines need no test.
  - Unit: for every registered job that has a button, with the switch on and off, the built parameters pass the schema of that job. A job with no card is named in the test. Fails today for `new-releases-refresh`.
  - Browser: AE8. The test answers the start request itself after it has read the body, so no job runs on the network. Fails today: the body holds `backupFirst`.
- **Accept:** `git check-ignore public/tmdb-logo.svg` prints the path; the full gate prints `PASS`; the ranking guard says picks identical.

---

## Verification Contract

- **Each unit:** `bash scripts/gate.sh` prints `PASS`. The specs that the unit changed run once, alone.
- **U4, U5 and the end:** the ranking guard, `npx tsx src/eval/arms.ts --guard E --dir <copy of the frozen catalogue> --checksum-apart`, says that the picks and the top 20 with scores are identical.
- **Separation:** `separation.test.ts` passes with no edit. The public API loads no module of the session.
- **Stored data:** `git diff main -- src/db drizzle` is empty.
- **End of each pull request:** one full gate, `bash scripts/gate.sh --full`, prints `PASS`. A failed spec runs once more, alone, and is then reported.
- **Review:** one review with fixes for each pull request. PR A changes who a request belongs to, and PR B what a child can see. Their reviews try to break the two claims.

## Definition of Done

- R1 to R14 hold, each with a test that failed before its fix. The configuration lines are the exception.
- Every reported item is fixed, dropped with evidence, or recorded as out of scope.
- Three pull requests are open, green and reviewed.
- The lesson on the device cookie no longer lists the race as open. It names the residual case of KTD1.

## Rollout and Rollback

After the merge. The three can roll out together or one by one, in their order.

1. Note the answer of `GET /api/v1/health`: the film count, the series count and the catalogue version. Note in Admin how many marks each profile has.
2. Stop the server with its own stop action. Copy its data folder, with `data/secret`, while it is stopped.
3. Move the live folder to the new `main`. Run `npm ci`, `npm run build`, start.
4. Check that the health answer has the same three values.
5. Check from a command line. `GET /api/v1/profile` with no cookie: an empty profile and no `Set-Cookie`. `POST /api/v1/recommend` with no cookie: five films and `requestId: null`. `POST /api/v1/session` with a JSON body: a cookie. `GET /api/v1/profile` with that cookie: no `Set-Cookie`. Then `DELETE /api/v1/profile` with the same cookie, which removes the profile of this check. Each profile with marks is in Admin, with the marks of step 1. Profiles that hold nothing and were not seen for a day are gone: that is the clean-up.
6. `data/secret` is the same file as in the copy. Do not change it or `COOKIE_SECRET` in a rollout: every browser would lose the way to its profile, and the rows would stay with no owner.
7. Open the app in the browser that holds the profile. Its marks must be there. If they are not, stop the server and roll back. The new version never replaces a valid cookie on a read, so a look does no harm.

**Rollback:** stop, move the folder to the earlier commit, `npm ci`, build, start. There is no migration, so the data folder stays. The earlier version starts a new profile for a browser whose cookie holds a deleted id, as it does today. The cookies stay valid: their format does not change.

## Owner Steps

None is needed. Two are optional:

- Look at the before and after pictures of Tonight in PR C. The gap after "Solo" is slightly wider. Without an answer, KTD5 stands.
- Decide later whether the Node floor goes to 22.18. Without it, `secretlint` stays at 14.

Pull request 43 is closed after U7 is merged.

## Risks and Decisions

| Risk or question | Decision |
|---|---|
| Two tabs of a new browser without Web Locks | Accepted, with the exact width and loss in KTD1. A guard on the server would need tracking |
| A page writes past `api-client.ts` and gets a 409 | The source is searched in U2. The person sees an error, and no row starts |
| A program of a third person posts to `/api/v1/recommend` with no cookie | It gets five films as before, with `requestId: null`. A mark without a cookie now gets 409, and the message names `POST /api/v1/session`. The public API for other programs does not change |
| A film saved from the picks before the first save has no reason line in My list | Accepted. The same is true today for a film saved from Search. All later picks are logged |
| A person shares the computer, deletes the profile, and the operator restores an old backup | The browser opens the restored profile again. README tells the operator to delete it again after a restore |
| Back cache, Web Locks and cookies differ between browsers | The browser specs run in one browser. Safari in private mode is not tested. The fallback there is the residual case or the text about the cookie, never a silent loop |
| Cookies blocked: marks do not work | They do not work today either, but in silence. The page now says why |
| `last_seen_at` of a person who only reads | As today for a stored profile |
| A child finds no series and does not know why | The constant line says that titles are limited. Age data for series would be its own plan |
| A child guesses a hidden film from "nothing found" | Accepted. The line is the same on every search, so it does not confirm the guess |
| A child removes the year of birth | As today. The rule protects from accidents. It is not a lock |
| The admitted sets cost memory and time | At most 4 sets are kept. U4 measures the first and the later search. A search of an adult loads no set |
| Films without tags or without a vector | The picks and `admittedIds` join the same tables, so both leave out a film with no vector. Such a film is not in the search of a person under 18. An untagged film with a vector passes both or fails both |
| A saved line is missing for a person under 18 | Accepted. The film stays; only the sentence is gone |
| Undo makes two saves, and the second can fail | The rating is then right and the list mark is missing. The error says so, and its retry repeats both |
| "Saved" on the list page rates with no old rating, so Undo there deletes a hidden older one | Noted, not fixed: the film stays on the list, and the page does not know the old rating |
| The cause of the Stats shift is read from the code, not measured | U6 measures the source nodes first. KTD4 fixes both causes, so the plan holds in either case |

## Independent recheck and decision

An independent recheck of KTD1 and KTD2 returned: KTD1 redesign, KTD2 start after edits. Each finding was then checked in the source. "Moot" means: true for the earlier KTD1, and without effect on the present one.

| # | Finding | Checked in | Result | Edit |
|---|---|---|---|---|
| 1.1 | A two-tab race loses a saved mark | `session.ts` 55-62 | Confirmed | KTD1 is new. The residual case is stated (width corrected in 3.4) |
| 1.2 | An Admin visit or a prefetched page skips the cookie | `SiteHeader.tsx`, `layout.tsx` 54 | Confirmed, moot | Pages carry no cookie |
| 1.3 | A full prefetch has no prefetch header, and the framework strips its headers before a proxy | Next.js 16.5.3, `segment-cache/cache.js` 1735-1761, `web/adapter.js` 145-160 | Confirmed, moot | No proxy |
| 1.4 | A static answer stays publicly cacheable | Next.js, `cache-control.js`: `s-maxage` for a prerendered page | Confirmed, moot | No proxy |
| 1.5 | The browser tests set `COOKIE_SECRET` and cannot prove the file | `playwright.config.ts` 30-39 | Confirmed | U3 tests the file in unit tests. Rollout step 6 |
| 1.6 | A reader can see a half-written secret | `runtime.ts` 163-169 | Confirmed | U3: publish a complete file, refuse a short one |
| 1.7 | Insert by id brings a deleted profile back | `api.ts` 312-318, `admin/profiles.ts` 78-91 | Confirmed | No insert by id. A deleted id gets 409 |
| 1.8 | Self-delete is not one transaction | `api.ts` 315-317; the log keeps its row when the profile goes | Confirmed | U1: one shared transaction |
| 1.9 | The signature proves an id, not a device, and limits nothing | `session.ts` 6-23 | Confirmed, true today too | No limit. A clean-up, see 3.11 |
| 1.10 | A changed secret cuts off every profile and leaves the rows | `runtime.ts` 163, `admin/http.ts` 56 | Confirmed | README and rollout step 6 |
| 1.11 | The separation tests do not prove a proxy matcher | `separation.test.ts` | Confirmed, moot | No proxy. The new route is outside the public API |
| 1.12 | README and the delete answer would disagree; opening a page starts a row | README API table, `Stats.tsx` 26-30 | Confirmed | Reads start no row. The delete no longer clears the cookie, see 3.1 |
| 2.1 | A saved explanation can name an unmarked, refused film | `reactions.ts` 143-153, `reason-line.ts` 95-101 | Confirmed | U4: such a line is not returned under 18 |
| 2.2 | The check of allowed ids ignores series | `recommend-core.ts` 181-183, 246 | Confirmed | U4: an input that only the app sets |
| 2.3 | A failed reload brings the old films back | `Onboarding.tsx` 213-227 | Confirmed | U5: the error state, no films |
| 2.4 | The last request survives a change of age | `tonight-session.ts` 41 | Confirmed | U5 |
| 2.5 | Recent searches survive a change of age or profile | `recent-searches.ts`; only "Reset profile" clears them | Confirmed | U5 |
| 2.6 | Refused credits decide which two people show | `search.ts` 228-255 | Confirmed | U4: filter, then rank and cut |
| 2.7 | The word check reads all films | `recommend-service.ts` 147 | Confirmed | U4 passes the set |
| 2.8 | A rule for minors only misses With kids | `engine/filters.ts` 88-99 | Confirmed as a gap | Decided in KTD2: under 18 the rule of the request; adults as today |
| 2.9 | The picks permit untagged films that `admittedIds` leaves out for a missing vector | `candidates.ts` 119-158, 216-218 | **Rejected as a difference.** Both read from the same join with the vectors and use the same condition, so a film with no vector is no pick either | The effect on search is in the risks. The app does not pass `untaggedBefore` |
| 2.10 | 18 sets by age, not two | `engine/age.ts` 14-26 | Confirmed | A cache of 4, and a measurement |
| 2.11 | Missing surfaces: saved explanations, recent searches, restored requests, series notices, spoken counts | See the surface table | Confirmed | In the table, U4 and U5 |
| 2.12 | Missing surfaces: changed ids, errors of a mark, Undo messages, fixed examples, article text | See the surface table | Added to the table. **Rejected as a leak:** ids with a count, the id that was sent, the film just acted on, words that are the same for everyone, and text of an admitted film | None. R4 now says what it covers |
| 2.13 | Measure cold and warm search; test refused against absent titles, stale navigation, removed marks, failed reloads, refresh | Request, not a defect | Accepted | Tests of U4 and U5 |

**Second round, only on the new KTD1.** The answer was: start after edits.

| # | Finding | Checked in | Result | Edit |
|---|---|---|---|---|
| 3.1 | A late answer of the delete clears a newer cookie | `api.ts` 312-318 always answers with `clearCookieHeader()` | Confirmed | The delete does not touch the cookie. U1, and a held answer in U2 |
| 3.2 | `PATCH` can report success for a deleted profile | `api.ts` 343: the count of rows is not read | Confirmed; the marks have the same gap | KTD1 point 5: every write locks the profile first |
| 3.3 | A second 409 is not always a blocked cookie | KTD1, point 4 of the earlier text | Confirmed | The field `cookie`, and the table in KTD1 |
| 3.4 | Without Web Locks the loss has no stated limit | KTD1, residual case of the earlier text | Confirmed: "one per film, in that first second" was too narrow | Restated: how long, what, who |
| 3.5 | A link with a film starts a profile without an action | `page.tsx` 6-10; `Tonight.tsx` 77 asks on load, also for the kept request | Confirmed | Picks never start a profile. KTD1 point 3, AE9 |
| 3.6 | A removal for nobody breaks a foreign key | `reactions.ts` 47-53, 66-68 | Confirmed | KTD1 point 4. U1 |
| 3.7 | The places that save drop the reason | `save-queue.ts` 32, `AboutYou.tsx` 95 and 103, `HiddenFilms.tsx` 88, `useRowChanges.tsx` 43, `PickList.tsx` 186, 199, 223 | Confirmed, and more places than named | U2 lists them all, with a source check. R14, AE10 |
| 3.8 | Picks for nobody need a contract | `recommend-service.ts` 84, 173-190; `usePicks.ts` 16, 74 | Confirmed. Also: a mark with `requestId: null` would be refused, `reactions.ts` 36 | `requestId: null`, no log, no `changed`, no field in the mark |
| 3.9 | A returning person reads that nothing was saved | `ProfileLists.tsx` 83-89, `en.ts` 335 | Confirmed | The text is true for both cases. U2 |
| 3.10 | JSON only is a weak border | `admin/http.ts` 85-91 | Confirmed. The danger is real: `SameSite=Lax` makes a foreign post look new | A same-origin rule of its own. U1 |
| 3.11 | Rows without a limit or a clean-up | `session.ts` 61 | Confirmed | A clean-up. A limit is rejected, with the reason in KTD1 |
| 3.12 | `navigator.cookieEnabled` proves nothing | Plan text | Confirmed | A test cookie, and one start for each load |
| 3.13 | Only a 409 before any effect may be repeated | `reactions.ts` 60-62: two statements, no transaction | Confirmed | KTD1 points 5 and 6. U1 and U2 |
| 3.14 | A restored backup brings a deleted id back | `admin/backups.ts` 172-198 | Confirmed | R3, KTD1, README |
| 3.15 | All session calls are in one file; the Admin import is the only other insert | `api.ts`, `admin/marks-io.ts` 79 | Confirmed (15 calls, not 14) | The source check of U1 |
| 3.16 | Search and the release lists must keep their films without a profile | `search/page.tsx` 17-23, `releases.ts` 68-84 | Confirmed; "empty" was the wrong word | KTD1 point 2. U1 tests it |
| 3.17 | No save goes past the shared client | `AboutYou.tsx`, `mcp/api-client.ts`, `public/sw.js` | Confirmed | None |
| 3.18 | Safari, the Back cache, Web Locks timing: not known | Not answered by the source | Open | Browser tests in U2 for the browser of the project. The rest is in the risks |

**Decision.** KTD1 is replaced, not repaired. The recheck's own proposal guards only the client, so the server rule was added and the first request on each page was dropped. The second round changed three things in it: picks no longer start a profile, each write locks its profile, and the delete leaves the cookie alone. KTD2 stands with the edits above. Still unknown until U4 and U5 run: the time of the first search with a rule on the full catalogue, and whether `router.refresh()` drops every kept page. Both have a test and a fallback.

## Deviations

| Unit | The plan says | What was built | Reason |
| --- | --- | --- | --- |
| U1 | `recommend-service.ts` takes `profileId` or `null` | It takes the nil id `NO_PROFILE` | One code path. The lock finds no row, so nothing is logged and `requestId` is `null` |
| U1 | `POST /session` gives the id of the profile | It answers `{ started: true }` or `{ started: false }` | The cookie is `HttpOnly` and no page needs the id |
| U1 | The list of files | Also `series.ts` (the check of the title runs before the transaction), `admin/http.ts` (one rule for the own host), the lock order of "Reset marks" in `admin/profiles.ts`, and the type of `requestId` in `usePicks.ts` and `PickList.tsx` | A query outside the transaction would wait for ever; a second lock order could end in a deadlock on Postgres |
| U2 | `startProfile` in `e2e/profile-helpers.ts` comes with U3 | It comes with U2 | Four specs of U2 count requests or wait for one, and the refused first save is one more |
| U2 | The console of the first screens stays empty | The first save of a new browser leaves one line about the 409 in the console, and `e2e/no-keys.spec.ts` allows exactly one | The browser writes it for every refused request; the page cannot stop it |
| U2 | Not stated | A film saved from picks made before the profile existed has no reason line on My list | Those picks are not stored, so there is no reason to copy |
| U2 | The list of files | Also `.about-status` in `screens.css` | The longer text moved "Continue" to a line of its own on a wide screen |
| U3 | The list of specs | Also `film-images` and `new-releases`; `first-paint` and `lighter` no longer wait for the cookie. `admin-profiles`, `tap-targets` and `you` have no edit of their own | The first two also write before a profile exists. The last three pass with the shared helpers |
| U3 | Not stated | A secret file shorter than 32 characters stops the start with an error that names the file. The file is published with a hard link, without a fallback | A silent new secret would lock out every profile. A data folder on a file system without hard links needs `COOKIE_SECRET` |
| Review | A save never brings back a deleted profile | Known limit: "Try again" on another save, pressed after a reset was confirmed and before the server has it, saves into the old profile and goes with it (`ResetProfile.tsx`) | The save and the reset cross in one request. No small rule in the browser closes it |
| Review | A save never brings back a deleted profile | Known limit: when `localStorage` is full, the mark of the reset is not stored, and a late save can start one more profile (`visitor.ts`) | It needs a second channel between the tabs |
| Review | A blocked cookie starts at most one profile per page | Known limit: when only the cookie of the server is refused, a save sent between the first start and its repeat starts a second empty profile (`api-client.ts`) | A rule that stops it would also refuse a page whose cookies were cleared. The clean-up removes an empty profile after a day |
| U4 | The list of files | Also the new `lookup-rule.ts` (the one helper) and its table test `age-lookups.test.ts`; `session.ts`, where `signedProfileId` also takes the headers of a page; `search-honesty.test.ts` | One place decides, and both pages read the cookie the same way |
| U4 | `/?like=` reads the profile through `readSession` | It reads the signed cookie, as the Search page did | The answer is the same, and a page render writes nothing |
| U4 | The line is new on Search | It takes the place of "All ages and ratings shown." | That sentence is false under 18, and one line is enough |
| U4 | The title of a series, typed by a 15-year-old, gives "unclear" | "like <series>" always does. A bare title is read as ordinary words, as for an adult: "unclear" on the fixture catalogue, and picks by meaning when the words are known. No answer names the series | The parser reads a bare title that way for everybody, and the public API uses the same parser |
| U4 | Not stated | A seed that the person took back (`drop`) is checked too, and `themeCounts` uses the same small cache as `admitted` | The text still names the film; two copies of the cache would differ in how they treat a failed load |
| U5 | Not in the table of surfaces | `/api/v1/film-images/{filmId}/…` answers 404 for a film that the rule refuses to the profile, before it asks the host or reads the disk. Without a profile it answers as before | The picture of a refused film is a lookup too. The answer was private to one browser already |
| U5 | The image test of PR A stays as it is | Its child of 8 moved to a test of its own, which expects 404. The deleted profile, the forged cookie and no cookie stay | It expected 200 for a film the child is refused, the opposite of the row above |
| U5 | `AboutYou.tsx` calls `forget-visit.ts`, then `router.refresh()` | It calls it as soon as the year is stored, and the page then loads in full (`fresh-page.ts`), also when a film after the year fails or no clear answer comes | A refresh keeps the memory of the page, and each screen had to forget its own part |
| U5 | The list of files | The Admin switch and "Reset profile" also ask About you again | A fresh profile is a new person |
| Review of PR B | `forget-visit.ts` forgets in the page that saved the year | One rule: a change of the year or of the profile, and a restore, end with a full page load. A mark in `localStorage` brings it to the other open tabs. The load waits up to ten seconds for the saves on their way. Under an age rule Search drops words of its address that find nothing | Each tab could name a film of the old year after the change. The known limits are in the README |
| Review of PR B | Not in the table of surfaces | The picks that Tonight offers after Taste changes a rating follow the age rule too | They come from stored rankings, which can be older than the year |
| Review of PR B | Not stated | The first lookup under an age rule after a server start takes about 0.8 s and is not prepared at the start | The database runs one query at a time, so a load ahead only moves the wait to the next request |
| Review of PR B | R4 | Known limits: a year that is typed and not saved does not limit the film search of the form; while a catalogue job runs, lookups use the films admitted before it | The first needs a new parameter of the title search, the second a load after each step of a job |
| U6 | Undo: the row tells `useRatings` that a list mark hid the old rating | It tells of any list mark that the new rating took away, so a film without an old rating goes back on the list too | The film was on the list before the tap |
| U6 | Stats: keys and a summary block | Also one margin for the numbers in both states | The browser gives a `dl` a margin of its own and the skeleton none: 16 px |
| U6 | Admin tabs: 6 px of padding | Also a scroll of the focused tab into view | A tab that shows in part does not scroll by itself, so its ring stayed cut on a phone |
| U6 | The list of files | Also, each with its own check: the Admin job button (from U7), the shade of the start screen over 1440 px, the line that offers the limits, the shade of the rows on Taste, text at 200%, the row of films at 320x568, the order on New releases (`cards.css`, `layout.css`, `ReleaseList.tsx`, `JobsPanel.tsx`, `job-format.ts`) | Defects of a screen found after the plan was written |
| U6 | Tonight shifts when the profile limits load | The line of the limits was one cause. The other is the first-visit line, which leaves when a browser that has a profile but no stored summary gets its answer; it stays so | Only a browser whose storage was cleared apart from its cookies sees it. The check of the credit now makes a first visit, as a returning browser did |
| U7 | The Admin job button | Done in U6 | It is a defect of a screen |
| U7 | `.gitignore` gets the logo | Nothing to change | The line is there already |
| U7 | The list of files | Also the bounds of `art.spec.ts`, `search.test.ts`, `film-images.spec.ts` and `backups.test.ts` | They failed under load. The two speed bounds now count a fixed piece of the same work, not milliseconds |
| U7 | Not stated | Two defects of New releases: the shelf for a typed "kids" request before its first picks (`kids-words.ts` holds the words for the parser and the page), and the strip closed under "With kids" that came back (`visits.ts`) | Found in the review of the shelf |
| U7 | Not stated | A title such as "The Addams Family" shows the kids' shelf until its answer comes | The page reads only the words; the parser on the server knows the titles |
