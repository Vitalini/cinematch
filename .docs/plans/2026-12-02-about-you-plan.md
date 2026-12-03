---
title: About You Screen - Plan
type: feat
date: 2026-12-02
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# About You Screen - Plan

## Goal Capsule

- **Objective:** a new viewer tells CineMatch about themselves in under 40 seconds on one optional screen, and every answer visibly shapes what they get: their first films to rate, their bare-mood picks, the genres they never see and a one-sentence starting point they can edit. A viewer who answers nothing gets exactly what they get today.
- **Means:** questions 2-6 are one validated `about` value on the profile row (KTD1); the engine reads them as an optional `stated` field (KTD5); never-genres and the intensity ceiling are hard filters with an SQL mirror (KTD6, KTD7); loved genres, eras and watch company are small score terms on implicit requests that fade with ratings (KTD8, KTD9); loved films are ordinary "Loved it" ratings (R7).
- **Authority:** the director decisions A1-A10 (`.docs/todo.md`, section "Director decisions of 2026-12-02") win on product behaviour, except where "Deviations from the decisions" says otherwise; the Requirements restate them as testable rules; the KTDs win on mechanism. Fixed and not touched: the golden sets under `eval/golden/`, the age weights and rules of `src/engine/age.ts`, `tasteWeight` and `EXCLUDING` in `src/server/profile.ts`, the optional LLM modules (except the one parser line in U3).
- **Execution profile:** one pull request on branch `feat/about-you` (A10). Twelve units in the order below. U1-U6 are Opus part A, U7-U8 Opus part B, U9-U12 OpenClaw (mechanical). Each unit ends with `bash scripts/gate.sh` printing `PASS` and one checkpoint commit `feat(about): U<n> <title>`. A resumed run reads `git log --oneline origin/main..` and starts at the first unit with no commit. Browser specs are written in U10 and run once in U11. One review with fixes (Opus) after U12. Nobody merges; the owner merges.
- **Stop conditions:** stop and report if either identity snapshot (R25) fails at any unit; if a golden P@5 moves from 0.642 / 0.560 / 0.433 with empty answers; if any answer value appears in local storage, a cookie, `recommendation_log`, a marks export, an LLM payload, a server log line or an admin response; if eval property A1, A5 or A9 fails at any weight; if A4 fails at both tuning bounds.

---

## Product Contract

### Summary

A fresh profile opens `/onboarding` on one scrolling "About you" screen with seven optional questions: year of birth, who they watch with, genres they love, genres they never want, eras, how intense a film may get, and up to three films they already love. Continue saves what was answered; Skip saves nothing. The engine uses every answer: never-genres leave the picks, the intensity ceiling and the stated priors act on bare-mood requests, and an explicit request always wins. The Taste screen starts from the loved genres and eras and shows a one-sentence starting point with an Edit link; Stats shows the same sentence.

### Problem Frame

The first thing a new viewer sees is a lone "Your year of birth" field. It asks for personal data before the app has shown any value, and it collects only one fact. The owner wants a get-acquainted step instead: a few taps that tell the app what the person likes and avoids, so that the first picks and the first films to rate already fit. Today a viewer who hates horror still gets horror on "Scary" and in the Taste grid, and a viewer who loves comedies gets nothing from saying so until they have rated many films.

### Director decisions (A1-A10, owner decisions already taken)

Source: `.docs/todo.md`, section "Director decisions of 2026-12-02: "About you" screen (owner request)". Restated in one line each; the Requirements below make them testable.

- A1. First step of `/onboarding` for a fresh profile: one scrolling "About you" screen replacing the lone year step; every question optional; sticky Continue (never disabled) and Skip; chips and one-tap controls except the film search; under 40 seconds. Governs R1-R3.
- A2. Seven questions in a fixed order (year, watch with, loved genres ≤ 5, never genres, eras, intensity, up to three loved films). Governs R4-R7.
- A3. Questions 2-6 on the profile row (migration 0005, validated shape) with the year-of-birth privacy rules; reset deletes it; `PATCH /api/v1/profile` carries it. Governs R8-R11.
- A4. Engine: stated priors on requests without topic words, fading with ratings, stated eras replacing the age era; never genres removed unless named; intensity ceiling with a genre fallback; watch company as a small lean ("Kids" is not the hard filter); the under-13 rule always holds; empty answers byte-identical. Governs R12-R20, R25.
- A5. Taste screen: first films from loved genres and eras, never from never-genres, suitable for the age; loved themes first in the chip row. Governs R21-R22.
- A6. A fixed-template one-sentence summary at the top of Taste and in Stats with an Edit link to the same form. Governs R23.
- A7. A stated reason line only when the stated term decided the pick. Governs R19.
- A8. `npm run eval:about` with fixed properties and one gate line; golden sets unchanged with empty answers. Governs R26-R27.
- A9. Existing profiles: no forced screen; the summary block invites them. Governs R24.
- A10. One large PR; Opus for plan, engine, API, screen and review; OpenClaw for Stats block, browser specs, docs, screenshots and the full run. Governs the Goal Capsule execution profile.

### Deviations from the decisions

- D1. **A seed film lifts its own genres from the never list (A4).** A request "like X", or a Similar tap on a card, keeps films of a never genre that X itself has. Reason: A4 says an explicit request always wins; a seed request is explicit (content focus), and without the lift a Similar tap on a never-genre film found in search returns no film from its own neighbourhood.
- D2. **A film that has a genre the request names stays, even when it also has a never genre (A4).** "A horror film" for a viewer who never wants thrillers keeps horror-thrillers. Reason, measured on the 12,000-film copy: 540 of 1,399 horror films (39%) also carry `thriller`, and 1,066 (76%) carry another genre theme, so a per-genre lift alone would cut a named genre's films by a third or more.

No other deviation. Intensity data covers every film (see Measured facts), so A4's ceiling and its genre fallback are built as decided.

### Requirements

**The screen**
- R1. A fresh profile opening `/onboarding` sees "About you" first. "Fresh" means: no stored answers, no year of birth, and the browser flag `cinematch.ageAsked` is absent (the flag the year step already set, so a profile that skipped or answered the year step is not asked again).
- R2. Every question is optional. The sticky bar holds Continue and Skip in first-step mode, Save and Cancel in edit mode; Continue and Save are never disabled for missing answers. Continue saves the answered questions and sets the flag; Skip saves nothing and sets the flag; both lead to the Taste grid.
- R3. All controls except the film search and the year are chips or one-tap radios; at 390 px the screen has no sideways scroll and every control is at least 44 px tall.

**Questions** (in this order)
- R4. Year of birth: the existing field and rules (1900 to the current UTC year, four digits); an emptied field in edit mode removes the year.
- R5. Watch with: Alone, Partner, Kids, Friends; any number.
- R6. Genres: "love" takes up to 5 of the 11 genre themes (`action`, `comedy`, `drama`, `science_fiction`, `horror`, `thriller`, `romance`, `animation`, `documentary`, `crime`, `fantasy`); "never" takes any number of the same list; a genre cannot be in both lists. Eras: Classics (before 1970), 1970s-80s, 1990s-2000s, 2010s-now; any number. Intensity: Gentle, Some tension, Anything; one.
- R7. Up to three films found with the existing title search; each is saved as a normal "Loved it" rating (`POST /api/v1/reactions`, kind `love`) when the form is saved. No new storage.

**Storage and privacy**
- R8. Questions 2-6 are stored only in `profile.about` (KTD1). The year stays in `profile.birth_year`.
- R9. The answers never reach local storage, session storage, cookies, `recommendation_log`, the marks export, an LLM payload or a server log. They reach the browser only in `GET /api/v1/profile` and `GET /api/v1/onboarding`, and indirectly in the recommend response's reason lines and understood chips (R19, R20).
- R10. The admin Profiles list shows only whether the block is filled. An admin backup download contains it (it copies the database); the README "Limitations" says so.
- R11. Deleting the profile (History "Reset profile") removes the answers with the row; admin reset sets them to null.

**Engine**
- R12. An answer acts only through the rules of the table "Where each answer enters" (KTD5-KTD10). With no stored answers the engine input has no `stated` field and every pick, score, component and reason is identical to today (R25).
- R13. Never genres leave the picks of every request, subject to the lifts in KTD6 (named in the text, D1, D2).
- R14. The intensity ceiling filters implicit requests only (KTD7). Gentle keeps intensity 1-2 of 5; Some tension keeps 1-4; Anything sets no ceiling. A film without a mood row is judged by genre.
- R15. Loved genres and stated eras add a score term on implicit requests only, strongest at zero ratings and fading as ratings arrive (KTD8).
- R16. Stated eras replace the age-derived era term; the under-13 kids-mood and family terms stay (KTD8).
- R17. Watch company adds a small lean on implicit requests whose request company is the default `solo` (KTD9). "Kids" is a soft family lean and never turns on the kids filter.
- R18. The under-13 hard filter, which follows the viewer's own year of birth, holds for every request whatever the answers.
- R19. A pick gets "You said you love <genre>" or "You said you like <era>" only when the ranking without that stated term leaves it out (KTD10). These lines are never sent to the LLM, and a pick led by one is never reworded.
- R20. The understood chips show "Without <genres>" when never genres apply to the request, and "Gentle only" or "Some tension at most" when the ceiling applies. Neither chip can be removed.

**Taste and summary**
- R21. With loved genres or eras, the Taste grid's first films come from them (KTD11); never-genre films appear in no Taste list or pack, except films the viewer has already rated; every film passes the viewer's age rule.
- R22. The theme chip row puts loved genre themes first (in the viewer's order), then the themes of the liked eras, then the rest; never-genre themes are not offered.
- R23. A one-sentence starting point built by the fixed template of KTD13 shows at the top of the Taste screen and on Stats, with "Edit" opening the same form in edit mode. The sentence never contains the year of birth.
- R24. A profile with no stored answers sees, in the same place, the invitation "Tell us about you", which opens the form in edit mode. No screen is forced on it.

**Identity and evaluation**
- R25. With no stored answers the ranking is byte-identical: the existing `no-viewer-snapshot.json` stays unchanged, and a new `no-about-snapshot.json`, captured before any engine change, keeps passing (KTD14).
- R26. `npm run eval:about` checks the fixed properties A1-A9 of KTD15, prints one table and one gate line, and its blocking properties join the eval step of `bash scripts/gate.sh --full`.
- R27. The golden sets stay at main 0.642, relevance 0.560 and mood 0.433 with empty answers.

**Constraints**
- R28. No new dependency; no network at request time; no LLM in this feature. All English copy in `src/i18n/en.ts`. Both themes. No layout jump at first paint (the step renders in the existing loading slot). The home page stays static.

### Scope Boundaries

- The answers are recommendation inputs, not a parental control: search, title pages, History and My list are not filtered by never-genres or the ceiling.
- The intensity ceiling and the watch-company lean do not touch the Taste grid; it follows loved genres, eras, never-genres and the age rule only (R21).
- In edit mode, question 7 adds new loved films; earlier ones are ordinary ratings, changed on Taste or History.
- The Tonight company radio keeps its `solo` default; the stated "Kids" answer does not preselect "With kids".

#### Considered and not built

- **Loved "Documentary" letting documentaries into bare moods.** Bare moods exclude documentaries by design (`excludeDocumentaries`); the loved term only reorders eligible films. Build it if viewers who love documentaries report empty effects; the Taste grid does include documentaries for them (KTD11).
- **A reason line for the watch-company lean.** The term is at most 0.02 and rarely decides a pick alone. Build it only if A8 shows it moving picks often.
- **A server-side "asked" flag.** The browser flag is the year step's existing mechanism and holds no data. Build a column only if several browsers per profile become common.

### Deferred to Follow-Up Work

- Seeding the Tonight company radio from the stated watch company.

### Assumptions

- The UTC calendar year is good enough for the year check (existing rule).
- The e2e fixture (48 films) has mood rows from the zero-shot tagger, so the ceiling and the never filter act there; U10 asserts through API responses, not fixed titles.
- About 30 Taste tiles remain the grid size (existing).

---

## Planning Contract

### Measured facts

Measured read-only on `data/pglite-full` (catalog `wd-2026-11-16`, 12,000 films, 0 title overrides).

- **Intensity coverage:** every film has a `film_mood` row (12,000 of 12,000, method `zero_shot`), so every film has intensity. Intensity is a catalog quintile: exactly 2,400 films at each level 1-5. Tone and pace are quintiles too (mean normalised value 0.5). `family_ok` is set on 673 films. No film lacks a year; 362 films have no genre bucket (a never list cannot remove them; a loved list never boosts them).
- **Ceiling sizes:** Gentle (intensity ≤ 2) keeps 4,800 films; Some tension (≤ 4) keeps 9,600. Under Gentle the smallest bare-mood pool with mood fit ≥ 0.5 is "Scary" with 157 films, then "Make me think" with 499, so every bare mood keeps candidates.
- **Genre themes (films, then intensity levels 1/2/3/4/5):**

  | Theme | Films | 1 | 2 | 3 | 4 | 5 | Gentle | Some tension |
  |---|---|---|---|---|---|---|---|---|
  | drama | 6,756 | 796 | 1,305 | 1,492 | 1,593 | 1,570 | 2,101 | 5,186 |
  | comedy | 2,915 | 1,361 | 848 | 425 | 209 | 72 | 2,209 | 2,843 |
  | action | 2,539 | 303 | 471 | 574 | 637 | 554 | 774 | 1,985 |
  | thriller | 2,289 | 188 | 339 | 486 | 581 | 695 | 527 | 1,594 |
  | crime | 1,976 | 314 | 400 | 500 | 432 | 330 | 714 | 1,646 |
  | romance | 1,692 | 472 | 462 | 335 | 262 | 161 | 934 | 1,531 |
  | horror | 1,399 | 47 | 110 | 248 | 354 | 640 | 157 | 759 |
  | science_fiction | 1,149 | 101 | 159 | 267 | 276 | 346 | 260 | 803 |
  | fantasy | 1,049 | 250 | 245 | 215 | 188 | 151 | 495 | 898 |
  | documentary | 200 | 17 | 42 | 37 | 48 | 56 | 59 | 144 |
  | animation | 79 | 49 | 19 | 8 | 1 | 2 | 68 | 77 |

- **Era buckets (A2.5):** Classics 2,340; 1970s-80s 1,983; 1990s-2000s 4,138; 2010s-now 3,539. Gentle per era: 1,309 / 951 / 1,638 / 902.
- **Smallest genre × era cells:** animation × Classics 8, animation × 1970s-80s 2; documentary 22 / 25 / 69 / 84. A Taste grid limited to both a loved genre and a liked era can have fewer than 30 films (KTD11).
- **Genre overlaps:** horror ∩ thriller 540 of 1,399; horror with another genre theme 1,066 (D2). Comedy ∩ romance 549 of 2,915.
- **Never-genre effect on a bare mood:** "Scary" has 1,411 films with fit ≥ 0.5; without horror 12 remain; without horror and thriller and under Gentle, 0. The engine still returns the best remaining fits (Risk 2).
- **Genre fallback precision** (KTD7), measured where intensity is known: "has a family-leaning genre and no horror, thriller, crime or war" keeps 3,454 films, 68.9% at intensity ≤ 2 (base rate 40%); "no horror" keeps 10,601, 83.4% at ≤ 4 (base rate 80%).
- **Age pools:** `kidsOk` 914 films; `kidsOk` and Gentle 611.
- **Other fields needed:** none. Every answer maps onto `film.genre_buckets`, `film.year`, `film_mood.intensity`, `tone`, `pace`, `family_ok` and `film.min_age`, all already in the engine's `Candidate`.
- **Existing profiles:** the copy holds 44 profiles, 6 with a year, so A9 applies to real data.

### Current state

- The year step: `Onboarding.tsx` shows `BirthYearField step` when `showAgeStep(birthYear, ageAsked())`; Skip or Save sets `cinematch.ageAsked = 1` (`src/components/visitor.ts`). The Taste screen also has a `taste-age` year field; History has `history-age`.
- `PATCH /api/v1/profile` takes `{ birthYear }` strictly and answers the summary (`handleProfilePatch` in `src/server/api.ts`).
- The engine's implicit-request rule exists: the age prior applies when `requestFocus(request) === 'mood' && !request.namesTopic` (`scoringContext` in `src/engine/score.ts`). `namesTopic` is set by `parseText` and `llmParseText`.
- Age terms are additions to `score` only; `fitScore` and the well-fitting set (`moodFitSets`) never change. The era reason uses a counterfactual rank with `ageEra = 0` (`rank` in `src/engine/recommend.ts`).
- Hard filters live in `buildFilters` and `passesFilters` (`src/engine/filters.ts`) with the SQL mirror `filterSql` and `suitabilitySql` (`src/server/candidates.ts`).
- The Taste grid comes from `onboardingFilms` (`src/server/films.ts`): one popular film per mood group, then popular films; packs from `themePack` and chips from `themeOffers` (`src/server/themes.ts`).
- The frozen test `src/engine/__tests__/no-viewer-identity.test.ts` compares the whole result except `engineVersion` and `weights` with `fixtures/no-viewer-snapshot.json` (one commit, c855a17).
- `ENGINE_VERSION` is `engine-3`.

### Key Technical Decisions

- KTD1. **One nullable `profile.about jsonb` column, checked as an object in SQL and validated by one zod schema on write and on read.** Null means "no answers". The server stores null when every list is empty and intensity is null. An unreadable stored value reads as null and is never logged. Chosen over five typed columns: one value gives one "filled" bit, one reset statement and an atomic replace on PATCH, and the zod schema is the shape owner for both directions.
- KTD2. **The answer shape** (stored and sent): `{ watchWith: WatchWith[]; lovedGenres: GenreTheme[]; neverGenres: GenreTheme[]; eras: EraId[]; intensity: Intensity | null }`, all five keys required.
  - `WatchWith`: `alone`, `partner`, `kids`, `friends`. `EraId`: `classics`, `1970s_80s`, `1990s_2000s`, `2010s_now`. `Intensity`: `gentle`, `some_tension`, `anything`. `GenreTheme`: the 11 ids of R6.
  - Rules: no duplicates in any list; `lovedGenres` at most 5 and in the viewer's order; `neverGenres` disjoint from `lovedGenres`.
  - The server normalises `watchWith`, `eras` and `neverGenres` to list order, so equal answers give equal engine input.
- KTD3. **Client-safe constants live apart from server code.** `src/engine/about.ts` (pure, no `node:` import) owns the lists, `ERA_YEARS`, the ceilings and the rule functions. `src/server/theme-ids.ts` (new, no runtime imports) owns `GENRE_THEME_IDS`, which `themes.ts` imports instead of its private `GENRES`. `src/server/about-answers.ts` (no runtime imports beyond those two) owns the `AboutYou` type, `EMPTY_ABOUT` and `isEmptyAbout`. The zod schema, `loadAbout` and `statedOf` live in server-only `src/server/about-store.ts`.
- KTD4. **`PATCH /api/v1/profile` takes `{ birthYear?, about? }`, strict, at least one key, and writes both in one UPDATE.** It answers `ProfileSummary` without either value. A failed write rethrows a plain error, as the year does today, so `route()` never logs the values.
- KTD5. **The engine reads the answers as `RecommendProfile.stated?: StatedTaste`**, the KTD2 shape with genre buckets as strings. It is left undefined, never null, when the profile has no answers, so `inputHash`, filters, scores and reasons stay identical (R25). `recommend-service` builds it with `statedOf(about)`.

  **Where each answer enters** (an implicit request is `requestFocus(request) === 'mood' && !request.namesTopic`, the condition the age prior already uses; an explicit request is any other):

  | Answer | Implicit request | Explicit request | Kind |
  |---|---|---|---|
  | Never genres | removed (KTD6) | removed, with the KTD6 lifts | hard filter, every focus |
  | Intensity ceiling | filter (KTD7) | none | hard filter |
  | Loved genres | score term (KTD8) | none | soft, fades |
  | Eras | score term, replaces age era (KTD8) | none | soft, fades |
  | Watch with | lean, only with request company `solo` (KTD9) | none | soft, constant |
  | Year of birth | age rules and priors as today | age rules as today | unchanged |
  | Loved films | ratings: taste vector, `likedIds` | same | unchanged |

- KTD6. **Never genres are a hard filter in `passesFilters` and `filterSql`, in every focus.** The active set for a request is the stored never list minus the genres the request lifts: genres in `request.namedGenres`, genres in `request.genres`, and the seed film's genres (D1). `Filters.namedGenres` is the union of `request.namedGenres` and `request.genres`. A film fails only when it has an active never genre and none of `Filters.namedGenres` (D2).
  - `request.namedGenres` is new: the genre themes the user's text names, set by `parseText` and `llmParseText` from the whole text when non-empty. It uses `textGenres` limited to genre themes plus two extra word rules that never feed `request.genres`: `action` (`\baction\b`) and `animation` (`animated`, `animation`, `cartoon`, `anime`). `TEXT_GENRES` is not changed, so parsed `genres` and the golden results stay as they are. `nothingRead` ignores `namedGenres`, so unclear-text detection is unchanged.
  - `Filters.neverGenres` is null when no genre is active, so `filterSql` emits nothing extra.
- KTD7. **The intensity ceiling is `Filters.ceiling: 'gentle' | 'some_tension' | null`, set only for implicit requests.** A film with a mood row passes when its normalised intensity is ≤ 0.25 (Gentle, level 2) or ≤ 0.75 (Some tension, level 4). A film without a mood row passes Gentle only with a family-leaning genre (`FAMILY_GENRES` of `age.ts`) and none of `horror`, `thriller`, `crime`, `war`; it passes Some tension when it has no `horror` (precision in Measured facts). The SQL mirror reads the effective mood row (`moodEffective`), so an admin intensity override counts. Some tension is ≤ 4 rather than ≤ 3 so that the three answers keep 40%, 80% and 100% of the catalog.
- KTD8. **Loved genres and stated eras are terms added to `score` only, like the age terms; `fitScore` and the well-fitting set never change.**
  - `statedGenre = aboutGenre × shrink × [film has a loved genre]`; `statedEra = aboutEra × shrink × [the film's year is in a liked era]`; an unknown year gives 0.
  - Fade: `shrink = H / (n + H)` with `n = profile.ratedCount` and `H = aboutHalfRatings = 10`: 1 at 0 ratings, 0.77 after the three loved films of R7, 0.5 at 10, 0.25 at 30. Against the taste weight of a bare mood (`moodTaste × n/(n + 2)`, at most 0.1), the stated genre weight (`0.1 × shrink`) is larger below about 4 ratings (they cross at n = √20 ≈ 4.5), 0.05 against 0.083 at 10, and about a quarter of it at 30. This is the "ratings are stronger evidence" curve; A6 proves it on the catalog.
  - Starting weights: `aboutGenre = 0.1`, `aboutEra = 0.1` (the `ageEra` value). Tuning range for both: 0.05-0.2.
  - With stated eras, `agePrior` gets `ageEra = 0`; `kidsMood` and `kidsFamily` stay. Without stated eras the age era is unchanged.
  - Components gain `statedGenre` and `statedEra`, each present only when its list is non-empty and the request is implicit.
- KTD9. **Watch company is a constant lean `company = aboutCompany × mean over the chosen answers of lean(film)`**, on implicit requests with request company `solo` only (a request saying `couple` or `kids` is explicit about company).
  - `lean`: `alone` 0; `partner` `0.5 − tone` (lighter films up); `friends` `pace − 0.5` (livelier films up); `kids` +0.5 when `kidsOk(film)` else −0.5. Axes are normalised; a film without a mood row gets 0 for partner and friends. Tone and pace are catalog quintiles, so both leans average 0 over the catalog.
  - `aboutCompany = 0.04`, range 0.02-0.08; it does not fade (who watches is context, not taste). The component `company` is present only when at least one answer other than `alone` applies.
  - It never sets `Filters.kids` (R17).
- KTD10. **Stated reasons come from counterfactual ranks, like `era_fit`.** When `statedGenre` applies, `rank` also runs with `aboutGenre = 0`; a pick missing from that ranking whose `statedGenre` term is > 0 gets `{ kind: 'loved_genre', genre }`, where `genre` is the first loved genre (viewer's order) the film has. The same with `aboutEra = 0` gives `{ kind: 'liked_era', era }`. Both facts go last, genre before era. At most two extra rank passes, in memory over the eligible films. `recommend-service` treats `era_fit`, `loved_genre` and `liked_era` as private facts: left out of `pickFacts`, and an item whose first line is one is not reworded.
- KTD11. **The Taste grid ranks films in tiers when the answers have loved genres or eras; otherwise it is today's list.** Tier 0: films with a loved genre and in a liked era (when both are given; otherwise whichever is given). Tier 1: films with either. Inside a tier, `row_number()` per first matching loved genre (or per era when only eras are given) interleaves the genres, ordered by `pop_pct desc, sitelinks desc, id`. The tiers fill up to 30, then today's `onboardingFilms` order fills the rest. Documentaries stay out unless `documentary` is a loved genre. Every query adds the never-genre exclusion and the viewer's `suitabilitySql`. Already rated films are still appended after the 30, never-genre or not, because they are the viewer's ratings and not suggestions.
- KTD12. **Theme order and packs:** `orderThemes(themes, about)` in `src/server/themes.ts` drops never-genre themes and orders loved genre themes, then liked-era themes (`classics`; `1970s`, `1980s`; `1990s`, `2000s`; `2010s`, `2020s`), then the rest in registry order. `themePack` takes the never list and excludes those films; a pack for a never theme answers 404 `no_pack`. Badges are unchanged.
- KTD13. **The summary sentence is a pure function `aboutSentence(about): string | null`** in `src/components/about-sentence.ts`, built from `t.about.parts` in this order: loved, never, eras, intensity, watch with; each part only when answered; parts joined with `joinWords`, then `t.about.sentence(parts)`. Null when `about` is null, which shows the invitation (R24). Example: "You love comedies and dramas, never want horror films, like the 1990s and 2000s, keep it gentle and usually watch with kids."
- KTD14. **Identity proof for empty answers.** (1) `src/engine/__tests__/fixtures/no-viewer-snapshot.json` stays byte-identical. (2) The first commit of U1 adds `no-about-identity.test.ts` and `fixtures/no-about-snapshot.json`, captured on the unchanged engine: the request list of `no-viewer-identity.test.ts` for viewers born 1990 and 2016 (refYear 2026), comparing the whole result except `engineVersion` and `weights`. That file is never edited afterwards. (3) A unit test shows that a `stated` block with no active answer (only `alone` and `anything`) gives the same items as no block. (4) `statedOf(null)` is undefined, and an all-empty PATCH stores null.
- KTD15. **`ENGINE_VERSION` becomes `engine-4`.** New `Weights` fields: `aboutGenre`, `aboutEra`, `aboutCompany`, `aboutHalfRatings`.
- KTD16. **The screen lives inside the Taste page.** `Onboarding.tsx` gets three views after its GET: `about-first` (R1 trigger), `about-edit` (opened by Edit, or by the URL `/onboarding?about=edit`, read from `window.location.search` inside the load effect so the page needs no Suspense boundary for `useSearchParams`), and `grid`. Save and Cancel in edit mode return to the grid and replace the URL with `/onboarding`. The `taste-age` field leaves the Taste screen, since the form holds the year; History keeps `history-age`. The flag key stays `cinematch.ageAsked` and the helpers are renamed `aboutAsked`, `markAboutAsked`, `forgetAboutAsked`.
- KTD17. **The form saves in order: one PATCH with `{ birthYear, about }`, then each chosen film through `rateFilm(id, 'loved')`, one at a time.** A failed PATCH keeps everything on screen and shows the error. A failed film keeps the films not yet saved and shows the error; Continue again repeats the idempotent PATCH and the remaining films. The last summary goes to `rememberSummary`.

### Answer storage and migration 0005

- `src/db/schema.ts`: `profile.about: jsonb('about').$type<AboutYou>()` nullable, with check `profile_about_object`: `about is null or jsonb_typeof(about) = 'object'`.
- `drizzle/0005_about_you.sql` and `drizzle/meta/0005_snapshot.json` + journal, generated with `npx drizzle-kit generate --name about_you`; no hand-written statement. Expected content: one `ALTER TABLE "profile" ADD COLUMN "about" jsonb` and one `ADD CONSTRAINT "profile_about_object" CHECK (...)`.
- Rollback: the column is nullable and unused by older code; restoring a pre-upgrade admin backup removes it.

### API contract

All routes keep `route()`, `cache-control: no-store`, the error envelope `{ error: { code, message, issues? } }` and the maintenance gate.

| Method | Path | Request | Response | Errors |
|---|---|---|---|---|
| GET | `/api/v1/profile` | — | `ProfileSummary & { birthYear: number \| null; about: AboutYou \| null }` | — |
| PATCH | `/api/v1/profile` | `{ birthYear?: integer 1900..current UTC year \| null; about?: AboutYou \| null }`, strict, at least one key | `ProfileSummary` (neither value) | 400 `invalid_json`; 400 `invalid_request` with `issues` (below) |
| GET | `/api/v1/onboarding` | — | today's fields plus `about: AboutYou \| null`; `films` per KTD11; `themes` per KTD12 | — |
| GET | `/api/v1/onboarding?pack=<id>` | — | as today; never-genre films left out | 400 `unknown_theme`; 404 `no_pack` (also for a never theme) |
| POST | `/api/v1/recommend` | unchanged | `understood.without?: GenreTheme[]`, `understood.ceiling?: 'gentle' \| 'some_tension'`; new reason lines | unchanged |
| GET | `/api/admin/profiles` | — | rows gain `aboutFilled: boolean`; no answer values | — |

`invalid_request` issues for `about` (path, message):
- `about.lovedGenres` "at most 5 genres" for 6 or more.
- `about.lovedGenres.<i>` / `about.neverGenres.<i>` / `about.watchWith.<i>` / `about.eras.<i>`: the zod enum message for an unknown value.
- `about.<list>` "each value once" for a duplicate.
- `about.neverGenres` "a genre cannot be in both lists" for an overlap.
- `about.intensity`: the zod enum message.
- `about` (strict): an unknown or missing key.
- `""` (root) "expected birthYear or about" for `{}`.

Example: `PATCH /api/v1/profile { "about": { "watchWith": ["kids"], "lovedGenres": ["animation", "comedy"], "neverGenres": ["horror"], "eras": ["2010s_now"], "intensity": "gentle" } }` → 200 `{ "marked": 0, "tasteFilms": 0, "liked": 0, "minMarks": 10 }`.

### Privacy rules (each one is a test in U2 or U4)

- PR1. After a PATCH with every answer set, `profile.about` holds them and no other table gains a row or column value containing them.
- PR2. A recommend call for that profile writes a `recommendation_log.request` with no key `stated`, `about`, `watchWith`, `lovedGenres`, `neverGenres`, `eras` or `intensity` and no answer value outside the user's own text.
- PR3. The marks export JSON of that profile contains no answer value; an import never writes `profile.about`.
- PR4. With a stub LLM that records its input, no payload line is a `loved_genre` or `liked_era` line, and `llmParseText` receives only the request text.
- PR5. A PATCH whose UPDATE fails produces a server error whose message and logged text contain no answer value.
- PR6. The admin list response has `aboutFilled` and no answer value; admin reset sets `about` to null; `DELETE /api/v1/profile` removes the row.
- PR7. The session cookie is the same before and after a PATCH; `GET /api/v1/profile`, `GET /api/v1/onboarding` and `POST /api/v1/recommend` answer `cache-control: no-store`.
- PR8. `grep -rn -e localStorage -e sessionStorage src | grep -i -e about -e genre -e intensity -e watch` prints nothing; the browser spec reads every local-storage value after saving the form and finds no answer value (U10).

### High-Level Technical Design

```mermaid
flowchart TB
  F[About you form] -->|PATCH birthYear + about| P[(profile.about, profile.birth_year)]
  F -->|POST reactions kind love, up to 3| R[(reaction)]
  P --> S[recommend-service: statedOf, viewerOf]
  T[free text] --> X[parseText: namesTopic, namedGenres]
  X --> S
  S --> B[buildFilters: never set minus lifts; ceiling if implicit]
  B --> Q[filterSql mirror] & M[passesFilters]
  S --> C[scoringContext: implicit? stated prior, company lean, age era replaced]
  C --> K[rank, then counterfactuals: aboutGenre 0, aboutEra 0]
  K --> E[loved_genre / liked_era facts]
  E --> L[reason lines; private facts kept from the LLM]
  S --> U[understood.without, understood.ceiling]
  P --> G[GET onboarding: tiered grid, ordered chips, packs without never genres]
```

```mermaid
stateDiagram-v2
  [*] --> loading
  loading --> about_first: no answers, no year, flag absent
  loading --> about_edit: URL ?about=edit
  loading --> grid: otherwise
  about_first --> grid: Continue (saved, flag set) / Skip (flag set)
  grid --> about_edit: Edit or Tell us about you
  about_edit --> grid: Save (reload films and chips) / Cancel
```

### Evaluation `npm run eval:about` (fixed here, before any pick is seen)

- **Files:** `eval/about/queries.jsonl` (new), `src/eval/about.ts` (new), report `eval/reports/about.json` (ignored by git like the other reports).
- **Queries:** the 12 bare moods (`generic`, company `solo`) and seven explicit texts parsed by `parseText`: `courtroom` "a classic courtroom drama", `like-casablanca` "like Casablanca", `noir` "a black-and-white film noir", `horror` "a horror film", `romcom` "a romantic comedy", `animated` "an animated film", `space-action` "an action film set in space". Explicit queries need the local model; without it they are skipped and counted.
- **Profiles** (`ABOUT_PROFILES` in `src/eval/about.ts`, no taste, `ratedCount` 0, no year unless stated):

  | Id | Watch with | Loved | Never | Eras | Intensity |
  |---|---|---|---|---|---|
  | `empty` | — | — | — | — | — |
  | `couple` | partner | comedy, romance | horror | 1990s_2000s | some_tension |
  | `family` | kids | animation, fantasy | horror, thriller | 2010s_now | gentle |
  | `noir` | alone | crime, drama | comedy | classics | anything |
  | `friends` | friends | action, science_fiction | romance | 1970s_80s, 2010s_now | anything |
  | `child` | as `friends`, born 2016, refYear 2026 | | | | |

- **Properties:**
  - A1 (blocking) never: no generic top-5 pick of `couple`, `family`, `noir`, `friends` has a never genre; no explicit top-5 pick has an active never genre (KTD6) unless it has a genre the query names.
  - A2 (blocking) explicit untouched: for every explicit query and profile, the top 5 with the full answers equals the top 5 with only the never list kept.
  - A3 (blocking) naming wins: `horror` for `couple`, `romcom` for `noir` and for `friends` equal the `empty` top 5.
  - A4 (blocking) loved share rises: over the 12 generic queries, the share of top-5 picks with a loved genre is strictly higher than for `empty`, for each of the four profiles. Reported beside it: the share with the loved list removed (filters held constant).
  - A5 (blocking) ceiling: every generic top-5 pick of `family` has intensity ≤ 2 (or passes the genre rule without a mood row); of `couple`, ≤ 4.
  - A6 (blocking) fade: for each of the four profiles, the loved share at `ratedCount` 0 is strictly higher than at 40, with `taste` null so only the shrink changes; the share at 10 is reported.
  - A7 (reported) eras: median of per-query median release years of generic picks against `empty`: lower for `noir`, higher for `family`, closer to 2000 for `couple`; `friends` reported only.
  - A8 (reported) company: `family` share of `kidsOk` picks against the same answers without watch-with; `couple` mean tone lower; `friends` mean pace higher.
  - A9 (blocking) child: every top-5 pick of `child`, generic and explicit, passes `kidsOk`.
- **Tuning:** `--genre`, `--era` within 0.05-0.2 and `--company` within 0.02-0.08 may move to meet A4; the chosen values and the table are recorded in "Deviations" at the end of the work. The properties do not change.
- **Gate line:** `checkAboutProperties` throws on A1, A2, A3, A4, A5, A6 or A9 and otherwise returns one line: `about A1-A6, A9: OK; A7, A8 (report only): <verdicts>`. `src/eval/gate.ts` prints the table and that line after the age block.
- **Report shape:** `{ catalogVersion, catalogChecksum, refYear, weights: { aboutGenre, aboutEra, aboutCompany, aboutHalfRatings }, rows: [{ profile, never: { checked, passed }, explicitUntouched: { equal, total, skipped, differences: [{ queryId, rank }] }, namingWins: { equal, total }, lovedShare: { answers, noLoved, empty }, ceiling: { checked, passed } | null, fade: { r0, r10, r40 }, medianYear: { answers, empty }, company: { metric, answers, without } | null, child: { checked, passed } | null, a1, a2, a3, a4, a5, a6, a7, a8, a9 }] }`; a property that does not apply to a row is `null`.
- **Commands:**
  - `npm run eval:about -- --dir data/pglite-full` prints the table, writes the report and prints the gate line.
  - Golden, empty answers: `npx tsx src/eval/run.ts --dir data/pglite-full --set main`, then `--set relevance`, then `--set mood` print engine P@5 0.642, 0.560 and 0.433.
  - Any CLI that opens `data/pglite-full` applies migration 0005 to it; that folder is a worktree copy that no server holds.

### Screen design

**Layout.**
- **390 px:** one column inside the existing page container. The page hero stays as today (server-rendered, so nothing changes at first paint). The form opens with its own heading "About you" (edit: "Edit what you told us") and the lead. Then seven fieldsets in A2 order, 24 px apart; chip rows wrap (never scroll sideways); the sticky bar sits at the bottom with Continue (primary, full width) above Skip (ghost), plus the error line above them when shown; the form gets bottom padding equal to the bar height so the last field is never hidden.
- **1440 px:** the same form at most 60rem wide, centred, as a two-column grid from 960 px: row 1 year | watch with; row 2 loved genres (full width); row 3 never genres (full width); row 4 eras | intensity; row 5 films (full width). DOM order equals question order, so reading order matches. The sticky bar keeps both buttons side by side, right-aligned.

**Controls** (all from theme tokens; selected chips use the accent colour and a check icon, so colour is never the only signal; every interactive element is at least `var(--tap)` = 44 px tall and wide):

| Question | Control | Container test id | Item hooks | Accessible name |
|---|---|---|---|---|
| Year | text input, `inputMode=numeric`, 4 digits | `about-year` | input `about-year-input`, error `about-year-error` | label "Year of birth" |
| Watch with | 4 toggle chips (`button aria-pressed`) | `about-watch` | `about-chip`, `data-value="alone\|partner\|kids\|friends"` | legend "Who do you usually watch with?"; chip names "Alone", "Partner", "Kids", "Friends" |
| Loved genres | 11 toggle chips; at 5 the unchosen ones are disabled | `about-loved` | `about-chip`, `data-value=<genre>`; counter `about-loved-count` ("2 of 5 chosen", `aria-live=polite`) | legend "Genres you love"; chip name = theme label |
| Never genres | 11 toggle chips; a loved genre is disabled here, and a never genre is disabled in "love" | `about-never` | `about-chip`, `data-value=<genre>` | legend "Genres you never want" |
| Eras | 4 toggle chips | `about-eras` | `about-chip`, `data-value=<era id>` | legend "Eras you like" |
| Intensity | 3 native radios in the `.segmented` style; none checked until chosen | `about-intensity` | radios with `data-value` | legend "How intense can a film get?"; names "Gentle", "Some tension", "Anything" |
| Films | the extracted `FilmSearch` (title search, results with an action button) and a chosen list of up to 3 with Remove | `about-films` | input `about-film-search`; result buttons `about-film-add`; chosen rows `about-film` (`data-film-id`), Remove `about-film-remove` | label "Find a film you love"; add "Add <title> as loved"; remove "Remove <title>" |
| Bar | Continue/Save, Skip/Cancel, status line | `about-bar` | `about-continue`, `about-skip`, `about-status` (`role=alert` on error) | "Continue" / "Save", "Skip" / "Cancel" |

The section is `data-testid="about-step"` with `data-mode="first" | "edit"` and `aria-labelledby` its heading.

**States.**
- Loading: the existing Taste skeleton; the form appears only after `GET /api/v1/onboarding`, in the same slot, so nothing jumps.
- Saving: Continue/Save reads "Saving…" and has `aria-busy=true`; a second click is ignored.
- Save error: `about-status` shows "Your answers were not saved. Try again."; every answer stays; the buttons work again.
- Invalid year: `about-year-error` shows the existing `t.age.errors` text, the input has `aria-invalid`, focus moves to it, nothing is saved.
- Edit mode: answers, year and an empty film list prefilled from the GET; Save reloads the Taste data (films and chips follow the new answers); Cancel discards.

**Summary block** (`AboutSummary`, `src/components/AboutSummary.tsx`): section `about-summary` with `data-state="filled" | "invite"`, heading "Your starting point", text `about-summary-text` (the KTD13 sentence, or "A few taps give your first picks a head start."), and the action `about-edit` ("Edit", or "Tell us about you"). On Taste the action is a button that opens edit mode; elsewhere it is a link to `/onboarding?about=edit`. It sits above the theme chips on Taste.

**Copy** (`src/i18n/en.ts`, new block `about`; tests import it through `t`): `title`, `editTitle`, `lead` ("A few taps give your first picks a head start. Every question is optional, and your answers stay on this machine."), `watchWith.{legend, alone, partner, kids, friends}`, `loved.{legend, count(n, max)}`, `never.{legend, help}` ("A genre you love cannot be here."), `eras.{legend}` and `eras[id].{label, phrase}` (labels "Classics (before 1970)", "1970s–80s", "1990s–2000s", "2010s–now"; phrases "classics from before 1970", "the 1970s and 80s", "the 1990s and 2000s", "films from 2010 on"), `intensity.{legend}` and `intensity[id].{label, hint}`, `films.{legend, help, searchLabel, placeholder, add, addLabel(title), full, remove, removeLabel(title)}`, `continue`, `skip`, `save`, `cancel`, `saving`, `failed`, `summaryTitle`, `sentence(parts)`, `parts.{loved(what), never(what), eras(phrases), gentle, some_tension, anything, watchWith(who), with.{alone, partner, kids, friends}}`, `edit`, `invite`, `inviteLead`. Also `reasons.lovedGenre(what)` ("You said you love <what>"), `reasons.likedEra(phrase)` ("You said you like <phrase>"), `understood.without(labels)` ("Without <labels>"), `understood.ceiling.{gentle, some_tension}` ("Gentle only", "Some tension at most"), `admin.profiles.about` ("About you") and `aboutFilled` ("Filled"). Genre words come from `t.themes[id].what` and labels from `t.themes[id].label`.

---

## Implementation Units

| U-ID | Title | Executor | Key files | Depends on |
|---|---|---|---|---|
| U1 | Answer shape, migration 0005, identity snapshot | Opus part A | `src/engine/about.ts`, `src/server/about-answers.ts`, `src/server/about-store.ts`, `src/server/theme-ids.ts`, `src/db/schema.ts`, `drizzle/0005_about_you.sql` | — |
| U2 | Profile API, admin, privacy | Opus part A | `src/server/api.ts`, `src/server/admin/profiles.ts`, `ProfilesTable.tsx` | U1 |
| U3 | Never genres, named genres, intensity ceiling | Opus part A | `src/engine/filters.ts`, `src/engine/about.ts`, `src/server/candidates.ts`, `src/server/parse-text.ts`, `src/llm/parse-query.ts` | U1 |
| U4 | Stated priors, company lean, reasons, chips, engine-4 | Opus part A | `src/engine/score.ts`, `recommend.ts`, `reasons.ts`, `weights.ts`, `src/server/recommend-service.ts` | U2, U3 |
| U5 | Taste data from the answers | Opus part A | `src/server/films.ts`, `src/server/themes.ts`, `src/server/api.ts` | U3 |
| U6 | `eval:about` | Opus part A | `eval/about/queries.jsonl`, `src/eval/about.ts`, `src/eval/gate.ts` | U4 |
| U7 | Shared UI pieces and copy | Opus part B | `FilmSearch.tsx`, `ChoiceChips.tsx`, `about-sentence.ts`, `AboutSummary.tsx`, `en.ts` | U2 |
| U8 | About you screen, edit mode, Taste integration | Opus part B | `AboutYou.tsx`, `Onboarding.tsx`, `visitor.ts`, `screens.css` | U5, U7 |
| U9 | Stats block | OpenClaw | `src/components/Stats.tsx` | U7 |
| U10 | Playwright specs | OpenClaw | `e2e/*.spec.ts` | U4, U8, U9 |
| U11 | The one full test run | OpenClaw | none (report only) | U1-U10 |
| U12 | README, CHANGELOG, screenshots | OpenClaw | `README.md`, `CHANGELOG.md`, `.github/assets/*.webp` | U11 |

The worktree has `node_modules`. Targeted tests: `node_modules/.bin/vitest run <files>`, all passed. Every unit ends with `bash scripts/gate.sh` printing exactly `PASS`.

### U1. Answer shape, migration 0005, identity snapshot

- **Executor:** Opus part A.
- **Goal:** the answer type, its validation, the column, and the frozen identity proof before any engine change.
- **Requirements:** R6, R8, R25; KTD1-KTD3, KTD14.
- **Dependencies:** none.
- **Files:**
  - `src/engine/__tests__/no-about-identity.test.ts`, `src/engine/__tests__/fixtures/no-about-snapshot.json` (first commit, engine untouched).
  - `src/engine/about.ts` (new): `WATCH_WITH`, `ERA_IDS`, `ERA_YEARS`, `INTENSITIES`, `eraOf(year)`; rule functions arrive in U3 and U4.
  - `src/engine/types.ts`: `WatchWith`, `EraId`, `Intensity`, `StatedTaste`, `RecommendProfile.stated?`.
  - `src/server/theme-ids.ts` (new) and `src/server/themes.ts` (imports `GENRE_THEME_IDS`, re-exports `ThemeId`).
  - `src/server/about-answers.ts` (new): `AboutYou`, `GenreTheme`, `MAX_LOVED_GENRES = 5`, `MAX_LOVED_FILMS = 3`, `EMPTY_ABOUT`, `isEmptyAbout`.
  - `src/server/about-store.ts` (new): `aboutSchema` (KTD2 rules), `normaliseAbout`, `loadAbout(db, profileId)`, `statedOf(about)`.
  - `src/db/schema.ts`, `drizzle/0005_about_you.sql`, `drizzle/meta/*` (generated).
  - Tests: `src/db/__tests__/about-migration.test.ts`, `src/server/__tests__/about-answers.test.ts`.
- **Execution note:** commit the snapshot test and file first, alone, on the unchanged engine (pattern: U3 of the previous plan). Write the migration test before generating 0005: copy `drizzle/` to a temp folder with the journal cut to `<= 4`, migrate a `memory:` database, insert a profile, then run `0005_about_you.sql` split on `--> statement-breakpoint` (pattern: `src/db/__tests__/taste-age-migration.test.ts`).
- **Test scenarios:**
  - `no-about-identity.test.ts`: the output equals the snapshot (viewers 1990 and 2016, the full request list).
  - `about-migration.test.ts`: after 0005 an existing profile has `about` null; storing `'[]'::jsonb` fails the check; storing an object passes; `profile.birth_year` and every reaction row are unchanged (checksum).
  - `about-answers.test.ts`: a full valid answer parses; 6 loved genres fail with path `lovedGenres`; `lovedGenres ["comedy"]` with `neverGenres ["comedy"]` fails with path `neverGenres` and message "a genre cannot be in both lists"; a duplicate era fails; an unknown genre `western` fails (not a genre theme); a missing key fails; `normaliseAbout` sorts `watchWith`, `eras`, `neverGenres` to list order and keeps `lovedGenres` order; all-empty normalises to null; `statedOf(null)` is undefined; `loadAbout` returns null for a stored value that fails the schema.
- **Verification:** gate `PASS`. `git log --format=%h -- src/engine/__tests__/fixtures/no-about-snapshot.json | wc -l` prints `1`. `git diff --quiet origin/main -- src/engine/__tests__/fixtures/no-viewer-snapshot.json drizzle/0000_init.sql drizzle/0001_mood_fits.sql drizzle/0002_tv_series.sql drizzle/0003_admin.sql drizzle/0004_taste_age.sql` exits 0.

### U2. Profile API, admin, privacy

- **Executor:** Opus part A.
- **Goal:** read, write and remove the answers through the API, with the privacy boundary enforced on the server.
- **Requirements:** R2 (server side), R8-R11; KTD4; PR1, PR3, PR5-PR7.
- **Dependencies:** U1.
- **Files:**
  - `src/server/api.ts`: `handleProfile` adds `about`; `profilePatchBody` becomes `{ birthYear?, about? }` strict with the root refine; `handleProfilePatch` writes both in one UPDATE with the plain-error rethrow; `handleOnboardingGet` adds `about` (films and themes change in U5).
  - `src/server/admin/profiles.ts`: rows gain `aboutFilled` (`p.about is not null`); `resetMarks` sets `about` to null.
  - `src/components/admin/ProfilesTable.tsx` and `src/i18n/en.ts`: the "About you" column ("Filled" or "—").
  - Tests: `src/server/__tests__/api.test.ts`, `src/server/__tests__/about-privacy.test.ts` (new), `src/server/admin/__tests__/profiles.test.ts`, `src/server/admin/__tests__/marks-io.test.ts`.
- **Patterns to follow:** `handleProfilePatch` and `birth-year-privacy.test.ts`.
- **Test scenarios:**
  - `api.test.ts`: PATCH the example of the API contract → GET returns it normalised; PATCH `{ birthYear: 1990, about }` stores both; PATCH `{ about: null }` removes it and keeps the year; PATCH an all-empty answer → GET `about: null`; `{}` → 400 with root issue; each issue of the contract list → 400 with that path; the PATCH answer has no `about` and no `birthYear`; `GET /api/v1/onboarding` returns `about`.
  - `about-privacy.test.ts`: PR1 (no other table changes, checked by row counts and a JSON search of `recommendation_log`); PR3 export and import; PR5 with a database stub whose update throws an error listing its parameters, the 500 body and the captured `console.error` text contain no answer value; PR7 cookie and `no-store` headers.
  - `profiles.test.ts`: `aboutFilled` true and false; the list response has no `about` key and no answer value; admin reset clears `about`.
  - `marks-io.test.ts`: importing a file into a profile with answers leaves `about` unchanged.
- **Verification:** gate `PASS`.

### U3. Never genres, named genres, intensity ceiling

- **Executor:** Opus part A.
- **Goal:** the two hard rules in the engine and its SQL mirror, and the parser field that lifts a never genre.
- **Requirements:** R12-R14, R18; KTD6, KTD7; D1, D2.
- **Dependencies:** U1.
- **Files:**
  - `src/engine/types.ts`: `RecommendRequest.namedGenres?`, `Filters.neverGenres`, `Filters.namedGenres`, `Filters.ceiling`.
  - `src/engine/about.ts`: `implicitRequest(request)` (moves the condition of `scoringContext` here, which then calls it), `activeNeverGenres(stated, request, seedGenres)`, `INTENSITY_MAX`, `INTENSE_GENRES`, `withinCeiling(c, ceiling)`, `neverOk(c, f)`.
  - `src/engine/filters.ts`: `buildFilters` sets the three fields (null without `stated`); `passesFilters` checks them.
  - `src/server/candidates.ts`: `neverSql(f)` and `ceilingSql(ceiling)` joined into `filterSql` (shared by the Taste queries in U5).
  - `src/engine/score.ts`: `scoringContext` calls `implicitRequest` (no behaviour change).
  - `src/server/parse-text.ts`: `namedGenres(text)`; `parseText` sets `request.namedGenres` when non-empty; `nothingRead` ignores it.
  - `src/llm/parse-query.ts`: sets `namedGenres` from the user's text next to `namesTopic`.
  - Tests: `src/engine/__tests__/about.test.ts` (new), `src/engine/__tests__/invariants.test.ts`, `src/server/__tests__/candidates.test.ts`.
- **Test scenarios:**
  - `about.test.ts`: `eraOf` at 1969, 1970, 1989, 1990, 2009, 2010; `withinCeiling` for intensity levels 2 and 3 under Gentle and 4 and 5 under Some tension; a film without a mood row with `comedy` passes Gentle, with `comedy, crime` fails, with `drama` fails Gentle and passes Some tension, with `horror` fails Some tension; `implicitRequest` is true for a mood id and for "slow and dark" axes text, false for a seed, a genre list or topic text.
  - `invariants.test.ts`: never `horror` removes horror films from a `scary` request on the fixture; a request with `namedGenres: ['horror']` keeps them; a seed whose genres include `horror` keeps horror films (D1); never `thriller` with `namedGenres: ['horror']` keeps a film with `horror, thriller` and removes one with only `thriller` (D2); a Gentle ceiling holds on a bare mood and is absent for a seed request and for `namesTopic: true`; `watchWith: ['kids']` with no viewer leaves `Filters.kids` false; a 2016 viewer with `friends` answers still gets only `kidsOk` picks (R18); without `stated`, all three fields are null.
  - `candidates.test.ts`: the pg and memory sources return the same ids for never `drama`, never `thriller` with named `crime`, Gentle and Some tension, on the fixture; `namedGenres('an animated film')` is `['animation']`, `'an action film set in space'` is `['action', 'science_fiction']`, `'something funny'` is `['comedy']`, `'something cozy under 100 minutes'` is empty; the parsed `genres` of those texts equal today's; `nothingRead` of "an action film" equals today's value.
  - `no-viewer-identity.test.ts` and `no-about-identity.test.ts` still pass.
- **Verification:** gate `PASS`.

### U4. Stated priors, company lean, reasons, chips, engine-4

- **Executor:** Opus part A.
- **Goal:** the soft answers in the score, the reason lines, the chips, and the answers passed from the profile.
- **Requirements:** R15-R17, R19, R20, R25; KTD5, KTD8-KTD10, KTD14, KTD15; PR2, PR4.
- **Dependencies:** U2, U3.
- **Files:**
  - `src/engine/weights.ts`: the four fields and `ENGINE_VERSION = 'engine-4'`.
  - `src/engine/about.ts`: `statedPrior(stated, request, ratedCount, weights)`, `companyLean(c, watchWith)`.
  - `src/engine/score.ts`: `ScoringContext.stated`; `agePrior` gets `ageEra = 0` with stated eras; `scoreCandidate` adds `statedGenre`, `statedEra`, `company`.
  - `src/engine/recommend.ts`: the two counterfactual ranks.
  - `src/engine/reasons.ts`, `src/engine/types.ts`: `loved_genre`, `liked_era`, the new optional components.
  - `src/server/reason-templates.ts`, `src/i18n/en.ts`: the two lines, `understood.without`, `understood.ceiling`.
  - `src/server/recommend-service.ts`: loads `about` with the year, sets `profile.stated` only when `statedOf` returns one, sets `understood.without` (from `activeNeverGenres`, the seed's genres taken from its `FilmView`) and `understood.ceiling`, and filters the private facts from the LLM payload.
  - `src/components/UnderstoodChips.tsx`: the two non-removable chips (`understood-without`, `understood-ceiling`), following the suitability chip.
  - `src/engine/__tests__/invariants.test.ts`: `'engine-3'` becomes `'engine-4'`; the pre-penalty bound subtracts the stated and company terms as it does the age terms.
  - Tests: `src/engine/__tests__/score.test.ts`, `src/engine/__tests__/about.test.ts`, `src/server/__tests__/api.test.ts`, `src/server/__tests__/about-privacy.test.ts`.
- **Test scenarios:**
  - `about.test.ts`: `shrink` is 1 at 0, 0.5 at 10, 0.25 at 30 and strictly falls; `companyLean` for each answer on films with tone 0 and 1, pace 0 and 1, a `kidsOk` and a non-`kidsOk` film; the mean of `partner` and `kids`; `alone` alone gives 0.
  - `score.test.ts`: with loved `comedy`, a bare mood adds exactly `0.1 × shrink` to comedies and nothing to others, and `fitScore` equals the no-answer `fitScore` for every candidate; a seed request, a genre request and topic text get no stated term and no ceiling; a 1990 viewer with eras `classics` has `era` 0 on every candidate and `statedEra` 0.1 on classics (stated beats inferred); a 2016 viewer with eras keeps `kidsMood` and `kidsFamily`; request company `couple` gets no `company` term; a `stated` block with only `alone` and `anything` gives the same items as no block (KTD14).
  - `invariants.test.ts`: `loved_genre` appears only on picks missing from the `aboutGenre = 0` ranking whose term is > 0, and names the first loved genre the film has; `liked_era` likewise; neither appears without answers.
  - `api.test.ts`: a recommend call for a profile with never `horror` returns `understood.without: ['horror']`; with `namedGenres` horror (text "a horror film") `without` is absent; Gentle on a bare mood gives `understood.ceiling: 'gentle'`, a seed request none.
  - `about-privacy.test.ts`: PR2 and PR4.
  - Both identity tests pass.
- **Verification:** gate `PASS`.

### U5. Taste data from the answers

- **Executor:** Opus part A.
- **Goal:** the Taste grid, packs and chip order follow the answers.
- **Requirements:** R21, R22; KTD11, KTD12.
- **Dependencies:** U3.
- **Files:**
  - `src/server/films.ts`: `onboardingFilms(db, rule, about?)` with the tiers; today's query gains only the never exclusion.
  - `src/server/themes.ts`: `orderThemes`, `themePack(db, id, rule, never)`.
  - `src/server/api.ts`: `handleOnboardingGet` passes the answers to both, orders the themes and answers `no_pack` for a never theme.
  - Tests: `src/server/__tests__/themes.test.ts`, `src/server/__tests__/api.test.ts`.
- **Test scenarios:**
  - `themes.test.ts`: `orderThemes` with loved `[crime, comedy]`, eras `[2010s_now]`, never `[thriller]` gives `crime, comedy, 2010s, 2020s`, then the rest in registry order without `thriller`; with `null` it returns the input unchanged; `themePack` for `drama` with never `crime` has no crime film.
  - `api.test.ts` on the fixture: loved `comedy` → the first films of the grid are comedies, as many as the fixture holds up to 30, then today's order; loved `drama` and eras `1990s_2000s` → the first films are dramas from 1990-2009; never `drama` → no unrated drama in the grid, but a drama the profile rated is still appended; a 2016 viewer with loved `crime` gets only films that pass the kids rule; no answers → the grid equals today's list; `?pack=thriller` with never `thriller` → 404 `no_pack`.
- **Verification:** gate `PASS`.

### U6. `eval:about`

- **Executor:** Opus part A.
- **Goal:** the fixed evaluation of R26, run on the full copy, with the golden check.
- **Requirements:** R26, R27; "Evaluation `npm run eval:about`".
- **Dependencies:** U4.
- **Files:** `eval/about/queries.jsonl`, `src/eval/about.ts`, `src/eval/gate.ts`, `package.json` (`"eval:about": "tsx src/eval/about.ts"`), `src/eval/__tests__/about.test.ts`.
- **Patterns to follow:** `src/eval/age.ts` (query schema, `runAgeEval`, `formatAgeTable`, `checkAgeProperties`, `tuned`).
- **Test scenarios** (`about.test.ts`, synthetic rankings and candidates):
  - The loved share counts a film with any loved genre once.
  - A1 flags a pick with an active never genre and passes one that has a named genre (D2).
  - A5 flags intensity 3 under Gentle and passes a film without a mood row with `comedy`.
  - A6 fails when the share at 0 equals the share at 40.
  - `checkAboutProperties` throws naming the failed property and profile; it returns one line otherwise.
  - Explicit queries without an embedder are counted as skipped and leave A2 and A3 `null`.
- **Verification:** gate `PASS`. `npm run eval:about -- --dir data/pglite-full` prints all six profile rows and the gate line with A1-A6 and A9 OK; the three golden commands print 0.642, 0.560 and 0.433. Record the table and any tuned weight in "Deviations" at the end of this plan.

### U7. Shared UI pieces and copy

- **Executor:** Opus part B.
- **Goal:** the reusable parts the screen, Taste and Stats need.
- **Requirements:** R3, R7, R23, R24; KTD13.
- **Dependencies:** U2.
- **Files:**
  - `src/components/FilmSearch.tsx` (extracted from `Onboarding.tsx` unchanged in behaviour): props `label`, `placeholder`, `actionLabel(title)`, `doneLabel`, `isPicked(id)`, `full`, `onPick(film)`, `testIds?: { input, add }`. `Onboarding.tsx` uses it with today's copy and no test ids.
  - `src/components/ChoiceChips.tsx` (new): a wrapping group of toggle chips: `options`, `selected`, `disabled(value)`, `onToggle(value)`, `testId`.
  - `src/components/about-sentence.ts` (new): `aboutSentence(about)`.
  - `src/components/AboutSummary.tsx` (new): props `about`, `onEdit?`; renders a button with `onEdit`, else a link to `/onboarding?about=edit`.
  - `src/i18n/en.ts`: the `about` block of "Screen design".
  - `src/styles/controls.css`: `.choice-chips`, `.choice-chip` (wrap, `min-height: var(--tap)`, selected and disabled states from tokens).
  - Tests: `src/components/__tests__/about-sentence.test.ts`, `src/components/__tests__/about-form.test.ts` (static markup, pattern of `stats-format.test.ts`), `src/i18n/__tests__/ui-text.test.ts`.
- **Test scenarios:**
  - `about-sentence.test.ts`: the KTD13 example exactly; only `intensity: 'anything'` → "You take any intensity."; only `watchWith: ['alone', 'kids']` → "You usually watch alone and with kids."; `null` → null; the output never contains a digit of a year.
  - `about-form.test.ts`: `AboutSummary` filled renders `data-state="filled"`, the sentence and a link to `/onboarding?about=edit` named "Edit"; with `onEdit` it renders a button; `null` renders `data-state="invite"`, the invite lead and "Tell us about you"; `ChoiceChips` renders `aria-pressed` per option and `disabled` on disabled ones.
  - `ui-text.test.ts`: every new key is non-empty and the era phrases contain no "–".
- **Verification:** gate `PASS`. The Taste search still adds films to the grid (existing tests pass).

### U8. About you screen, edit mode, Taste integration

- **Executor:** Opus part B.
- **Goal:** the screen of R1-R7 in both modes, and its place on the Taste page.
- **Requirements:** R1-R7, R21-R24, R28; KTD16, KTD17.
- **Dependencies:** U5, U7.
- **Files:**
  - `src/components/AboutYou.tsx` (new): props `initial: { birthYear, about }`, `mode: 'first' | 'edit'`, `onDone(result: 'saved' | 'skipped' | 'cancelled')`; the controls, hooks and states of "Screen design"; the year check reuses `birthYearError`.
  - `src/components/Onboarding.tsx`: the three views of KTD16; `AboutSummary` above the theme chips with `onEdit`; after Save, reload `/api/v1/onboarding` and drop any loaded pack (pattern: `yearChanged`); the `taste-age` field and its import go.
  - `src/components/visitor.ts`: `aboutAsked`, `markAboutAsked`, `forgetAboutAsked`, `showAboutStep(taste, asked)`; key unchanged.
  - `src/components/BirthYearField.tsx`, `src/components/ResetProfile.tsx`: the renamed helpers.
  - `src/styles/screens.css`: `.about-form` grid, `.about-bar`, chosen-film rows.
  - Tests: `src/components/__tests__/visitor.test.ts`, `src/components/__tests__/about-form.test.ts`.
- **Test scenarios:**
  - `visitor.test.ts`: `showAboutStep` is true only with no answers, no year and no flag; false with a year; false with answers; false with the flag.
  - `about-form.test.ts`: first mode renders Continue and Skip, edit mode Save and Cancel; the question order matches A2 by container test id order; at 5 loved genres the unchosen loved chips are disabled; a loved genre is disabled in the never group; edit mode pre-checks stored answers and the year; the error line has `role=alert`.
- **Verification:** gate `PASS`. Manual browser checks are left to U10 and U11.

### U9. Stats block (mechanical)

- **Executor:** OpenClaw. Needs only this unit and the repo.
- **Goal:** the starting-point sentence on Stats (R23, R24).
- **Dependencies:** U7 (`AboutSummary` exists in `src/components/AboutSummary.tsx`).
- **Files:** `src/components/Stats.tsx`, `src/components/__tests__/stats-format.test.ts`.
- **Approach:**
  1. In `Stats()`, add a third request to the existing `Promise.all`: `api<{ about: AboutYou | null }>('/api/v1/profile', { signal: ctrl.signal })`. Import the type with `import type { AboutYou } from '../server/about-answers.ts'`.
  2. Add `about: AboutYou | null` to the `ready` variant of `StatsLoad` and pass it through.
  3. In `StatsView`, render `<section className="stats-section" data-testid="stats-about"><AboutSummary about={load.about} /></section>` as the first child of the ready wrapper (`data-testid="stats"`) and after the action row inside the empty state (`data-testid="stats-empty"`). Do not pass `onEdit`; the link goes to `/onboarding?about=edit`.
  4. A failure of the profile request shows the existing error state, like the other two.
- **Test scenarios** (`stats-format.test.ts`, existing static-markup pattern):
  - Ready state with `about` set renders `stats-about`, the sentence from `aboutSentence(about)` and a link with `href="/onboarding?about=edit"`.
  - Ready state with `about: null` renders the text of `t.about.inviteLead` and a link named `t.about.invite`.
  - The empty state (`rated === 0`) also renders `stats-about`.
- **Verification:** `bash scripts/gate.sh` prints `PASS`.

### U10. Playwright specs (mechanical)

- **Executor:** OpenClaw. Needs only this unit and the repo.
- **Goal:** browser specs for the new behaviour. Write and type-check them here; do not run the browser suite in this unit (it runs once in U11).
- **Dependencies:** U4, U8, U9.
- **Inputs:**
  - Hooks: the "Controls" table and the summary block in "Screen design"; chips `understood-without` and `understood-ceiling`. Scope every chip by its container: `page.getByTestId('about-loved').getByRole('button', { name: 'Comedy' })`.
  - Copy: import `t` from `../src/i18n/index.ts`; never retype strings.
  - The e2e fixture (built by `scripts/e2e.sh`): 48 films; visible themes comedy, drama, thriller, crime, 2000s, 2010s; titles that exist: "Paddington 2", "Arrival", "Memento", "Taxi Driver". Mood rows exist, so bare moods return picks.
  - Read API state with `page.request` (same cookie as the page): `GET /api/v1/profile` returns `about`; `POST /api/v1/recommend` with `{ moodId: 'cozy', company: 'solo', k: 5 }` returns `items[].film.genres` and `understood`.
- **Files and changes:**

  | Spec | Change |
  |---|---|
  | `e2e/about-you.spec.ts` (new) | (1) Fresh visit to `/onboarding` shows `about-step` with `data-mode="first"`; Skip → grid of 30 `onboarding-film`; reload → no `about-step`; `GET /api/v1/profile` gives `about: null`. (2) Fresh visit: year 1990; Partner; loved Comedy and Drama; never Thriller; era 1990s–2000s; Gentle; search "Paddington" and add "Paddington 2"; Continue → grid; `GET /api/v1/profile` gives `birthYear: 1990` and the normalised answers; History shows "Paddington 2" as Loved it; `about-summary` text equals `aboutSentence(...)` of those answers. (3) Edit → `data-mode="edit"` with the answers pre-checked; remove Thriller, add Crime to never; Save → summary updated; the theme chips show Comedy and Drama right after Well-known and no Crime chip. (4) Never Thriller: the `cozy` recommend response has no item whose genres include `thriller`, `understood.without` is `['thriller']`, and with text "a thriller" `understood.without` is absent. (5) Gentle: the `cozy` response has `understood.ceiling: 'gentle'` and Tonight shows the chip `t.understood.ceiling.gentle`. (6) Six loved genres: the sixth chip is disabled. (7) Privacy: after (2), every `localStorage` value of the page contains none of "comedy", "drama", "thriller", "gentle", "partner", "1990s". (8) 390×844, light and dark: no sideways scroll on the form (`document.documentElement.scrollWidth <= innerWidth`); 1440×900: `about-year` and `about-watch` share a row (same `boundingBox().y`). |
  | `e2e/taste-age.spec.ts` | Replace the `age-step` flows with `about-step` (`about-skip`; the year saved through `about-year-input` and `about-continue`). Year change and removal move to History (`history-age`). Keep the Family-safe chip, Drama pack and badge checks. |
  | `e2e/onboarding.spec.ts`, `e2e/picks.spec.ts`, `e2e/seen.spec.ts` | Wherever they skip the year step (`age-skip`), click `about-skip` inside `about-step` instead. |
  | `e2e/tap-targets.spec.ts` | Taste first step: every `about-chip`, the intensity radios' labels, `about-year-input`, `about-film-search`, `about-continue`, `about-skip` are at least 44 px tall. Drop the `taste-age` assertions. |
  | `e2e/stats.spec.ts` | Without answers: `stats-about` shows `t.about.invite`; after `PATCH /api/v1/profile` with answers: the sentence and an Edit link to `/onboarding?about=edit`; following it opens `about-step` in edit mode. |
  | `e2e/admin-profiles.spec.ts` | After the PATCH with answers, the profile row shows `t.admin.profiles.aboutFilled` in the "About you" column and no genre name. |
  | `e2e/first-paint.spec.ts` | A fresh `/onboarding` load has no layout jump: `about-step` replaces the loading skeleton in the same slot (keep the existing home first-paint check). |

- **Test expectation:** the specs are the tests; the gate type-checks them.
- **Verification:** `bash scripts/gate.sh` prints `PASS`. `grep -rn -e "age-step" -e "age-skip" -e "taste-age" e2e` prints nothing.

### U11. The one full test run (mechanical)

- **Executor:** OpenClaw. Run once, with nothing else running on the machine.
- **Goal:** one full proof of the branch.
- **Dependencies:** U1-U10 committed.
- **Steps:**
  1. `DATABASE_URL=pglite:data/pglite-full PW_PORT=4327 bash scripts/gate.sh --full`. It runs the unit suite, the eval gate (golden, age and about properties on the full copy; needs the local model, `npm run model:fetch` once if it is missing) and the e2e specs (their server uses its own fixture database). Never use port 4310 or any folder outside the worktree.
  2. For each failed e2e spec, run it alone once: `PW_PORT=4327 bash scripts/e2e.sh e2e/<file>.spec.ts`.
  3. Read logs only with `grep -nE "✘|Error|expected" <log> | head -40`.
  4. `npm run eval:about -- --dir data/pglite-full` and the three golden commands of the evaluation section; keep their printed tables.
- **Report** (to the orchestrator, not a file): the `PASS` line or three buckets: pass, flake (passes alone), real (fails alone, with the test name and its first error line); the about table and gate line; the three golden P@5 values.
- **Test expectation:** none — this unit runs checks and changes no file.
- **Verification:** the report exists; only "real" failures go back to Opus as a fix brief naming the test.

### U12. README, CHANGELOG, screenshots (mechanical)

- **Executor:** OpenClaw. Runs after U11 passes.
- **Goal:** documentation matches the shipped behaviour and the measured numbers.
- **Dependencies:** U11.
- **Inputs:** `eval/reports/about.json` from U11; the tuned weights (or the defaults 0.1 / 0.1 / 0.04 / 10) from "Deviations"; the measured facts of this plan (intensity on all 12,000 films, Gentle keeps 4,800 and Some tension 9,600, the genre and era counts).
- **Files:**
  - `README.md`:
    - "What it does": one bullet on the About you screen and the starting-point sentence.
    - "How the algorithm works": one paragraph: never genres and the intensity ceiling are filters, loved genres and eras are small terms that fade with ratings, an explicit request wins.
    - "Quality": a new "About you" table under "Age prior" with one row per profile: never pass rate, explicit untouched, loved share (answers / empty), ceiling pass rate, fade (0 / 10 / 40), copied from `about.json`.
    - "Limitations": "the About you answers are recommendation inputs, not a parental control" and "an admin backup download contains the About you answers and the year of birth".
    - "Screenshots": add `about-phone.webp` with alt text "The About you screen on a phone".
  - `CHANGELOG.md`, `## [Unreleased]`: Added (About you screen, starting-point sentence on Taste and Stats, never genres, intensity ceiling, stated priors, `eval:about`); Changed (the year step became part of About you; the Taste screen's year field moved into the form).
  - `.github/assets/about-phone.webp` (new) and `.github/assets/taste-phone.webp` (replaced).
- **Screenshot setup:**
  - Copy the full catalog: `cp -R data/pglite-full /tmp/cm-shots-db` (no server holds it).
  - `npm run build` and `npm run start` with `PORT=4337`, `NEXT_DIST_DIR=.next-shots`, `DATABASE_URL=pglite:/tmp/cm-shots-db`.
  - Viewport 390×844, device scale 2, light theme, WebP.
  - `about-phone.webp`: a fresh profile on `/onboarding`, with Partner, Comedy and Drama loved, Horror never, 1990s–2000s and Some tension chosen, scrolled to the top.
  - `taste-phone.webp`: the same profile after Continue, with the summary block and the first tiles visible.
  - Stop the server and delete `/tmp/cm-shots-db` and `.next-shots` afterwards.
- **Test expectation:** none — documentation and images only.
- **Verification:** `bash scripts/gate.sh` prints `PASS` (it includes the PII scan). Every number in the README "About you" table matches `eval/reports/about.json`.

---

## Verification Contract

| Check | Command | Expected | When |
|---|---|---|---|
| Quiet gate | `bash scripts/gate.sh` | `PASS` | every unit |
| Identity, fixture | `node_modules/.bin/vitest run src/engine/__tests__/no-viewer-identity.test.ts src/engine/__tests__/no-about-identity.test.ts` | passed | every unit from U1 |
| Snapshots frozen | `git log --format=%h -- src/engine/__tests__/fixtures/no-about-snapshot.json \| wc -l` and `git diff --quiet origin/main -- src/engine/__tests__/fixtures/no-viewer-snapshot.json` | `1`; exit 0 | U4, U11 |
| Golden, empty answers | `npx tsx src/eval/run.ts --dir data/pglite-full --set main` / `relevance` / `mood` | engine P@5 0.642 / 0.560 / 0.433 | U6, U11 |
| About properties | `npm run eval:about -- --dir data/pglite-full` | A1-A6 and A9 OK, one gate line | U6, U11 |
| Full gate and specs | `DATABASE_URL=pglite:data/pglite-full PW_PORT=4327 bash scripts/gate.sh --full` | `PASS` | U11 only |

- **Data rule:** `data/pglite-full` is a worktree copy that no server holds; any CLI on it applies migration 0005. Never open port 4310 or a folder outside the worktree.
- **Proof each unit returns:** the `PASS` line, the names of new and changed tests, and for U6 and U11 the printed tables.

---

## Definition of Done

- **Screen:** a fresh profile sees About you first; Continue saves every answered question and up to three Loved ratings; Skip saves nothing; neither shows again; edit mode opens from Taste and Stats; 390 px has no sideways scroll; every control is at least 44 px; both themes.
- **Storage and privacy:** PR1-PR8 pass; migration 0005 test passes; 0000-0004 unchanged; admin shows only "Filled".
- **Engine:** both identity tests pass; golden 0.642 / 0.560 / 0.433; A1-A6 and A9 pass on the full copy; the reason lines appear only under KTD10; the two chips show.
- **Taste and Stats:** the grid and chips follow the answers; the summary sentence or the invitation shows on both screens.
- **Global:** no new dependency; all copy in `src/i18n/en.ts`; README and CHANGELOG updated; the diff has no abandoned-attempt code, no unused export and no commented-out code; "Deviations" at the end of this plan records the eval table, tuned weights and any change made during the work.

---

## Risks

| # | Risk | Decision |
|---|---|---|
| 1 | Scores drift with empty answers. | `stated` undefined when unset (KTD5); new components only when an answer applies; two frozen snapshots and the golden numbers (KTD14). |
| 2 | A never genre or Gentle empties a mood: "Scary" without horror has 12 films with fit ≥ 0.5, and 0 with Gentle and never thriller. | Accepted as the owner's "never": the engine returns the best remaining fits and the chips "Without horror" and "Gentle only" say why (R20). |
| 3 | An answer leaks (log, export, LLM, local storage, admin). | PR1-PR8 as tests; private reason facts never reach the LLM (KTD10). |
| 4 | The fade is too slow or too fast. | Fixed curve (KTD8), A6 blocking, tuning bounds for the weights only. |
| 5 | Narrow loved genre × era combinations (animation × 1970s-80s = 2 films) leave a thin first tier. | Tiered fill to 30, then today's list (KTD11). |
| 6 | Existing profiles get a forced screen. | Trigger needs no answers, no year and no flag; a profile that saw the year step has the flag (R1); invitation instead (R24). |
| 7 | A stored `about` value with an old or broken shape. | zod on read; an invalid value reads as null (KTD1). |
| 8 | `useSearchParams` forces a Suspense boundary and breaks the static build. | Edit mode reads `window.location.search` in the load effect (KTD16). |
| 9 | The partner and friends leans are heuristics on tone and pace. | Weight 0.04 at most 0.02 per film, no reason line, reported by A8. |
| 10 | D1 and D2 let a never genre through on explicit requests. | Only for a named genre or the seed's own genres; the chip shows which never genres still apply. |
| 11 | Extra counterfactual ranks slow a request. | At most two extra in-memory passes, only when a stated term applies. |

---

## Sources

- `.docs/todo.md`, section "Director decisions of 2026-12-02": A1-A10 (outside the worktree, main checkout).
- `.docs/plans/2026-11-29-taste-ratings-badges-age-plan.md`: the year step, `PATCH /api/v1/profile`, `namesTopic` (its "Deviations"), the age priors, `eval:age`, the identity snapshot pattern and the UI hooks reused here.
- `.docs/solutions/logic-errors/request-first-taste-second-2026-11-16.md`: why stated terms touch `score` and never `fitScore` (KTD8).
- `.docs/solutions/best-practices/add-a-new-title-kind-without-moving-scores-2026-11-25.md`: checksum and identity pattern (U1).
- `.docs/solutions/best-practices/golden-set-discipline-2026-11-16.md`: golden sets fixed; the about set is rule-based (eval section).
- `.docs/solutions/database-issues/pglite-single-connection-per-data-folder-2026-11-16.md`: the data rule.
- `.docs/solutions/build-errors/next-build-overwrites-served-build-folder-2026-11-25.md`: separate `NEXT_DIST_DIR` for screenshots (U12).
- Code: `src/engine/score.ts` (`scoringContext` implicit rule), `src/engine/recommend.ts` (`withoutEra` counterfactual), `src/engine/filters.ts`, `src/server/candidates.ts` (`suitabilitySql`, `filterSql`), `src/server/parse-text.ts` (`textGenres`, `namesTopic`, `nothingRead`), `src/server/films.ts` (`onboardingFilms`), `src/server/themes.ts`, `src/eval/age.ts`, `src/components/Onboarding.tsx` (`FilmSearch`), `src/components/visitor.ts`.

---

## Deviations

Recorded during the work (the eval table, tuned weights, and any change from this plan).

Part A (U1-U6): see "Deviations" and "eval:about" in "API and engine as built (part A)" below. No weight was tuned.

---

## API and engine as built (part A)

This is the state on `feat/about-you` after U1-U6, for part B (U7-U8) and the mechanical units. Where it disagrees with the sections above, this section wins.

### Answer shape

```ts
// src/server/about-answers.ts (client-safe: types and constants only)
interface AboutYou {
  watchWith: Array<'alone' | 'partner' | 'kids' | 'friends'>;
  lovedGenres: GenreTheme[]; // at most MAX_LOVED_GENRES (5), in the viewer's order
  neverGenres: GenreTheme[]; // never one of lovedGenres
  eras: Array<'classics' | '1970s_80s' | '1990s_2000s' | '2010s_now'>;
  intensity: 'gentle' | 'some_tension' | 'anything' | null;
}
// GenreTheme: action, comedy, drama, science_fiction, horror, thriller, romance, animation, documentary, crime, fantasy
```

- `src/server/about-answers.ts`: `AboutYou`, `GenreTheme` (re-export), `MAX_LOVED_GENRES = 5`, `MAX_LOVED_FILMS = 3`, `EMPTY_ABOUT` (frozen), `isEmptyAbout(a)`.
- `src/engine/about.ts` (pure, client-safe): the option lists `WATCH_WITH`, `ERA_IDS`, `INTENSITIES` in display order, and `ERA_YEARS`: classics to 1969, 1970s_80s 1970-1989, 1990s_2000s 1990-2009, 2010s_now from 2010. `src/server/theme-ids.ts` holds `GENRE_THEME_IDS`.
- `src/server/about-store.ts` (server only): `aboutSchema` (strict zod), `normaliseAbout`, `loadAboutYou(db, profileId) → { birthYear, about }`, `statedOf(about)`.
- Storage: `profile.about jsonb`, null or an object (check `profile_about_object`), migration `drizzle/0005_about_you.sql`. A write is normalised: `watchWith`, `neverGenres` and `eras` in list order; `lovedGenres` keep the viewer's order; answers with nothing chosen are stored as null. A stored value that fails the schema reads as null.
- All the answer fields are required in a PATCH `about` object. To send "no answer", send an empty list or `intensity: null`.

### Endpoints

All routes keep `route()`, `cache-control: no-store`, the error envelope `{ error: { code, message, issues? } }` and the maintenance gate.

| Method and path | Request | Response | Errors |
|---|---|---|---|
| `GET /api/v1/profile` | — | `{ marked, tasteFilms, liked, minMarks, birthYear: number \| null, about: AboutYou \| null }` | — |
| `PATCH /api/v1/profile` | `{ birthYear?: integer 1900..current UTC year \| null, about?: AboutYou \| null }`, strict, at least one key. Only the given keys are written, in one UPDATE; `null` clears. | `{ marked, tasteFilms, liked, minMarks }`: neither the year nor the answers | 400 `invalid_json`; 400 `invalid_request` with `issues`; 500 `server_error` |
| `GET /api/v1/onboarding` | — | see below | — |
| `GET /api/v1/onboarding?pack=<themeId>` | — | `{ films: FilmView[], ratings }`; films of a never genre are left out | 400 `unknown_theme`; 404 `no_pack` (also for a never-genre theme) |
| `POST /api/v1/recommend` | unchanged | `understood.without?: GenreTheme[]`, `understood.ceiling?: 'gentle' \| 'some_tension'`; two new reason lines | unchanged |
| `GET /api/admin/profiles` | — | each row gains `aboutFilled: boolean`; no answer value | — |

- `invalid_request` issue paths (tested): `""` "expected birthYear or about" for `{}`; `about.lovedGenres` "at most 5 genres"; `about.<list>` "each value once" for a duplicate; `about.neverGenres` "a genre cannot be in both lists"; `about.<list>.<i>` (zod enum message) for an unknown value; `about.intensity` for an unknown or missing value; `about` for an unknown key (strict).
- A failed save logs the error "The profile could not be saved." without the year or the answers, and answers the generic 500.
- Admin reset of a profile sets `birthYear` and `about` to null. The marks export and import never carry `about`.

### GET /api/v1/onboarding

`{ films: FilmView[], ratings: FilmRating[], minMarks: number, birthYear: number | null, about: AboutYou | null, themes: ThemeOffer[] }`

- `films`: 30 films to rate, then any rated film not among them. Without loved genres and eras, the 30 are today's list. With them, `statedFilms` comes first: tier 0 holds films with a loved genre and a liked era (when both are given), tier 1 films with either one. Inside a tier the loved genres take turns in the viewer's order (films that match only an era take turns by era), each by `pop_pct desc, sitelinks desc, id`. Today's list fills the rest in its own order. Documentaries only when `documentary` is loved. Every query leaves out hidden films, films of a never genre and films that fail the age rule. Rated films are appended even with a never genre.
- `themes`: `orderThemes(themeOffers(...), about)`: loved genre themes in the viewer's order, then the decade themes of the liked eras (`classics`; `1970s`, `1980s`; `1990s`, `2000s`; `2010s`, `2020s`), then the rest in registry order. Never-genre themes are not offered. With `about: null` the order is today's.

### Inputs for the summary sentence (KTD13)

- `aboutSentence(about)` reads only the `about` object from `GET /api/v1/profile` or `GET /api/v1/onboarding`; it never needs `birthYear`.
- Copy that exists now (`src/i18n/en.ts`): `t.themes[g].label` and `t.themes[g].what` for the genres, `t.aboutYou.eras[id].{label, phrase}` for the eras, `t.understood.ceiling.{gentle, some_tension}`, `joinWords` from `src/i18n/index.ts`.
- Copy part B still adds, under `t.aboutYou` (not `t.about`, see Deviations): title, lead, the watch-with and intensity labels, `sentence(parts)`, `parts.*`, `edit`, `invite` and the rest of the screen copy listed in "Screen design".

### Reason lines and chips

- Facts (`ReasonFact` in `src/engine/types.ts`): `{ kind: 'loved_genre'; genre }` and `{ kind: 'liked_era'; era: EraId }`. A fact is added only when the ranking without that term (`aboutGenre = 0` or `aboutEra = 0`) leaves the pick out and the term is positive for the pick. `genre` is the first loved genre, in the viewer's order, that the film has. Order at the end of the facts: `loved_genre`, `liked_era`, then `era_fit` (still last).
- Lines (`src/server/reason-templates.ts`): `t.reasons.lovedGenre(t.themes[genre].what)` → "You said you love comedies"; `t.reasons.likedEra(t.aboutYou.eras[era].phrase)` → "You said you like the 1990s and 2000s".
- Private facts: `era_fit`, `loved_genre`, `liked_era` (`PRIVATE_FACTS` in `src/server/recommend-service.ts`). Their lines show on the cards, never reach the optional LLM, and a pick whose first fact is one is not reworded.
- `understood.without`: the never genres the request does not lift (stored list minus the genres the text names, the genre filter and the seed film's genres); absent when none or with no answers. `understood.ceiling`: the ceiling on a request that names no topic; absent otherwise.
- Chips (`src/components/UnderstoodChips.tsx`, after the suitability chip, not removable): `understood-without` → `t.understood.without(joinWords(labels))` ("Without Horror and Thriller"); `understood-ceiling` → "Gentle only" or "Some tension at most".

### Engine

- `RecommendProfile.stated?: StatedTaste` (set only when the profile has answers), `RecommendRequest.namedGenres?: string[]` (set by `readTopic` in `src/server/parse-text.ts`, shared by the rule parser and the LLM parser; "action" and "animated/animation/cartoon/anime" are named-only genres that never filter).
- Hard filters (engine `passesFilters` and the SQL mirror in `src/server/candidates.ts`): never genres per KTD6 with D1 and D2; the ceiling per KTD7 on implicit requests (Gentle: normalised intensity ≤ 0.25; Some tension: ≤ 0.75; without a mood row: Gentle needs a family-leaning genre and no horror, thriller, crime or war; Some tension needs no horror).
- Score terms (score only, never `fitScore`), on implicit requests: `statedGenre = aboutGenre × shrink` for a film with a loved genre, `statedEra = aboutEra × shrink` for a film in a liked era, `shrink = aboutHalfRatings / (ratedCount + aboutHalfRatings)`; stated eras set the age era weight to 0 (the kids terms stay); `company = aboutCompany × companyLean` on a solo implicit request with an answer other than `alone`, not faded.
- `ENGINE_VERSION = 'engine-4'`.

### Final weights

`aboutGenre 0.1`, `aboutEra 0.1`, `aboutCompany 0.04`, `aboutHalfRatings 10`: the starting values. No tuning: every blocking property passed at these values.

### eval:about

`npm run eval:about -- --dir data/pglite-full` (catalog of 12,000 films, local model loaded, so the explicit queries ran):

```
aboutGenre 0.1, aboutEra 0.1, aboutCompany 0.04, aboutHalfRatings 10
profile  never  explicit equal  naming  loved: answers / no loved / empty  ceiling  fade: 0 / 10 / 40   median year: answers / empty  company: answers / without  child  A1  A2  A3  A4  A5  A6  A7  A8  A9
empty    -      -               -       -                                  -        -                   1987 / 1987                   -                           -      -   -   -   -   -   -   -   -   -
couple   93/93  7/7             1/1     0.78 / 0.53 / 0.52                 60/60    0.78 / 0.77 / 0.68  1997 / 1987                   mean tone 0.42 / 0.44       -      ok  ok  ok  ok  ok  ok  ok  ok  -
family   93/93  7/7             -       0.27 / 0.12 / 0.05                 60/60    0.27 / 0.22 / 0.20  2013 / 1987                   kidsOk share 0.37 / 0.15    -      ok  ok  -   ok  ok  ok  ok  ok  -
noir     93/93  7/7             1/1     1.00 / 0.87 / 0.83                 -        1.00 / 1.00 / 0.93  1956 / 1987                   -                           -      ok  ok  ok  ok  -   ok  ok  -   -
friends  93/93  7/7             1/1     0.50 / 0.32 / 0.30                 -        0.50 / 0.47 / 0.38  1987.5 / 1987                 mean pace 0.52 / 0.49       -      ok  ok  ok  ok  -   ok  -   ok  -
child    -      7/7             -       -                                  -        -                   1976.5 / 1987                 -                           95/95  -   ok  -   -   -   -   -   -   ok
about A1-A6, A9: OK; A7, A8 (report only): A7 couple ok, family ok, noir ok; A8 couple ok, family ok, friends ok
```

- Properties as fixed in "Evaluation `npm run eval:about`". A1 and A4-A6 read the four adult answer profiles; A2 reads every profile with answers, the child too; A9 reads the child. `never` counts 93 picks: one explicit query returns fewer than five films for these profiles.
- The blocking properties also run in `src/eval/gate.ts` (`bash scripts/gate.sh --full`), after the age block.
- With empty answers the golden sets stay at main 0.642, relevance 0.560 and mood 0.433, and `eval:age` prints `age P1, P3 and P4: OK`.

### Deviations

- Commits are named in conventional style by content, not `feat(about): U<n> <title>`.
- `requestFocus` moved from `score.ts` to `weights.ts`, and `targetAxes` from `score.ts` to `moods.ts`, so `engine/about.ts` can import them without an import cycle through `score.ts`.
- `companyLean` lives in `src/engine/score.ts`, not `about.ts`: it needs `kidsOk` from `filters.ts`, which imports `about.ts`.
- `loadAbout` is `loadAboutYou(db, id) → { birthYear, about }` in `src/server/about-store.ts`, one query for both; `loadBirthYear` is removed.
- `readTopic(text, request)` in `parse-text.ts` sets `namesTopic` and `namedGenres`; the LLM parser calls it in place of its `namesTopic` line.
- Helpers not named in the plan: `ceilingOf(intensity)`, `implicitRequest(request)`, `withoutNeverSql(never)` (`candidates.ts`, used by the Taste grid and packs).
- The copy block is `t.aboutYou`, not `t.about`: `t.about` already holds the About CineMatch page. Part A added only `t.aboutYou.eras`; part B adds the rest there.
- Admin copy has a third key `aboutEmpty` ("—") beside `about` and `aboutFilled`.
- The PATCH failure message is "The profile could not be saved." (it covers the year and the answers).
- `era_fit` stays the last fact, after `loved_genre` and `liked_era` (engine invariant 11). `era_fit` and `liked_era` never come together: stated eras set the age era weight to 0.
- The A5 synthetic case (intensity 3 under Gentle, comedy without a mood row) is tested in `src/engine/__tests__/about.test.ts`, where `withinCeiling` lives; the eval reads that function.

---

## UI as built (part B)

The state on `feat/about-you` after U7-U8, for U9-U12. Where it disagrees with "Screen design" or the unit texts above, this section wins.

### Components and files

| File | What it is |
|---|---|
| `src/components/AboutYou.tsx` | `AboutYou({ initial: { birthYear, about }, mode: 'first' \| 'edit', onDone(result: 'saved' \| 'skipped' \| 'cancelled') })`: the form with its own page head (eyebrow, the page's one `h1`, one lead line). Save order: one `PATCH /api/v1/profile { birthYear, about }` (always both keys; an empty year field sends `birthYear: null`), then each chosen film through `rateFilm(id, 'loved')`, one at a time; each summary goes to `rememberSummary`. The questions are `inert` while saving. A failed PATCH keeps everything; a failed film keeps the films not saved yet, and Skip or Cancel after that saved PATCH reports `saved`, so Taste reloads the stored answers. Continue/Save and Skip set the browser flag; Cancel without a saved PATCH does not. `onDone` is not called once the form is unmounted. |
| `src/components/AboutSummary.tsx` | `AboutSummary({ about, onEdit? })`: the starting-point block. With `onEdit` the action is a button (Taste); without it, a `next/link` to `/onboarding?about=edit`. |
| `src/components/about-sentence.ts` | `aboutSentence(about: AboutYou \| null): string \| null`, the fixed template; null for null or empty answers. |
| `src/components/ChoiceChips.tsx` | A fieldset of toggle chips (`legend`, `options`, `selected`, `disabled?`, `onToggle`, `testId`, `note?`). `note` renders inside the legend, after a space. |
| `src/components/FilmSearch.tsx` | Title search extracted from `Onboarding.tsx`, same behaviour there. Props: `label`, `labelShown?`, `placeholder`, `action`, `actionLabel(title)`, `doneLabel`, `isPicked(id)`, `full?`, `onPick(film)`, `testIds?: { input, add }`. Enter in the input does nothing, so it never sends the About you form around it. |
| `src/components/RadioGroup.tsx` | Now takes `value: T \| null` (nothing checked) and `testId?`; every radio input carries `data-value`. Tonight is unchanged. |
| `src/components/Onboarding.tsx` | Three views after the GET: `about-first`, `about-edit`, `grid` (see Flow). It renders the Taste head (`TasteHero`: eyebrow `t.nav.taste`, `h1#onboarding-title` `t.onboarding.title`, lead `t.onboarding.lead`) with the skeleton, the error state and the grid, never with the form. |
| `src/app/(pages)/onboarding/page.tsx` | Renders only `Onboarding`; the head moved into it. The skeleton and the Taste head are still in the server HTML, so the first paint is unchanged. |
| `src/components/visitor.ts` | `ABOUT_ASKED_KEY = 'cinematch.ageAsked'` (same key as before), `aboutAsked`, `markAboutAsked`, `forgetAboutAsked`, `showAboutStep({ birthYear, about }, asked)`. |
| `src/components/BirthYearField.tsx` | History only now: `BirthYearField({ initial })`, container `history-age`; no step mode, no Skip, no `onDone`. `birthYearError` is shared with the form. |
| `src/styles/controls.css` | `.choice-question`, `.choice-note`, `.choice-chips`, `.choice-chip`. |
| `src/styles/screens.css` | `.about-step`, `.about-head` (a `.hero.hero-compact` without bottom padding: the grid gap is its space), `.about-form`, `.about-questions` (`display: contents`, only the `inert` wrapper), `.about-pair`, `.about-year` (label above; input and error side by side, the error within the input's height), `.about-film-list`, `.about-bar`, `.about-status`, `.about-summary`; `.age-step` is gone. |

### Hooks and accessible names

Scope every chip by its question container, for example `page.getByTestId('about-loved').locator('[data-testid="about-chip"][data-value="comedy"]')` or `page.getByTestId('about-loved').getByRole('button', { name: 'Comedy' })`.

| Part | Hooks | Accessible name / text |
|---|---|---|
| Screen | `about-step`, `data-mode="first" \| "edit"`, `aria-labelledby` its `h1`; the head is the `.hero` inside it | eyebrow `t.aboutYou.eyebrow` "About you"; h1 `t.aboutYou.title` "First, a little about you" / `t.aboutYou.editTitle` "Edit what you told us"; lead `t.aboutYou.lead` "All optional. The answers stay on this machine.". While the form shows, the page has this one `h1` and no Taste head. |
| Year | container `about-year`; input `about-year-input`; error `about-year-error` (only while shown) | label `t.age.label` "Year of birth"; placeholder `t.age.placeholder`; error text `t.age.errors.*`, shown only when the field is left (blur) or on Continue/Save, hidden again while typing; the input gets `aria-invalid="true"`; Continue/Save with a bad year also moves focus to it and keeps every other answer |
| Watch with | fieldset `about-watch`; chips `about-chip` with `data-value` `alone`, `partner`, `kids`, `friends`; `aria-pressed` | legend `t.aboutYou.watchWithLegend`; chips `t.aboutYou.watchWith.*` |
| Loved genres | fieldset `about-loved`; 11 `about-chip` (`data-value` = genre id); count `about-loved-count` (`aria-live=polite`) | legend `t.aboutYou.lovedLegend` + " " + `t.aboutYou.lovedCount(n, 5)` ("Genres you love 2 of 5 chosen": match the group name by substring, not `exact`); chips `t.themes[g].label`. At 5 chosen the other chips are `disabled`; a never genre is `disabled` here. |
| Never genres | fieldset `about-never`; 11 `about-chip` | legend `t.aboutYou.neverLegend`; a loved genre is `disabled` here |
| Eras | fieldset `about-eras`; 4 `about-chip` (`classics`, `1970s_80s`, `1990s_2000s`, `2010s_now`) | legend `t.aboutYou.erasLegend`; chips `t.aboutYou.eras[id].label` |
| Intensity | fieldset `about-intensity`; native radios with `data-value` `gentle`, `some_tension`, `anything` (none checked until chosen); the tap target is the `.segment` label | legend `t.aboutYou.intensityLegend`; radios `t.aboutYou.intensity.*` ("Gentle", "Some tension", "Anything"); `getByRole('radio', { name })` and `check()` work |
| Films | container `about-films`; input `about-film-search`; result buttons `about-film-add` (disabled once picked, and all off at 3 chosen); chosen rows `about-film` with `data-film-id`; `about-film-remove` | input label `t.aboutYou.films.label` "Up to three films you love"; placeholder `t.aboutYou.films.placeholder`; add `t.aboutYou.films.addLabel(title)` (visible `add` / `added`); remove `t.aboutYou.films.removeLabel(title)`; no results `t.onboarding.searchEmpty` |
| Bar | `about-bar` (sticky); `about-continue` (submit); `about-skip`; `about-status` (`role=alert`, hidden while empty) | Continue `t.aboutYou.continue` / Save `t.aboutYou.save`, "Saving…" with `aria-busy=true` while saving; Skip `t.aboutYou.skip` / Cancel `t.aboutYou.cancel`; errors `t.aboutYou.failed`, `t.aboutYou.filmsFailed` |
| Summary | `about-summary` with `data-state="filled" \| "invite"`; `about-summary-text`; action `about-edit` | heading `t.aboutYou.summaryTitle`; text `aboutSentence(about)` or `t.aboutYou.inviteLead`; action `t.aboutYou.edit` "Edit" / `t.aboutYou.invite` "Tell us about you" |

The Taste page shows the summary as the first child of `.onboarding`, above the theme chips. The invitation for an existing profile is the same block with `data-state="invite"`.

### i18n keys (`t.aboutYou`)

`eyebrow`, `title`, `editTitle`, `lead`, `watchWithLegend`, `watchWith.{alone, partner, kids, friends}`, `lovedLegend`, `lovedCount(n, max)`, `neverLegend`, `erasLegend`, `eras[id].{label, phrase}` (part A), `intensityLegend`, `intensity.{gentle, some_tension, anything}`, `films.{label, placeholder, add, added, addLabel(title), remove, removeLabel(title)}`, `continue`, `skip`, `save`, `cancel`, `saving`, `failed`, `filmsFailed`, `summaryTitle`, `sentence(parts)`, `parts.{loved(what), never(what), eras(phrases), intensity.{gentle, some_tension, anything}, watchWith(who), with.{alone, partner, kids, friends}}`, `edit`, `invite`, `inviteLead`. Removed: `t.age.skip`. Kept and still used by History and the form: `t.age.{title, optional, why, label, placeholder, save, remove, saved, removed, failed, errors}`.

### Removed hooks and what replaces them

| Removed | Replacement |
|---|---|
| `age-step` (the year step container) | `about-step` with `data-mode="first"` |
| `age-skip` (Skip on the year step) | `about-skip` inside `about-step` |
| `taste-age` (year field on Taste) | none on Taste: the year is in the form (`about-year-input`, saved with `about-continue`), and on History (`history-age`) |
| `birth-year-input`, `age-save`, `age-remove` inside `age-step` / `taste-age` | still exist, only inside `history-age` |

These e2e specs use the removed hooks and fail until U10 updates them: `e2e/onboarding.spec.ts`, `e2e/picks.spec.ts`, `e2e/seen.spec.ts`, `e2e/tap-targets.spec.ts`, `e2e/taste-age.spec.ts`, `e2e/admin-profiles.spec.ts`.

### Flow

- **Heads:** the skeleton, the error state and the grid show the Taste head; the form shows its own About you head in the same place instead. Each view has one `h1`. Leaving the form (Continue, Skip, Save, Cancel) moves focus to the Taste `h1` once the grid is back.
- **Fresh profile** (no answers, no year, flag `cinematch.ageAsked` absent): `/onboarding` shows the Taste head and the skeleton, then `about-step` (`first`), whose head takes the Taste head's place. Continue: PATCH, films, flag set, then the Taste data reloads (films, chips, packs follow the answers) and the grid shows with the summary. Skip: flag set, no request, grid with the invitation. Neither shows the form again in this browser.
- **Existing profile** (answers, or a year, or the flag): the grid shows at once with the summary or the invitation; no forced screen.
- **Edit**: `about-edit` on Taste, or the URL `/onboarding?about=edit` (read from `window.location.search` after the GET), opens `about-step` (`edit`) with the stored answers and year and an empty film list; focus moves to its heading. Save reloads the Taste data and returns to the grid; Cancel returns without saving. Both scroll to the top and replace the URL with `/onboarding`. Emptying the year field and saving removes the year.
- **Reset** (History): `forgetAboutAsked()` runs, so the fresh profile is asked again.

### Measured on a production build (390x844 and 1440x900, light and dark, catalog `data/pglite-full`), before the head moved into the form

- 390 px, empty form: `scrollWidth` 390 = `clientWidth` 390; the `about-step` section is 1040 px tall (page 1387 px); 0 controls under 44 px; the sticky bar (73 px) is in the viewport at scroll top and bottom. With answers, five loved genres, search results and one chosen film: 0 controls under 44 px, no sideways scroll.
- At 390 px the eleven genre chips wrap to three rows unchosen (a chosen chip gains a check and can push a fourth row); eras take two rows.
- 1440 px: `about-year` and `about-watch` share a row (both top 390 px); `about-eras` and `about-intensity` share a row.

### Deviations from "Screen design"

- The sticky bar holds Skip/Cancel and Continue/Save on one row at every width (Continue takes the rest of the row on a phone), not stacked: about 56 px less of the phone screen covered.
- The form is at most 60rem wide and left-aligned with the page hero and the Taste grid, not centred.
- No help lines and no intensity hints, to keep each question to a label and its controls; the lead is one line.
- The summary block has the title and the action on one row and the sentence across the full width below; the action is a text link-button (44 px tall and wide).
- The page hero does not stay while the form shows: the form's head (eyebrow "About you", `h1`, one lead line) replaces the Taste head, so the step reads as getting acquainted and the page keeps one `h1`. A fresh profile sees the Taste head with the skeleton for the length of the GET, then the About you head in its place.
- Copy keys are flat where the plan nested a `legend` next to an id map (`erasLegend` beside `eras`, `intensityLegend` beside `intensity`, and so on), because `eras` is typed as a map of era ids.

### For Stats (U9)

- Reuse `AboutSummary` from `src/components/AboutSummary.tsx` without `onEdit`: it renders the sentence or the invitation and a link `href="/onboarding?about=edit"` with test id `about-edit`. It is a complete block with its own border and heading ("Your starting point"); wrap it in a plain `<div data-testid="stats-about">`, not another `stats-section` panel.
- Data: `GET /api/v1/profile` answers `{ marked, tasteFilms, liked, minMarks, birthYear, about }`; pass only `about` (`AboutYou | null`, type from `src/server/about-answers.ts`). Never pass or show `birthYear`.
- Copy for the tests: `t.aboutYou.inviteLead` and `t.aboutYou.invite` (the U9 text above says `t.about.*`; that block is the About CineMatch page). The filled text is `aboutSentence(about)` from `src/components/about-sentence.ts`.

---

## Fixes after the full run

Two findings of the full run, fixed on `feat/about-you`. Where this section disagrees with the sections above, it wins.

### G1. Four whole films on the first Taste screen of a phone

- Cause: the starting-point block (a title row and a sentence of up to three lines, about 125 px) sat between the Taste head and the theme chips. At 390x844 the first film tile started at 525 px and only one row of two films was whole above the bar.
- As built, below 640 px only (wider screens are unchanged):
  - The grid view renders `TasteHero withSummary`: the lead is `visually-hidden-narrow`, so screen readers still read it. The skeleton and error views keep the visible lead, so the About you head is still no taller than the Taste head it replaces.
  - Taste renders `AboutSummary compact` (class `about-summary-compact`): the heading "Your starting point" is `visually-hidden-narrow` and still names the section; the text and the action share one row; a sentence shows two lines at most (`line-clamp: 2`) while the whole sentence stays in `about-summary-text` for screen readers; the block has 8 px padding above and below and is 62 px tall in both states.
  - The invitation is the same one-row block. Its copy is shorter, so it fits two lines beside "Tell us about you": `t.aboutYou.inviteLead` is "Give your first picks a head start."
  - Stats passes no `compact` and keeps the roomy block with its visible heading.
- Measured on a production build in Chrome, catalog `data/pglite-full`, at 390x844, light and dark, both with a long sentence (two loved genres, one never genre, one era, an intensity and a company) and with the invitation: first film tile at 408 px, 4 whole tiles above the bar (bar top 707 px), `scrollWidth` 390 = `clientWidth` 390, 0 controls under 44 px, Edit 44x44, "Tell us about you" 139x44. At 1440x900: 20 whole tiles once the grid is scrolled to its first row.
- Tests: `e2e/taste-age.spec.ts` runs the four-films check with the summary and with the invitation, in both themes, and also checks the section's accessible name, the whole text and the 44 px action. `e2e/about-you.spec.ts` compares the About you head with the Taste head shown with the skeleton (it holds the `/api/v1/onboarding` response while it measures), because the grid's Taste head no longer has a visible lead on a phone.

### G2. "Kids" is a real family lean (replaces decision A4 and KTD9 for Kids)

- Family film (`familyFilm` in `src/engine/filters.ts`): a film that passes the kids rule (`kidsOk`) and has a family-leaning genre (`familyLeaning`, the signal of `kidsFamily` and of `eval:age` P4). These are the films a child's own profile gets (kids filter) and prefers (`kidsFamily`). The family-leaning genre alone is not enough: measured with it alone, "cozy" for Kids kept Tootsie, Breakfast at Tiffany's and Sideways (R), "funny" kept The Full Monty and Dog Day Afternoon (both R), and "epic" gave The Mummy the kids line, because comedy and adventure are family-leaning genres. With the kids rule alone, In the Mood for Love (PG) got the kids line.
- Weight `aboutKids = 0.05`, component `withKids`, `StatedPrior.kidsWeight`: on a solo request that names no topic, a family film gets `aboutKids` when Kids is the only company and half of it when other company is chosen too (`alone` counts as other company); other films get 0. The lean does not fade with ratings. It never sets the kids filter. Requests with topic words, a named genre or a seed get no stated terms, as before.
- KTD8 for Kids: when the kids lean applies, the well-fitting sets of a bare mood (`moodFitSets`) hold the mood's best fits plus as many of the best-fitting family films (30, then 90), each group ordered by the same fit; the lean chooses between the groups. To make those family films candidates, `recommend` also asks the source for the candidates a child's own profile gets (the same query with the kids filter). The never genres and the intensity ceiling apply to both queries. Without Kids, or with empty answers, nothing changes.
- `companyLean` has no Kids part: `kids` counts as no lean, like `alone`, so Partner and Friends keep their share of the mean and their weight 0.04. The `company` component is present only with a Partner or Friends answer.
- Reason `{ kind: 'with_kids' }`, line "You said you watch with kids": only when the ranking with `aboutKids = 0` (which also drops the family group) leaves the pick out and the term is positive, so only on family films. Fact order: `loved_genre`, `liked_era`, `with_kids`, `era_fit`. It is a private fact, kept from the optional LLM.
- `ENGINE_VERSION` stays `engine-4`: that version is not on `main` yet, and every result echoes the weights, `aboutKids` included.
- `eval:about`: profile `parents` (the Couple answers with watch company partner and kids). Blocking A10: with Kids the only company, at least 0.60 of the generic top-5 picks are family films. A11: with Kids and other company, that share is above the same answers without Kids. A12: every pick with the kids line is a family film (generic and explicit picks). A13: with Kids, the mean requested-mood fit (the `mood` component) of the generic picks is at least 0.9 of the same answers' without Kids. Gate line `about A1-A6, A9-A13: OK; ...`. Tuning flag `--kids`, 0.02-0.4.
- Measured curve (family-film share and mean mood fit, with / without Kids; family: Kids only, parents: Kids and Partner):

  | `aboutKids` | family: family films | family: mood fit | parents: family films | parents: mood fit | A10 |
  |---|---|---|---|---|---|
  | 0.02 | 0.58 / 0.13 | 0.811 / 0.847 | 0.23 / 0.00 | 0.888 / 0.905 | FAIL |
  | 0.03 | 0.60 / 0.13 | 0.806 / 0.847 | 0.25 / 0.00 | 0.885 / 0.905 | ok, no margin |
  | 0.05 | 0.70 / 0.13 | 0.795 / 0.847 | 0.27 / 0.00 | 0.885 / 0.905 | ok |
  | 0.1 | 0.88 / 0.13 | 0.772 / 0.847 | 0.42 / 0.00 | 0.874 / 0.905 | ok |
  | 0.15 | 0.97 / 0.13 | 0.757 / 0.847 | 0.60 / 0.00 | 0.858 / 0.905 | ok |
  | 0.2 | 1.00 / 0.13 | 0.750 / 0.847 | 0.72 / 0.00 | 0.845 / 0.905 | ok |

  Chosen: 0.05, the smallest measured value that passes with a margin (0.10 above the floor).
- A13 floor 0.9: at 0.05 the lean keeps 0.939 of the mood fit for Kids only and 0.978 beside a partner. From 0.15, where nearly every pick is a family film, it keeps less than 0.9 (0.894 at 0.15, 0.885 at 0.2), and a family group taken from all family films regardless of fit keeps 0.864 at 0.15. So 0.9 lets the lean replace picks with family films that fit nearly as well, and fails when the lean starts to trade the mood for family films.
- Other effects at 0.05: family loved share 0.27 → 0.68 and fade 0.68 / 0.55 / 0.35 (family films are often animation or fantasy); family median year 2013 → 2014.5. Every other row is unchanged. With empty answers the golden sets stay at 0.642 / 0.560 / 0.433 and `eval:age` is OK.
- "Cozy" for Kids only, Animation and Fantasy, Gentle now gives It's a Wonderful Life, The Princess Bride, Freaky Friday, Mary Poppins and Happy Feet; "epic" gives The Empire Strikes Back, The Wizard of Oz, The Thief of Bagdad, Superman II and Enchanted.
