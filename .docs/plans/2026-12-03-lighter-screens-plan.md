---
title: Lighter Screens and First Impressions - Plan
type: feat
date: 2026-12-03
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Lighter Screens and First Impressions - Plan

## Goal Capsule

- **Objective:** a first-time visitor sees a calm, grown-up app: twelve moods on the first phone screen, five picks in about one phone screen, one true and specific reason line per pick, and every pick on one laptop screen. "Not this" changes one card, not five. The same films do not come back across moods in one visit. Rating packs hold one film per franchise and films of the pack's genre. Stats stop contradicting themselves. Picks with a rated profile come in well under a second.
- **Means:** a six-step type scale, three radii and three weights (KTD1); one selected treatment (KTD2); a server-built reason line from the existing engine facts (KTD3, KTD4); one compact card with a details disclosure (KTD5); a filters row (KTD6); client-held in-place replacement and a session exclusion list over the existing `exclude` parameter (KTD7, KTD8); a pack rule on the stored primary genre with a franchise cap (KTD9); a similarity scale cache keyed by the vector bytes (KTD10); request timeouts (KTD11).
- **Hard rule:** no change to which films the engine picks or their order for any request. Golden main 0.650, relevance 0.560, mood 0.433 stay. The identity snapshot files stay byte-identical. The top 5 of all 92 evaluation queries stay byte-identical (`data/plan-c/top5-before.json`).
- **Authority:** the decisions C0-C12 below win on product behaviour, as refined by "Refinements of the decisions". The KTDs win on mechanism.
- **Execution profile:** one pull request on branch `feat/lighter-screens`. Nineteen units in the order below. U1-U8 are the work agent, part A (tokens, card, reasons, first screen, laptop grid, states). U9-U15 are the work agent, part B (in-place replace, session exclude, packs, stats, speed, About you density). U16-U17 are an offline worker (Playwright specs, README, CHANGELOG, screenshots). U18 is one review with fixes. U19 is one full test run. Each unit U1-U17 ends with `bash scripts/gate.sh` printing `PASS` and one checkpoint commit `feat(screens): U<n> <title>`. A resumed run reads `git log --oneline main..` and starts at the first unit with no commit. Merging is not part of this plan.
- **Stop conditions:** stop and report if `cmp data/plan-c/top5-before.json <after file>` prints anything; if a file under `src/engine/__tests__/fixtures/` changes; if a golden P@5 moves; if `git diff --stat main -- src/engine src/eval` lists any file (P1 keeps the engine signature); if the C11 scratch check finds one non-identical response.

---

## Product Contract

### Summary

Three test passes and a first-time visitor's remark that the app looked childish led to thirteen decisions. This pull request changes screens, copy, layout, client behaviour, the films offered for rating, and the speed of one server stage. It does not change the ranking.

### Decisions (taken; do not revisit)

- C0. A grown-up look: smaller corner radii (cards and tiles about 8-10 px, pills stay round), no round icon bubbles on the mood tiles, a shorter type scale (about 6 sizes), nav labels at least 12 px. Sentence case stays. Keep the palette; reduce the area of the accent colour.
- C1. Compact pick card: five picks must not take six phone screens. One card shows the cover, title, year, runtime, one genre (the stored primary genre; when it is empty, the first bucket), one reason line and the actions; the plot excerpt and the rating row open on demand. Reason lines: a film-specific fact first; the same word pair on at most 2 of the 5 cards; no words that only restate the chosen mood. This changes the text of reasons, not the ranking.
- C2. First screen: moods first; "New here" is one line, not a card; the filters (who is watching, time, typed request) sit behind one row.
- C3. The sticky bottom bar no longer hides actions or search results (scroll padding).
- C4. Loading and error states with a timeout and Retry on History and My list, and on picks.
- C5. Laptop layout: the picks as a grid and the mood tiles sized for a wide screen. Not the History layout.
- C6. Clear selected states for chips, tiles and ratings.
- C7. About you density: "never want" and "eras" behind "More".
- C8. "Not this" replaces that one card in place (the other four stay), using the existing `exclude` parameter.
- C9. Rating packs: at most 1 film per franchise in a pack, and packs built from the stored primary genre (no South Park in a kids pack, no Borat under Documentary). This changes which films are offered for rating, not the picks.
- C10. Stats contradictions: "No ratings yet" shown under ratings; time watched counting "Not for me".
- C11. Speed with a profile: time the stages of one request with a rated profile on an idle machine; compute the taste vector when a rating is saved instead of on every request, with byte-identical picks (prove it).
- C12. The same films across moods in one session: the client passes the ids already shown for other moods in `exclude`; coming back to the same mood shows the same five again.
- Cut: one question per screen in About you; the History laptop layout. Later, not here (they change ranking): the weight of taste on bare moods; a line saying how many picks changed because of the ratings.
- Acceptance of the genre label on cards and of the rating packs against newly tagged data happens later, in the catalogue pull request's final test.

### Refinements of the decisions (decided)

These rules refine C1, C8, C9, C10 and C11. Each one is part of the unit named with it.

- P1 (C11, U13). **Cache the similarity scales; keep computing the taste vector per request.** Measured: the taste vector costs 2 ms of a 3,352 ms request; the scales of the 12 liked films cost 3,203 ms (about 266 ms each). Computing the taste vector at save time would save 2 ms and add a stale-vector risk, so it is not done. The cache key is a hash of the vector bytes (with the film flag), not a film id: the engine signature does not change, a re-embedded film misses on its own, and the same key caches the taste-vector scale. The cache checks itself: it keeps a stamp of the embedding table (row count plus newest change) and drops every entry when the stamp differs, so no write path has to clear it. It lives in memory. At start, after a short idle, the server warms the scales of the liked films of the stored profiles in the background as one batch; a rating tap adds no query. Proof: byte-identical picks with and without the cache for the 92 evaluation queries and for a profile with 30 ratings; the time before and after.
- P2 (C9, U11). **The Animation pack is the animation bucket.** Animation is a format, not a primary genre: the pack takes the films with `animation` in their buckets, whatever their primary genre. When Kids is the only About-you company answer, the pack holds family films only (`suitabilitySql({ kids: true })`); when Kids is one of several answers, family films come first, then the rest. South Park: Bigger, Longer & Uncut (age 17) is not in the pack of a Kids-only profile.
- P3 (C9, U11). **Primary-genre films first; fill from the other buckets only when fewer than 24 remain.** On the 48-film test fixture no genre has 10 films with that primary genre (drama 6), so the fill keeps genre packs in unit tests and browser specs. On the full catalogue a check asserts that the fill does not run for any genre with 24 or more primary-genre films.
- P4 (C10, U12). **Films rated "Not for me" stay counted.** A disliked film was still watched: it stays in "Films seen" and in "Time watched", and no note is added. C10 fixes only the "No ratings yet" line under a zero series split.
- P5 (C1, U3). **The card line also drops words that contradict the mood, and lines that only restate the request.** This is part of C1; U3 builds it. A mood word on an axis the mood sets is dropped in both directions: the same direction restates the mood (C1); the other direction contradicts it ("light tone" on The Substance under Edge of the seat). "In the spirit of <seed>", "Close to what you described" and the runtime line restate the request chips, so they stay in the details list and never lead the card line.
- P6 (C8, U9). **"Hide" uses the same in-place replacement as "Not this".** The replacement is the first film of the engine's recomputed five that is not already on the page, not a separate ranking.

### Measured, not changes

- C3 is mostly done: at the end of every main screen nothing sits under the tab bar (main has the tab bar height plus 48 px of bottom padding). What remains: film-search results open under the sticky bars. U7 fixes that and the new card details.
- C4 is half done: picks, History, My list and Stats already have a skeleton and an error state with Retry. What is missing is the timeout. U7 adds it.
- C9: "4 Marvel films in the first 10" is already gone. The first 10 of the Well-known list have no two films of one franchise; the first 30 have two Harry Potter films.
- C12: with an empty profile only 2 of the 60 mood picks repeat across moods (Lost in Translation, Apocalypse Now). The repeats grow with a profile and typed requests.
- Today's stored primary genres are often wrong (Avatar `animation`, Forrest Gump `comedy`, Blade Runner `crime`, Memento `horror`). The pack rule and the card genre follow the stored value; the catalogue pull request re-tags it (see Decisions, last line).

### Requirements

**C0 look and C6 selected states**
- R1. Six font sizes in the interface (12, 14, 16, 20, 28, 40 px); generated cover art keeps its own sizes.
- R2. Three radii: 4 px, 8 px, round pill. No round icon bubble anywhere.
- R3. Three weights: 400, 500, 600. No text above 600.
- R4. Nav labels 12 px.
- R5. One selected treatment (ink fill) for mood tiles, segmented controls, choice chips, theme chips, rating levels, "On your list" and the theme control.
- R6. The accent fills only the primary button, the Taste progress bar, the nav current marker, the wordmark and the skip link. It colours links and the focus ring.

**C1 card and reasons**
- R7. A collapsed card shows cover, title, year, runtime, one genre, one reason line, "Add to list", "Not this" and "More".
- R8. "More" opens the other reason lines, the plot excerpt, the source and TMDB credit, the rating row and "Hide".
- R9. The reason line leads with a film-specific fact: "Close to <film>, which you loved", else the director.
- R10. On one page no mood word set appears on more than 2 cards, and no line part appears on more than 2 cards.
- R11. No mood word sits on an axis the mood sets (P5).
- R12. Engine reason facts are unchanged; only text changes.

**C2 first screen and C5 laptop**
- R13. Phone 390x844, first visit: the first mood tile starts at y ≤ 220 and all 12 tiles end above the tab bar.
- R14. "New here?" is one line of at most 48 px.
- R15. The typed request, runtime and company sit in a panel behind one row; the row shows the current runtime and company.
- R16. Laptop 1440x900 after a mood tap: all 12 tiles and all 5 cards are inside the viewport; no mood label wraps.

**C3 bars and C4 states**
- R17. Film-search results and the card details never open under the sticky bars.
- R18. Picks time out after 30 s (90 s while the language model loads), lists and stats after 10 s; each shows the timeout copy and Retry.
- R19. A still-loading note shows after 8 s on picks and after 5 s on lists and stats.

**C7 About you**
- R20. "Genres you never want" and "Eras" sit behind "More questions"; it opens by itself when a saved answer is in it.

**C8 and C12 client behaviour**
- R21. "Not this" (and "Hide", P6) replaces only that card, in its slot, and keeps the other cards where they are.
- R22. Undo restores the film to its slot without a request.
- R23. A mood request leaves out the films shown for other moods in this visit; the same mood with the same limits shows the same five again.

**C9 packs, C10 stats, C11 speed**
- R24. No pack (genre, decade, classics, franchise, Well-known) has two films that share a series or franchise id.
- R25. A genre pack lists films with that primary genre first and fills from the other buckets only when fewer than 24 remain (P3). The Animation pack is the animation bucket; with Kids as the only company answer it lists only family films, with Kids among several answers family films first (P2).
- R26. Stats show a series split only when a series is rated, and no "No ratings yet." line under ratings.
- R27. Films rated "Not for me" stay in "Films seen" and "Time watched"; no note (P4).
- R28. A picks request with the 30-rating profile takes a median of at most 400 ms warm on an idle machine, with byte-identical responses (P1).

---

## Measured facts

All numbers come from a production build on port 4321 over a throwaway copy of `data/pglite-full`, installed Chrome through Playwright, load average 2.5-3.9 (a quiet machine). Scripts and outputs are in `data/plan-c/` (git-ignored): `m1-api.mjs` (reasons, timing, stats; `m1.json`), `m2-screens.mjs` (phone and laptop; `m2.json`), `m3-stats.mjs`, `m4-notthis.mjs`, `m5-stages.ts`, `m6-packs.ts` (`m6.out`), `m6b-animation.ts`, `m7-reasons.mjs`, `m8-directors.ts`, `m9-reason-rule.ts` (`m9.out`), `m10-profiles.ts`, `top5-freeze.ts`. Captures: `data/plan-c/shots/`.

**Phone 390x844**

| Measure | Value |
|---|---|
| One pick card | 721-747 px: cover 213, head 80, reason 22, more reasons 22, excerpt 67, source 44, actions and rating row 198 |
| Five picks | 3,754 px from the first card's top to the last card's bottom: 4.4 screens of 844 px (4.8 of the 779 px above the tab bar); page 5,812 px |
| First mood tile | y 602. Above it: masthead 0-64, eyebrow y 97 (19 px), title y 128 (41), lead y 184 (86, three lines), "New here?" banner y 294 (254), legend y 572 (19). One row of tiles (2 of 12) is fully above the tab bar |
| Home page | 2,158 px; 33 controls |
| End of each main screen | nothing under the tab bar on home with picks, search results, Taste grid, About you, History, My list, Stats, Similar |
| Bars over content | About you favourite search "Toy Story": all 3 result rows sit under the Skip/Continue bar (top y 707) and the tab bar (top y 779) |
| Controls under 44 px | 0 on all nine screens |
| Nav label | 11 px; tab 65x64 |
| About you / Taste grid | 1,293 px / 3,394 px |

**Laptop 1440x900**

| Measure | Value |
|---|---|
| Content | 1,180 px wide |
| Moods | a 360 px column; tiles 176x96; 7 of 12 labels wrap to two lines |
| Picks | 708 px wide (49 % of the screen): the first card 708x477 across, then four cards 342x699-724 in two columns; the fifth card ends at y 2,500; page 2,636 px (2.9 screens) |

**Token inventory** (home, picks, About you, Taste; computed styles; skip link and generated cover art left out)

- Font sizes: 15. 11, 12, 12.5, 13, 13.5, 14, 14.5, 15, 16, 18, 19, 22, 24, 28, 40 px. Cover art adds 10, 26, 27.5 and 33.6 px. The five stylesheets set 20 literal font sizes outside the tokens (3 of them cover monograms) and use `--text-3xl` twice.
- Radii: 6. 6, 10, 14, 16 px, 50 %, 999 px. Literal 14 px on `.mood`, `.segmented`, `.rating-choice-options`, `.toast`; 50 % on `.mood-icon`, `.state-icon`, `.badges-icon`.
- Weights: 6. 400, 500, 550, 600, 620, 650.
- Accent fills, phone home, first visit: "Teach it your taste" 9,272 px² and "Find films" 17,784 px² (8.2 % of the screen). After a mood tap: the selected tile's tint 16,032 px² and its icon bubble 1,156 px² (44,244 px² in all). The accent also colours the eyebrow, a 3 px rule on every reason line, links, the nav current item and the focus ring.

**Reasons** (12 moods, empty profile, 60 cards)

- 9 of 12 moods put the same word pair on 3 or more cards: Cozy 5 ("light tone and gentle"), Calm and beautiful 5 ("light tone and slow pace"), Make me laugh 3, Romantic 3, Adrenaline 3, Edge of the seat 3, Have a good cry 3, Dark and gritty 3, Epic adventure 3. Feel good, Scary and Make me think have 2. All five Cozy cards have the same first line.
- 97 of 118 axis words restate the mood (a word on an axis the mood sets, in the same direction); 21 sit on open axes; 0 contradict. With the 30-rating profile, The Substance under Edge of the seat says "light tone" (a contradiction).
- Words that only restate the mood: Cozy light tone, gentle; Make me laugh light tone, gentle, fast pace, simple to follow; Feel good light tone, gentle, simple to follow; Romantic light tone, slow pace; Adrenaline fast pace, intense; Edge of the seat dark tone, intense; Scary dark tone, intense, simple to follow; Make me think layered; Have a good cry slow pace, intense; Dark and gritty dark tone, intense; Epic adventure fast pace, light tone; Calm and beautiful slow pace, light tone.
- Director names exist for 58 of the 58 distinct picks and 11,998 of 12,000 films. Stored cast order is not billing order (The Princess Bride: André the Giant, Mark Knopfler), so cast is not used.
- The C1 rule simulated on the same picks (`m9.out`, 12 moods with an empty profile and 2 with the rated one): at most 2 cards per word set in every mood, 5 different lines in every mood, no restating word (the rule reads open axes only).

**Rating packs** (first 10 of each pack, no answers, no viewer rule; "off" = stored primary genre is not the pack's genre; "after" = the C9 rule simulated)

| Pack | Largest franchise group, before → after | Off-genre, before → after | Examples that leave the first 10 |
|---|---|---|---|
| Action | 1 → 1 | 10 → 0 | The Matrix, Gladiator, Pulp Fiction |
| Comedy | 3 (Pirates of the Caribbean) → 1 | 9 → 0 | Pulp Fiction, Back to the Future, three Pirates films |
| Drama | 1 → 1 | 9 → 0 | Forrest Gump, The Godfather |
| Science fiction | 1 → 1 | 2 → 0 | Avatar, V for Vendetta |
| Horror | 1 → 1 | 6 → 0 | The Silence of the Lambs, The Terminator |
| Thriller | 1 → 1 | 8 → 0 | Titanic, The Godfather |
| Romance | 1 → 1 | 9 → 0 | Titanic, Forrest Gump |
| Animation | 3 (The Three Caballeros, Fun and Fancy Free, Melody Time) → 1 | 2 → 0 | The Three Caballeros, Space Jam |
| Documentary | 1 → 1 | 3 → 0 | Borat, Once Upon a Time in America, District 9 |
| Crime | 2 (The Godfather, Part II) → 1 | 3 → 0 | V for Vendetta, Inception |
| Fantasy | 5 (Harry Potter) → 1 | 4 → 0 | The Terminator, Star Wars: Episode I |
| Well-known (first visit) | 1 → 1 (first 30: 2, Harry Potter 1 and 2 → 1) | — | Harry Potter and the Chamber of Secrets |

In all 24 films the largest group before is fantasy 8, science fiction 6, comedy 4, animation 4. South Park: place 24 before, place 14 after (primary `animation`, age 17); out with P2. Borat: out of Documentary (primary `comedy`). Catalogue films per primary genre: drama 1,872 … animation 66, family 39; 362 films have none.

**Speed** (a mood request, k 5)

| Measure | Value |
|---|---|
| Empty profile, 12 HTTP requests | median 139 ms (133-156) |
| 30 ratings (12 Loved, 10 OK, 8 Not for me: 20 shape the taste, 12 are liked), 12 HTTP requests | median 2,932 ms (2,648-3,633) |
| Stages in process, rated, 8 requests | total 3,352; `similarityScales` (13 references) 3,203; `candidates` 141; `loadProfile` with the taste vector 2; About-you read 0; liked films 1 |
| Stages in process, empty | total 143; `candidates` 139 |
| Scales alone | taste only 33 ms; taste plus 12 liked films 3,222 ms |
| Saving a reaction (with the `profile_taste` rewrite) | median 6 ms |
| Stored `profile_taste` against the request-path vector | byte-identical; max difference 0; `n_rated` 20 = 20 |

**"Not this" today** (reject card 2, the list is rebuilt with that film excluded)

| Mood | Other four in place | Other four still on the page |
|---|---|---|
| Cozy | 3 | 3 |
| Edge of the seat | 2 | 2 |
| Make me laugh | 1 | 3 |
| Epic adventure | 1 | 4 |

Excluding one film changes other places, so C12 must send the same `exclude` again to show the same five.

**Stats** (the 30-rating profile, no series): "Series ratings: Loved it 0 · 0 %, It was OK 0 · 0 %, Not for me 0 · 0 %, No ratings yet." sits right under "Film ratings: 12 · 40 %, 10 · 33 %, 8 · 27 %". Source: `RatingSplit` in `src/components/Stats.tsx` prints `t.stats.noRatings` for any split with only zeros and is always rendered for series. Time watched "3 d 1 h, 73 hours in all" includes the 8 "Not for me" films (1,331 min, 22 h). Source: `SEEN_KINDS = ['seen', 'love', 'dislike']` in `src/server/stats.ts` feeds both "Films seen" and the time.

**Hard rule baseline:** golden main 0.650, relevance 0.560, mood 0.433. `data/plan-c/top5-before.json` holds the P@5 lines and the engine top 5 of all 92 queries (48 main, 20 relevance, 24 mood); it is identical on `data/pglite-full` and the throwaway copy.

---

## Screen design

### Tokens (C0)

`src/styles/tokens.css` after this pull request:

| Token | Value | Use |
|---|---|---|
| `--text-xs` | 0.75rem (12 px) | nav labels, eyebrows, legends, field labels, hints, source and credit lines |
| `--text-s` | 0.875rem (14 px) | card meta and reason line, chips, help, notes, small buttons, list meta |
| `--text-m` | 1rem (16 px) | body, buttons, inputs, mood labels, plot excerpt, lead on a phone |
| `--text-l` | 1.25rem (20 px) | section titles, wordmark, card title on a laptop, lead from 640 px |
| `--text-xl` | 1.75rem (28 px) | page title on a phone, results title, stat values |
| `--text-2xl` | 2.5rem (40 px) | page title from 1000 px |
| `--weight-regular` / `--weight-medium` / `--weight-semibold` | 400 / 500 / 600 | body / buttons, chips, labels, nav, headings / card titles, stat values, wordmark |
| `--radius-s` | 4px | covers, skeleton blocks, small tags |
| `--radius-m` | 8px | buttons, inputs, cards, mood tiles, segmented trays, rating trays, banners, toasts, state boxes, panels |
| `--radius-pill` | 999px | chips, pills, progress bar, meters |

- Removed: `--text-3xl`, every `clamp()` font size outside cover art, `--radius-l`, the literal 14 px radii, `border-radius: 50%` (allowed only on `input[type='radio']`). The 2 px radii of the nav current marker become `0`.
- Mapping of today's literal sizes: wordmark 1.375rem → l; nav 0.6875rem → xs; `.help` 0.84375rem → s; `.search-input` 1.0625rem → m; `.mood-label` 0.9375rem → m; `.mood-hint` 0.78125rem → xs; `.chip` 0.8125rem → s; `.card-excerpt` 0.90625rem → m (it moves into the details); `.card-source` 0.8125rem → xs; `.film-tile-title` 1rem → m; `.seed-title` 1rem → m; `.suggestion-meta` 0.8125rem → xs; `.film-row-meta` 0.84375rem → s; `.prose p` 1.0625rem → m; `.source p` 0.9375rem → s; `.column-label` 0.6875rem → xs; `.card-index` is removed; `.lead` → m on a phone, l from 640 px.
- Weights: 650, 620 → 600; 560, 550 → 500. Display serif headings 500 (Newsreader), card titles 600.
- Cover art (`.cover*` selectors in `cards.css` and the thumb monograms in `screens.css`) keeps its own sizes: it is artwork.
- No icon bubbles: `.mood-icon` is a flat 18-20 px icon in `--ink-muted` (current colour when selected); `.state-icon` is a flat 32 px icon in `--ink-muted`; `.badges-icon` sits on a `--radius-m` square in `--surface-2`.
- The accent stays on: `.button` (the primary action, one per screen), `.progress-bar span`, the nav current marker (2 px line) and the current item's text, the wordmark reel, the skip link, links and `.tap-link` text, the focus ring. It leaves: `.eyebrow` (→ `--ink-muted`), the `.card-why` rule (removed), mood tile tint and icon bubble, choice-chip tint, Loved-it fill, "On your list" fill, earned badge icon and meter (→ `--ink`), Stats bars `.column-bar`, `.bar`, `.time-split-bar` (→ `--ink-muted`).
- Target: 0 px² of accent fill on the phone home screen, before and after a mood tap, while the filters row is closed.

### Selected state (C6)

One treatment for every selectable control:

| State | Background | Text and icon | Border |
|---|---|---|---|
| Not selected | `--surface` | `--ink` | 1 px `--rule-strong` |
| Hover, not selected | `--surface-2` | `--ink` | 1 px `--rule-strong` |
| Selected | `--ink` | `--bg` | 1 px `--ink` |
| Disabled | `--surface` | `--ink-muted` | 1 px dashed `--rule-strong` (no opacity; contrast ≥ 4.5:1) |
| Focus | as above | as above | 2 px `--accent` outline, offset 2 px (unchanged) |

Selectors: `.mood[aria-pressed='true']`, `.segment input:checked + span`, `.choice-chip[aria-pressed='true']`, `.theme-chip[aria-pressed='true']` (and its icon and count), `.rating-choice-option[aria-checked='true']` (all three levels; the Loved accent fill goes), `.action-primary[aria-pressed='true']`, `.theme-option:has(input:checked)`. Selected text on ink measures 15.1:1 (light) and 15.4:1 (dark). The state is never colour alone: the fill flips from light to dark.

### Compact card (C1)

Phone, card width 342 px (390 minus 2 x 24 px page padding):

```text
┌──────────────────────────────────────────────┐  1 px --rule, radius 8, padding 12, --surface, no shadow
│ ┌────────┐  The Apartment                     │  title: serif 18/22, weight 600, at most 2 lines
│ │ cover  │  1960 · 125 min · Romance          │  meta: 14/20 --ink-muted; ONE genre
│ │ 80x120 │  Directed by Billy Wilder · 94%    │  why: 14/20 --ink, at most 3 lines
│ │ thumb  │  critic score, 6 award wins        │
│ └────────┘                                    │  gap 12
│ [▢ Add to list        ] [👎 Not this] [More ⌄]│  44 px high, gap 8; Add flexes, the others size to text
└──────────────────────────────────────────────┘  collapsed height ≤ 216 px (typical 202)
  after "More" (the button reads "Less ⌃"):
│ Why this film                    12 --ink-muted
│ · 94% critic score, 6 award wins  14, one line per reason
│ The plot excerpt, in full …       16/24
│ From Wikipedia ↗ · Poster and rating from TMDB   12
│ Seen it? Rate it                  12
│ [♡ Loved it][😐 It was OK][☹ Not for me]   44 px tray
│ [Hide]                            44 px, quiet
```

- Cover: `FilmCover variant="thumb"` (a TMDB poster when stored, else the monogram; the title is not printed twice), 80x120, `--radius-s`.
- Genre: `genreLabel(film.primaryGenre ?? film.genres[0])`. `.card-genres` and the "01 / First pick" kicker go; the list stays an `<ol start>` so the order is still announced. Page 2 numbers come from `start`.
- Reason line: `why` from the server (KTD4); with no `why` (a search card without a person hit) the line is left out.
- Actions row: "Add to list" (`action-primary`, `data-action="watchlist"`), "Not this" (`data-action="not_this"`), "More" (`data-testid="card-more"`). The details hold "Hide" (`data-action="hide"`) and `RatingChoice` with its prompt.
- Laptop, card width 372 px in the grid: the same layout; the title is 20/24.
- Keyboard: tab order Add to list → Not this → More → (open) the source link → the rating group (one tab stop, arrows move) → Hide. Enter and Space toggle More. The focus stays on the More button when the details open or close.
- Screen reader: the card is `<article aria-labelledby="film-<id>">`; the title is `<h3 id="film-<id>" tabIndex={-1}>` (a focus target for C8). The reason line is `<p data-testid="film-why"><span class="visually-hidden">Why this film: </span>…</p>`. More is `<button aria-expanded aria-controls="card-details-<id>">More<span class="visually-hidden"> about <title></span></button>`. The details are `<div id="card-details-<id>" role="region" aria-label="More about <title>" hidden data-testid="card-details">`.
- Opening the details scrolls them into view with `block: 'nearest'` (C3).
- Skeleton: the same frame, an 80x120 block, three lines and a 44 px bar; five of them while loading.
- The same card serves Tonight, Similar and search results.

### First screen (C2)

Phone 390x844, first visit (target positions):

```text
y 0     masthead 64 (unchanged)
y 81    h1 "What fits tonight?" serif 28/34, weight 500        (eyebrow and lead hidden under 640 px)
y 123   first-run line, 44 px: "New here?  Teach it your taste  ·  Not now"
y 183   legend "Mood" 12 px --ink-muted
y 207   mood grid: 2 columns x 6 rows, tile 167x56, gap 8   → ends y 583
y 599   filters row, 44 px: [⚙ Describe it or set limits      Any length · Solo ⌄]
y 659   "Your five" + idle line
y 779   tab bar (fixed)
```

- First-run line (`data-testid="first-run"`, still shown or hidden by `data-visitor`): `<p class="first-run">New here? <Link class="tap-link">Teach it your taste</Link> <button class="link-button">Not now</button></p>`, 14 px, both controls at least 44 px high. `firstRunBody` is removed. A returning visitor sees the taste line instead (unchanged copy; "Edit" stays inline on the same line).
- Mood tile, under 640 px: a row of a flat icon (18 px) and the label (16/20, weight 500, up to 2 lines); min-height 56; padding 8 x 12; `--radius-m`. The hint stays in the button as `visually-hidden`, so the accessible name is unchanged ("Cozy Warm, gentle, low stakes").
- Mood tile, from 640 px: icon 20 px on top, label 16/20 on one line, hint 12/16 `--ink-muted` on one line; min-height 88; padding 12 x 14. 640-999 px: 4 columns.
- Filters row (`TonightFilters`): a full-width button `data-testid="filters-toggle"`, `aria-expanded`, `aria-controls="tonight-filters"`, 44 px, `--radius-m`, 1 px `--rule-strong`. Left: a sliders icon and "Describe it or set limits" (14, weight 500). Right: the summary (`data-testid="filters-summary"`, 14 `--ink-muted`) and a chevron. The summary is `<runtime> · <company>` (`Any length · Solo`, `≤ 100 min · With kids`); before the preset arrives it shows the runtime only.
- Filters panel (`id="tonight-filters"`, `role="group"`, `aria-label="Request and limits"`, `data-testid="filters-panel"`, `hidden` when closed): the free-text field (label "Or describe it" unchanged), the Runtime group, the Watching group with its preset note. It starts closed on every load. Typing and submitting keep it open. A runtime or company change re-runs the request on screen as today. Nothing about it is stored.
- The results heading on a phone: after a mood tap the page scrolls to "Your five" as today.

### Laptop (C5)

1440x900, content 1,180 px:

```text
y 0     header 64 (sticky)
y 88    h1 40/44 serif ............................. first-run line (right-aligned, same row)
y 160   ┌ rail 380 ──────────────┐ 40 ┌ results 760 ──────────────────────────────┐
        │ Mood                    │    │ Your five (28)   Understood chips           │
        │ tiles 2 cols, 186x88    │    │ grid 2 cols x 3 rows, card 372 x ≤ 204,     │
        │ 6 rows, gap 8           │    │ gap 16: [1][2] / [3][4] / [5]               │
        │ filters row 44          │    │ Five more (button, under the grid)          │
        └─────────────────────────┘    └─────────────────────────────────────────────┘
        tiles end ≈ y 752, filters ≈ y 812            cards end ≈ y 858
```

- `.tonight` from 1000 px: `grid-template-columns: 380px minmax(0, 1fr)`, gap 40. The hero is one row: the title left, the first-run line (or taste line) right; the lead shows under the title from 640 px only when it fits (it is the `.lead` of the page; on Tonight it is hidden from 1000 px to keep the row).
- `.card-list`: one column under a 600 px container width, two columns from 600 px (a container query on `.results`). The full-width first card goes.
- 640-999 px: one column page; tiles 4 columns; cards 2 columns.
- The same rules give Similar its rail and grid (it shares `.tonight`).
- Target: at 1440x900 after a mood tap with the filters closed, every tile and every card ends at y ≤ 900 and every `.mood-label` is one line.

### About you "More" (C7)

- Visible: year of birth, watch with, loved genres, intensity, favourite films.
- Behind a disclosure button under the loved genres: `data-testid="about-more"`, "More questions" with a hint "Genres you never want, eras" (12 `--ink-muted`), `aria-expanded`, `aria-controls="about-more-panel"`. The panel (`data-testid="about-more-panel"`) holds the never-want chips and the eras chips. Collapsed, they are not rendered.
- The panel opens by itself on load when the saved answers have a never genre or an era. Collapsing keeps the chosen answers; Continue or Save stores them as today.
- Target: About you on a phone ≤ 1,000 px high when collapsed (1,293 px today).

### Loading, empty and error states (C4) and bars (C3)

| Screen | Loading | Still loading | Error and timeout | Empty |
|---|---|---|---|---|
| Picks (Tonight, Similar) | five card skeletons, "Picking five films…" (or the model line) | after 8 s: "Still working. This can take a few more seconds." (`data-testid="state-slow"`) | `role="alert"`, `data-testid="picks-error"`: title "Something went wrong", the message, "Try again". Timeout at 30 s (90 s with the model line): "This is taking too long. Check the connection and try again." | unchanged (series, did you mean, unclear, nothing fits, no more) |
| History, My list | row skeletons, "Loading your films…" (today) | after 5 s: the same still-loading line | `data-testid="lists-error"`: "Your lists did not load." or the timeout line at 10 s, "Try again" | unchanged |
| Stats | tile skeletons, "Counting your films and series…" (today, `stats-loading`) | after 5 s: the same line | `stats-error` (exists): "Your stats did not load." or the timeout line at 10 s, "Try again" | unchanged (`stats-empty`) |
| A replaced card (C8) | the card dims, actions disabled, `aria-busy`, "Finding another film…" (`data-testid="card-replacing"`) | — | the card leaves; toast "Saved. Another film did not load. Ask again for new picks." | `data-testid="no-replacement"`: "No other film fits this request." under the list |

- Bars (C3): `FilmSearch` scrolls its result list into view with `block: 'nearest'` when results arrive; the existing `scroll-padding-bottom` (tab bar + 112 px on pages with a sticky bar, 120 px elsewhere) keeps the list above both bars. The card details do the same (above). Target: in the About-you favourite search, no result row intersects either bar.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Tokens first, guarded by a test.** `src/styles/__tests__/tokens.test.ts` gains three checks over `base.css`, `layout.css`, `controls.css`, `cards.css` and `screens.css`: every `font-size` is `var(--text-*)` or `inherit`, except selectors containing `.cover`; every `font-weight` is `var(--weight-*)`, 400, 500 or 600; every `border-radius` is made of `var(--radius-s|m|pill)` and `0` (one to four values), or `inherit`, or `50%` on `input[type='radio']`. `admin.css` is out of scope.
- KTD2. **Selected = ink fill** (table above). The accent is the action colour, not the selection colour.
- KTD3. **Engine facts stay; the line is server text.** `reasonFacts` is untouched (the identity snapshots store facts). A new `src/server/reason-line.ts` builds the card line for the whole page from the facts, the film views, the director names and the request. The rule is in "Reason line (C1)".
- KTD4. **Response: `Pick.why` is new; `reasons` stays a list.** `why: string` is the card line. `reasons: string[]` keeps one template line per fact in engine order, with the C1 word rule applied to the mood line (a mood line with no open words is dropped). With the optional LLM on, a reworded line replaces `why` for picks whose line has no private part; `reasons` keep the template lines.
- KTD5. **One card component** for picks, Similar and search. `FilmCard({ film, why, reasons, actions, details })`: `actions` render in the row, `details` (Hide and the rating) inside the disclosure. The card owns the open state.
- KTD6. **The filters row is client-only.** It changes no request field and stores nothing.
- KTD7. **In-place replacement is client-held** over the stateless API (C8 below). The server keeps no state.
- KTD8. **The session exclusion list lives in module memory** (`src/components/session-picks.ts`): it survives tab changes inside the app, and a reload or "Reset profile" clears it. Nothing goes to local storage, session storage, a cookie or the URL.
- KTD9. **Packs: primary genre first, a franchise cap, a fill (P3); Animation by the bucket, family films only or first with the Kids answer (P2).** Badges keep the bucket rule.
- KTD10. **A scale cache keyed by the vector bytes, owned by the runtime (P1).** The pg source answers cached refs from memory and queries the rest in one call. A stamp of the embedding table guards every read. The engine is unchanged.
- KTD11. **Timeouts in `api()`.** `api(path, { timeoutMs })` races the fetch with a `setTimeout` that aborts its own controller (fake timers work in tests). A timeout throws `ApiError('timeout', t.errors.timeout)`; `isAbort` stays true only for a caller's abort.

### Reason line (C1)

**Inputs.** Per pick: the engine facts (`ReasonFact[]`, engine order: similar_to_liked, similar_to_seed, mood_match, matches_request, acclaim, runtime_fit, hidden_gem, loved_genre, liked_era, with_kids, era_fit); the film view; the first two director names in stored order (`directorNames(db, ids)` in `src/server/films.ts`, one query per page); the request's mood. Per page: the picks in rank order.

**Open axes.** For a mood, an axis is open when the mood's target level is 3 (`MOODS[].target`). Words on other axes are dropped in both directions (C1, P5). Open axes per mood: Cozy none; Make me laugh none; Feel good pace; Romantic intensity; Adrenaline tone; Edge of the seat pace, complexity; Scary pace; Make me think tone, pace, intensity; Have a good cry tone, complexity; Dark and gritty pace, complexity; Epic adventure intensity, complexity; Calm and beautiful complexity.

**Mood words.** `axisWords(axes, { only: openAxes })`: axes at least 0.2 from the middle, strongest first, at most 2 (today's `AXIS_WORD_MIN` and order).

**Part A, film-specific (exactly one, first that exists):**
1. `similar_to_liked` → "Close to <film>, which you loved".
2. The director → `t.reasons.directedBy(joinWords(names))`: "Directed by Billy Wilder", "Directed by Robert Wise and Jerome Robbins".
3. Neither → no part A.

**Part B, why it fits (first candidate that passes the page rule):**
1. Each private fact the engine kept (loved_genre, liked_era, with_kids, era_fit), in engine order, as today's template line.
2. Mood words, both words: `t.reasons.feel(words)` → "Dark tone and slow pace". Then the strongest word alone → "Dark tone".
3. `acclaim` → today's line ("94% critic score, 6 award wins").
4. `hidden_gem` → "A lesser-known pick".

Never on the card line (they stay in `reasons`): `similar_to_seed`, `matches_request`, `runtime_fit` (they restate the request), and a mood line with no open word.

**Page rule (diversity).** Walk the picks in rank order. A part B candidate's key is its unordered word set for mood words, else its text. A candidate whose key already led part B on 2 cards of this page is skipped; the next candidate is tried. `why` = A and B joined by " · "; with neither, `t.reasons.fallback`.

**Text of `reasons` (details).** Today's template lines in engine order; the mood line uses open words only and is left out when it has none. When `reasons` is empty the fallback line is used, as today.

**Worked examples** (real picks, `m9.out`; today's first line → `why`):

| Request | Pick | Facts that matter | Today | After |
|---|---|---|---|---|
| Cozy, empty profile | The Apartment | mood_match (Cozy sets all four axes: no open word), acclaim 94 %, 6 wins; director Billy Wilder | Fits ‘Cozy’: light tone and gentle (same on all 5 cards) | Directed by Billy Wilder · 94% critic score, 6 award wins |
| Edge of the seat, empty | Apocalypse Now | mood_match; open words: fast pace | Fits ‘Edge of the seat’: fast pace and dark tone | Directed by Francis Ford Coppola · Fast pace |
| Edge of the seat, empty | The Third Man | open word: layered (also on Anatomy of a Fall: 2 cards, allowed) | Fits ‘Edge of the seat’: dark tone and intense | Directed by Carol Reed · Layered |
| Edge of the seat, 30 ratings | Reservoir Dogs | similar_to_liked Pulp Fiction; open word fast pace | Close to Pulp Fiction, which you loved | Close to Pulp Fiction, which you loved · Fast pace |
| Make me think, empty | Vertigo | open words dark tone, slow pace | Fits ‘Make me think’: dark tone and slow pace | Directed by Alfred Hitchcock · Dark tone and slow pace |

Diversity in action: in Calm and beautiful, Fanny and Alexander and Belle de Jour both lead part B with "Simple to follow"; a third pick with only that word takes its acclaim line instead. In Scary, The Descent has no open word and no acclaim: its line is "Directed by Neil Marshall".

**Tests** (`src/server/__tests__/reason-line.test.ts`, new):
- Cozy facts with marked axes give no mood word; the line is director · acclaim.
- The same word set on three cards: the third card's part B is its next candidate.
- For every mood and every axis at 0 and 1, `axisWords(…, { only })` names no axis the mood sets.
- A private fact outranks mood words in part B; `similar_to_liked` outranks the director in part A.
- No director and no part B: the fallback line.
- `similar_to_seed`, `matches_request`, `runtime_fit` never appear in `why` and still appear in `reasons`.
- On the fixture catalogue, for every mood row of the identity-test inputs: no word set leads part B on more than 2 cards; every `why` is non-empty.
- `api.test.ts` and `about-privacy.test.ts`: private lines still never reach the LLM input; the expectations that read `reasons[0]` are re-checked against the new mood-line rule (see Risks).

### In-place replace (C8)

State in `usePicks`: the page's `items` are client state (`ShownItem = { film, why, reasons, requestId }`), seeded from the response. `replacing: { slot, filmId } | null` locks "Not this" and "Hide" on every card while one replacement runs.

1. Tap "Not this" on slot s (film X). `sendReaction(X, 'not_this', { requestId: item.requestId })`. On failure: nothing changes; toast `t.actions.failed` (today).
2. Card s shows `card-replacing`: dimmed, actions disabled, `aria-busy="true"`, "Finding another film…".
3. `chain = withRejected(chain, { reject: X })`. Request 1: the same body, `exclude = excludeFor(chain, index)` plus the C12 session ids when it is a mood request (the same `exclude` today's refresh sends). Answer L1. `onPage` = the ids of the cards now on the page, X included. The replacement is the first item of L1 not in `onPage` (`replacementOf(L1, onPage)` in `pick-chain.ts`).
4. If none and L1 had 5 items: request 2 with `exclude ∪ onPage` (capped at 100, chain ids kept first); the replacement is its first item. If none again: no replacement.
5. Replacement found: `items[s]` = the new item with its own `requestId`; `chain.pages[index]` gains its id (`withPage` unions); `more` is recomputed. Focus moves to the new card's `<h3>` (`tabIndex={-1}`), scrolled with `block: 'nearest'`. Toast (`role="status"`): "Fewer films like <X> from now on. <Y> took its place." with Undo.
6. No replacement: card s leaves; `no-replacement` shows under the list; focus moves to the list (`<ol tabIndex={-1}>`). Toast: "Fewer films like <X> from now on." with Undo.
7. Request error after the reaction saved: card s leaves; error toast "Saved. Another film did not load. Ask again for new picks."
8. Undo: `removeFromList(X, 'not_this')`; `items[s]` = X's item again (held in client state); the replacement leaves; `chain.rejected` drops X; no picks request. Focus moves to X's `<h3>`. Toast "Undone.".
9. "Hide" (P6): the same flow with `kind = 'hide'`; the toast reads "<X> is hidden and will not come back. <Y> took its place."; Undo removes it from the hidden list.
10. "Five more", "Back to the first five" and the same request again behave as today; rejected films stay out.

Tests (`pick-chain.test.ts`, `pick-list.test.ts`): `replacementOf` skips ids on the page; returns null on an empty list; the second request's exclude holds the page ids and stays ≤ 100 with the chain ids kept; a static render of a replacing card has `card-replacing`, `aria-busy` and disabled actions; `no-replacement` renders with four cards.

### Session exclude across moods (C12)

`src/components/session-picks.ts` (module state):
- `shown: Map<MoodId, string[]>`: every film shown for a mood in this visit (all pages and replacements), newest last.
- `firstExclude: Map<string, string[]>`: per request key (`requestKey(body)`: mood, runtime, company), the session ids sent with page 1 the first time.

Rules, mood tile requests only (text requests and Similar take no session ids and add none):
1. Page 1 of key K for mood M: if `firstExclude` has K, send it again. Else take the ids shown for moods other than M, newest first, de-duplicated, as many as fit beside the chain ids under 100; store them as `firstExclude[K]`.
2. Pages 2 and later and the C8 requests: `exclude` = the chain ids (pages before, rejected) first, then `firstExclude[K]`, cut to 100 from the end of the session part.
3. Page 1 that sent session ids and got fewer than 5 items: ask once more with no session ids; store `firstExclude[K] = []`.
4. After each answered page: append its ids to `shown[M]`.
5. "Reset profile" calls `forget()`; a reload starts empty.

Result: Cozy, then Feel good shows none of Cozy's five; Cozy again with the same limits sends the same `exclude` and gets the same five (the engine is deterministic for a fixed request and profile). A rating or "Not this" in between changes the profile, so that five may differ, as it should.

Tests (`session-picks.test.ts`, new): other moods' ids are sent, the own mood's are not; the second visit to K sends the stored list; the cap keeps all chain ids; fewer than 5 with session ids triggers one plain retry and stores `[]`; `forget()` empties both maps; nothing touches `localStorage` or `sessionStorage` (stubs record no call).

### Rating packs (C9)

Selection rule for a pack of up to 24 films (`PACK_SIZE`), in `src/server/themes.ts`:
1. Base filter as today: visible, embedded, the viewer's suitability rule, no never genre.
2. Genre theme g: tier 1 = films with `primary_genre = g`; tier 2 = films with g in `genre_buckets` and another primary genre. Each tier ordered by sitelinks desc, `pop_pct` desc nulls last, numeric id. Fetch up to 200 rows per tier.
3. Franchise cap: walk tier 1 then tier 2; skip a film whose `series_qid` or `franchise_qid` was already taken by an earlier film of the pack. Stop at 24. Tier 2 is read only while fewer than 24 films are taken (P3).
4. Animation (P2): one tier, the films with `animation` in `genre_buckets`, whatever the primary genre. Kids as the only company answer (`about.watchWith` is exactly `kids`): the base rule adds the family signal, `suitabilitySql({ ...rule, kids: true })`. Kids among several answers: family films first, then the rest, each part in the tier order. Then the cap.
5. Decade, classics and franchise themes: their rule as today, then the cap.
6. Well-known list (`onboardingFilms`): the stated films then the popular films as today, fetched to `n + 20`, then the cap, then the first `n`.
7. Unchanged: theme counts and visibility (bucket rule), the pack offer flag, badges.

Expected after U11 on `data/pglite-full`: every pack's first 10 and all 24 have a largest franchise group of 1; every genre pack except Animation has 0 off-genre films; Borat is not in Documentary; with Kids as the only answer South Park is not in Animation. Full-catalogue check (scratch): for every genre with 24 or more films of that primary genre after the cap, the pack holds no film of another primary genre.

### Stats (C10)

- `src/components/Stats.tsx`: the series split renders only when `levels.series` has a non-zero count; the films split then spans the row. `RatingSplit` prints no empty line (`stats.noRatings` is removed; a profile with no rating already gets `stats-empty`).
- `src/server/stats.ts` is unchanged (P4): "Films seen" and "Time watched" keep counting "Not for me" films. No note.
- On the 30-rating profile: "Time watched 3 d 1 h, 73 hours in all" as today; no series split; no "No ratings yet.".

### Speed (C11, P1)

- `src/server/scale-cache.ts` (new): the key of a ref is a hash of its vector bytes plus the film flag (a film ref leaves itself out of its scale, so the same vector has two scales). The cache holds the entries and the stamp they were computed under.
- Stamp: the row count of `film_embedding` and its newest row version, read with one small query before each lookup. A stamp that differs from the stored one drops every entry first. An insert, an update (a re-embedded film) or a delete changes it, whatever path wrote it. A result computed under an older stamp is not stored.
- `src/server/candidates.ts`: `createPgSource(db, cache?)`. Refs found in the cache are answered from memory; the misses go to today's single SQL query in their original order and are stored after it. Results keep the input order. No engine change: `CandidateSource.similarityScales` keeps its signature, and the memory source has no cache.
- `src/server/runtime.ts`: the runtime owns the cache and passes it to the pg source; a restore builds a new runtime and so a new cache.
- Warm-up: at server start, after a short idle, one background batch computes the scales of the liked films (`love`, or `seen` with a rating of 8 or more) of the stored profiles, through the same cache. A request that arrives first is served as usual. Saving a reaction adds no query.
- The taste vector stays computed per request (2 ms). `profile_taste` stays written on every reaction as today.
- Proof: unit tests (cold and warm `similarityScales` give equal results; a warm call sends no scale query; mixed hits and misses keep the input order; after a film is added, warm scales equal cold ones) and the scratch `data/plan-c/c11-identical.ts` (below).

### Hard rule proof

1. Identity snapshots: `git diff --exit-code main -- src/engine/__tests__/fixtures/` exits 0, and the identity tests in `bash scripts/gate.sh` pass.
2. Golden and top 5: `npx tsx data/plan-c/top5-freeze.ts data/pglite-full data/plan-c/top5-after-<part>.json`, then `cmp data/plan-c/top5-before.json data/plan-c/top5-after-<part>.json` prints nothing. The file holds the P@5 lines (0.650 / 0.560 / 0.433) and the top 5 of all 92 queries. The script writes nothing under `eval/`.
3. Engine diff: `git diff --stat main -- src/engine src/eval` lists nothing.
4. Server path (U13): `data/plan-c/c11-identical.ts` opens a throwaway copy, finds every profile with at least 10 reactions (nine in the measurement copy: 30, 30, 29, 26, 26, 26, 11, 11, 10; count them with `data/plan-c/m10-profiles.ts`), and for each profile and each of the 12 moods compares `JSON.stringify(response.items)` from `recommendForProfile` with the cache off against the cache on, the second call warm. It prints `identical N/N` with N = 12 x the number of profiles (108 for nine), and the median cold and warm times.
5. C8 and C12 only change `exclude`, a request field the API has. For a fixed body and `exclude` the answer is the engine's.

### High-Level Technical Design

*Directional sketches; the units hold the contract.*

```text
"Not this" on slot s (C8)
  reaction saved ─► card s: replacing
                   └► request 1: body + exclude(chain + rejected + session) ─► first film not on the page?
                         yes ─► slot s = new film, focus its title, toast + Undo
                         no  ─► request 2: exclude ∪ page ─► first film? ─► yes: as above
                                                                  └► no: card leaves, "No other film fits"
  Undo ─► reaction removed ─► slot s = the old film (no request)
```

```text
Mood tile M with limits K (C12)
  firstExclude[K]? ─ yes ─► send it (same five)
                   └ no ──► ids shown for other moods (newest first, ≤ 100 with the chain)
                            ─► fewer than 5 back? ─► retry once with none, store []
  every answered page ─► shown[M] += its ids
```

```text
Picks request with a profile (C11, P1)
  stamp of film_embedding changed? ─ yes ─► drop every entry
  refs: taste + query + seed + liked films
        └ key (hash of vector bytes, film flag) cached? ─ yes ─► memory
                      └ no ──► one SQL for all misses ─► store film refs
  server start ─► short idle ─► one background batch: liked films of the stored profiles
```

### API and UI contract

**`POST /api/v1/recommend`**: each item gains `why: string`. Nothing else changes in the request or the response.

**Copy keys** (`src/i18n/en.ts`):

| Key | Text |
|---|---|
| `reasons.directedBy(names)` | `Directed by ${names}` |
| `reasons.feel(words)` | the words with a capital first letter: `Dark tone and slow pace` |
| `card.more` / `card.less` | `More` / `Less` |
| `card.moreAbout(title)` | `More about ${title}` |
| `tonight.filters` | `Describe it or set limits` |
| `tonight.filtersSummary(runtime, company)` | `${runtime} · ${company}` (company left out while null) |
| `tonight.filtersGroup` | `Request and limits` |
| `tonight.slow` | `Still working. This can take a few more seconds.` |
| `tonight.replacing` | `Finding another film…` |
| `tonight.noReplacement` | `No other film fits this request.` |
| `actions.replaced(old, next)` | `Fewer films like ${old} from now on. ${next} took its place.` |
| `actions.hiddenReplaced(old, next)` | `${old} is hidden and will not come back. ${next} took its place.` |
| `actions.replaceFailed` | `Saved. Another film did not load. Ask again for new picks.` |
| `errors.timeout` | `This is taking too long. Check the connection and try again.` |
| `aboutYou.more` / `aboutYou.moreHint` | `More questions` / `Genres you never want, eras` |

Removed: `tonight.firstRunBody`, `stats.noRatings`, `card.firstPick`, `card.genres`.

**Test ids** (new): `card-more`, `card-details`, `card-replacing`, `no-replacement`, `filters-toggle`, `filters-summary`, `filters-panel`, `state-slow`, `picks-error`, `lists-error`, `about-more`, `about-more-panel`. Kept: `film-card`, `film-poster`, `film-why`, `tmdb-credit`, `rating-choice`, `first-run`, `taste`, `more-picks`, `picks-page`, `picks-restart`, `no-more`, `stats-error`, `stats-empty`, `stat-time`, every `about-*` id.

---

## Implementation Units

Each unit: `bash scripts/gate.sh` prints `PASS` (known load-sensitive test `search.test.ts > queryIndex speed`: when it is the only failure, run the gate once more), then one commit `feat(screens): U<n> <title>`. Evaluation and scratch commands run on `data/pglite-full` or a throwaway copy. Never use port 4310 or the folder `.worktrees/mvp`; do not touch `.worktrees/trust`.

### Part A (work agent)

#### U1. Tokens and the grown-up look
- **Goal:** C0, R1-R4, the token half of R6.
- **Files:** `src/styles/tokens.css`, `base.css`, `layout.css`, `controls.css`, `cards.css`, `screens.css` (every literal size, weight and radius mapped as in "Tokens"), `src/components/MoodPicker.tsx` (flat icon), `src/components/PickList.tsx` and `Stats.tsx` (flat state icon), `src/styles/__tests__/tokens.test.ts` (KTD1 guard).
- **Tests:** the KTD1 guard; `--text-3xl` and `--radius-l` are absent; the colour-pair test still passes.
- **Acceptance:** gate PASS; `grep -cE "font-size: *[0-9]" src/styles/{base,layout,controls,cards,screens}.css` counts 3 in all (the cover monograms; 20 today).

#### U2. One selected state and less accent
- **Goal:** C6, R5, R6.
- **Files:** `controls.css` (mood, segment, choice chip), `screens.css` (theme chip, badges, Stats bars), `cards.css` (rating option, action-primary), `layout.css` (theme option, eyebrow), `tokens.test.ts` (a check that each selector of the C6 list sets `background: var(--ink)` and `color: var(--bg)`, and that `background: var(--accent)` appears only on the selectors R6 names).
- **Tests:** the two checks above.
- **Acceptance:** gate PASS.

#### U3. The reason line
- **Goal:** C1 text, R9-R12, P5.
- **Files:** `src/server/reason-line.ts` (new: `openAxes`, `cardLines(page)`), `src/server/reason-templates.ts` (mood line with open words; dropped when none), `src/i18n/index.ts` (`axisWords(axes, { max, only })`), `src/i18n/en.ts` (`reasons.directedBy`, `reasons.feel`), `src/server/films.ts` (`directorNames`), `src/server/recommend-service.ts` (`Pick.why`; LLM reword targets `why`), `src/server/__tests__/reason-line.test.ts` (new), `api.test.ts`, `about-privacy.test.ts`.
- **Tests:** "Reason line (C1)", Tests.
- **Acceptance:** gate PASS; `data/plan-c/m9-reason-rule.ts` changed to call `cardLines` instead of its inline rule, and to count words on axes the mood sets, prints for all 12 moods at most 2 cards per word set, 0 such words and 5 different lines; the identity snapshot files are unchanged.

#### U4. The compact card
- **Goal:** C1 layout, R7, R8.
- **Files:** `src/components/FilmCard.tsx` (layout, `why`, details disclosure, skeleton), `src/components/PickList.tsx` (actions split into row and details; `why`), `src/components/SearchResults.tsx` (the same split; `why` from `reasonOf`), `src/styles/cards.css`, `src/i18n/en.ts` (`card.*`), `src/components/__tests__/film-card.test.ts` (new), `pick-list.test.ts`.
- **Tests:** a static render shows one genre (the primary genre, else the first bucket), the `why` line, `card-more` with `aria-expanded="false"` and `aria-controls` equal to the `card-details` id, the details `hidden` and holding `rating-choice` and the Hide button; no `.card-genres` or kicker.
- **Acceptance:** gate PASS.

#### U5. The first screen
- **Goal:** C2, R13-R15.
- **Files:** `src/components/Tonight.tsx` (hero, first-run line, filters row), `src/components/TonightFilters.tsx` (new), `src/components/MoodPicker.tsx` (tile layout, hint `visually-hidden` under 640 px), `layout.css`, `controls.css`, `screens.css`, `src/i18n/en.ts` (`tonight.filters*`, remove `firstRunBody`), `src/components/__tests__/tonight-filters.test.ts` (new).
- **Tests:** the summary for each runtime and company and for a null company; the panel is `hidden` by default and holds the field labelled "Or describe it"; the first-run line has the action link and the "Not now" button.
- **Acceptance:** gate PASS.

#### U6. The laptop layout
- **Goal:** C5, R16.
- **Files:** `layout.css` (`.tonight` rail 380 px, hero row), `cards.css` (container query, two columns from 600 px; no full-width first card), `controls.css` (tiles from 640 px).
- **Tests:** none in vitest (CSS only); the measured check is in U8.
- **Acceptance:** gate PASS.

#### U7. States, timeouts and bars
- **Goal:** C4, C3, R17-R19.
- **Files:** `src/components/api-client.ts` (`timeoutMs`), `usePicks.ts` (30 s; 90 s with the model line; slow flag after 8 s), `PickList.tsx` (`state-slow`, `picks-error`), `ProfileLists.tsx` and `Stats.tsx` (10 s; slow note after 5 s; `lists-error`), `FilmSearch.tsx` (results into view), `FilmCard.tsx` (details into view), `src/i18n/en.ts` (`errors.timeout`, `tonight.slow`), `src/components/__tests__/api-client.test.ts` (new).
- **Tests:** with fake timers and a fetch that never answers, `api()` rejects with code `timeout` at the limit; a caller's abort still reads as an abort; the error views render the timeout copy and Retry.
- **Acceptance:** gate PASS.

#### U8. Part A acceptance run
- **Steps:** build; start a production server on port 4321 over a throwaway copy of `data/pglite-full` (`COOKIE_SECRET` of 32+ characters); run `node data/plan-c/m2-screens.mjs` (adjust selectors where the new markup needs it) and `node data/plan-c/m1-api.mjs`; run the hard-rule proof 1-3 (`top5-after-A.json`); save captures to `data/plan-c/shots-a/`; stop the server, delete the copy, restore `tsconfig.json` and `next-env.d.ts` if a tool rewrote them.
- **Targets:** each collapsed card ≤ 216 px and five picks ≤ 1,130 px at 390x844; first tile y ≤ 220; all 12 tiles end above y 779; first-run line ≤ 48 px; 0 px² accent fill on the phone home before and after a mood tap; at most 6 interface font sizes, radii ⊆ {4, 8, 999} px (plus radio inputs), weights ⊆ {400, 500, 600}; nav label 12 px; controls under 44 px: 0; at 1440x900 every tile and card ends at y ≤ 900 and no mood label wraps; About-you search results clear of both bars; same five films per mood as `m1.json` (the ranking did not move).
- **Output:** append "UI as built (part A)" to this plan: the numbers against the targets, components, test ids, copy keys, deviations.
- **Acceptance:** gate PASS; every target met or listed as a deviation with its number.

### Part B (work agent)

P1, P2, P3, P4 and P6 are decided; the units follow "Refinements of the decisions".

#### U9. "Not this" in place
- **Goal:** C8, R21, R22, P6.
- **Files:** `src/components/usePicks.ts` (client `items`, `replace`, `restore`), `src/components/pick-chain.ts` (`replacementOf`, second-request exclude), `PickList.tsx` (replacing state, focus, toasts, `no-replacement`), `SimilarFilms.tsx`, `src/i18n/en.ts`, `pick-chain.test.ts`, `pick-list.test.ts`.
- **Tests:** "In-place replace (C8)", Tests.
- **Acceptance:** gate PASS; in U15 `m4-notthis.mjs` changed to drive the client rule shows 4 of 4 other cards in place for all four moods.

#### U10. Session exclusion across moods
- **Goal:** C12, R23.
- **Files:** `src/components/session-picks.ts` (new), `usePicks.ts` (session ids for mood bodies), `Tonight.tsx`, `ResetProfile.tsx` (`forget()`), `src/components/__tests__/session-picks.test.ts` (new).
- **Tests:** "Session exclude across moods (C12)", Tests.
- **Acceptance:** gate PASS.

#### U11. Rating packs
- **Goal:** C9, R24, R25, P2, P3.
- **Files:** `src/server/themes.ts` (tiers, cap, Kids-answer Animation), `src/server/films.ts` (`onboardingFilms` cap), `src/server/api.ts` (pass the Kids answer to `themePack`), `src/server/__tests__/themes.test.ts`.
- **Tests:** the drama pack lists primary-drama films first, each tier by sitelinks; two films given the same `series_qid` in the test database never share a pack; the Animation pack takes animation-bucket films whatever their primary genre; with Kids as the only answer every Animation pack film passes `familyFilm`, with Kids among several the family films come first; the Well-known list has no two films of one group; the theme counts and visibility test is unchanged.
- **Acceptance:** gate PASS; `npx tsx data/plan-c/m6-packs.ts data/pglite-full` (its "before" section now runs the new code) prints a largest group of 1 for every pack's first 10 and all 24 and 0 off-genre films in every genre pack but Animation; Borat is not in Documentary; the full-catalogue fill check passes.

#### U12. Stats contradictions
- **Goal:** C10, R26, R27, P4.
- **Files:** `src/components/Stats.tsx`, `src/i18n/en.ts`, `src/components/__tests__/stats-format.test.ts` (`src/server/stats.ts` unchanged, P4).
- **Tests:** no series split with zero series; no empty-split line; the time still counts a "Not for me" film (P4).
- **Acceptance:** gate PASS; the time expected by `e2e/stats.spec.ts` does not change.

#### U13. Speed with a profile
- **Goal:** C11, R28, P1.
- **Files:** `src/server/scale-cache.ts` (new), `src/server/candidates.ts`, `src/server/runtime.ts` (the cache and the start warm-up), `src/server/__tests__/candidates.test.ts`, `src/server/__tests__/runtime.test.ts`, `data/plan-c/c11-identical.ts` (scratch). No file under `src/engine`.
- **Tests:** cold and warm scales equal; a warm call issues no scale query; mixed hits and misses keep the input order; after a film is added through the admin path, warm scales equal cold ones.
- **Acceptance:** gate PASS; `c11-identical.ts` prints `identical N/N` (proof 4); warm median ≤ 400 ms for a 30-rating profile with load below 8 (report the load).

#### U14. About you density
- **Goal:** C7, R20.
- **Files:** `src/components/AboutYou.tsx`, `screens.css`, `src/i18n/en.ts`, `src/components/__tests__/about-form.test.ts`.
- **Tests:** a static render with no saved never genre or era has `about-more` with `aria-expanded="false"` and no `about-never` chips; with a saved era the panel renders open.
- **Acceptance:** gate PASS.

#### U15. Part B acceptance run
- **Steps:** as U8, plus `m1-api.mjs` (timing; record the load), `m4-notthis.mjs` (client rule), `m3-stats.mjs`, `c11-identical.ts`, the hard-rule proof 1-4 (`top5-after-B.json`), About-you height with `m2-screens.mjs`, captures to `data/plan-c/shots-b/`.
- **Output:** append "UI as built (part B)" (numbers, the cache design as built, deviations).
- **Acceptance:** gate PASS; `cmp` silent; R21-R28 met or listed with numbers.

### Offline worker (mechanical; everything needed is in this plan)

#### U16. Playwright specs
- **New file `e2e/lighter.spec.ts`** (phone unless named):
  1. First visit `/`: the first `.mood` top ≤ 220; all 12 tiles end ≤ 771; `first-run` height ≤ 48.
  2. Tap Cozy: 5 `film-card`; each ≤ 216 px high; first top to last bottom ≤ 1,130; each card's `.card-meta` has one genre; `card-details` hidden; click `card-more`: `aria-expanded="true"`, `rating-choice` visible.
  3. Tap Cozy, note the titles, click "Not this" on card 2: titles 1, 3, 4, 5 unchanged in place, title 2 differs, the focused element is card 2's heading, the status contains "took its place"; click Undo: title 2 is the old one.
  4. Tap Cozy, note the five; tap Feel good: none of them; tap Cozy: the same five in the same order.
  5. `filters-panel` hidden; click `filters-toggle`: visible; `filters-summary` reads "Any length · Solo"; check "≤ 100 min": "≤ 100 min · Solo".
  6. 1440x900: tap Cozy; every `film-card` and `.mood` ends at y ≤ 900; every `.mood-label` is one line; `scrollWidth` equals the viewport.
  7. `/onboarding`: no `about-never` chip; click `about-more`: never and eras chips visible; save an era, reload in edit mode: the panel is open.
  8. Stats with marks including one "Not for me": no `stats-series-ratings`; no text "No ratings yet."; the time counts the "Not for me" film (P4).
  9. About-you favourite search "Toy Story": every result row ends above the sticky bar's top.
  10. Route `/api/v1/profile/lists` to never answer; open `/history`: after 10 s the timeout line and "Try again"; remove the route, click it: the lists show.
- **Updates to existing specs** (open the panel or the details first; no expectation is loosened):
  - `e2e/picks.spec.ts`: click `filters-toggle` before `getByLabel('Or describe it')` and the runtime radio.
  - `e2e/trust.spec.ts`: the `ask` helper and the Watching radios open `filters-toggle` first.
  - `e2e/no-keys.spec.ts`: open `filters-toggle` before typing; read `.card-reasons li` after `card-more`.
  - `e2e/feedback.spec.ts`: open `card-more` before a card rating or Hide; "Not this" now keeps the other cards (update the refresh expectations and the toast text).
  - `e2e/first-paint.spec.ts`: `.first-run .banner-actions > *` becomes `.first-run a, .first-run button`; open `card-more` before the card rating.
  - `e2e/header-fit.spec.ts`: the first-run check asserts one line (height ≤ 48) instead of the banner spanning the content.
  - `e2e/search.spec.ts`, `e2e/seen.spec.ts`: open `card-more` on film cards (search and picks) before a rating; History and My list rows are unchanged.
  - `e2e/tap-targets.spec.ts`: click `about-more` before counting the 37 About-you targets; open `card-more` before the card rating.
  - `e2e/about-you.spec.ts`: click `about-more` before using `about-never` or `about-eras` chips on a fresh profile.
  - `e2e/stats.spec.ts`: no "No ratings yet." and no series split when no series is rated; the time expectation is unchanged.
  - Check only (expected to pass unchanged): `e2e/taste-age.spec.ts` (drama pack length and order come from the API), `e2e/onboarding.spec.ts`, `e2e/series.spec.ts` (series cards are a separate component).
- **Acceptance:** gate PASS (type-check and lint). Playwright does not run here; U19 runs it once.

#### U17. README, CHANGELOG, screenshots
- **README.md:** refresh the screenshots (phone home, phone picks with one card open, laptop picks) from a production build at 390x844 and 1440x900; under "How the algorithm works" one paragraph on the reason line (a film-specific fact first, at most 2 cards per word set, no word that restates the mood); one sentence each on rating packs and on the scale cache.
- **CHANGELOG.md** under `## [Unreleased]`, one line each: compact cards with details on demand; reason lines lead with a film fact; moods first and a filters row; laptop grid; one selected style and a six-step type scale; "Not this" and "Hide" replace one card; no repeats across moods in one visit; rating packs by primary genre with one film per franchise; Stats fixes; faster picks with a profile; timeouts with Retry; About-you "More questions".
- **Acceptance:** gate PASS.

### Review and full run

#### U18. One review with fixes
- One review pass over the whole diff, then its fixes in the same pass. Focus: the hard rule (engine diff, snapshots, `cmp`), focus and announcements in C8, the cache invalidation in C11, the KTD1 guard, privacy (no new storage key; private reason lines still never reach the LLM). Gate PASS after the fixes.

#### U19. One full test run
- `DATABASE_URL=pglite:data/pglite-full PW_PORT=4317 bash scripts/gate.sh --full` once, when nothing else runs. Port 4310 is a live server.
- Report PASS, or each failed step with `grep -nE "✘|Error|expected" <log> | head -40`. Re-run each failed spec alone once; sort into pass, flake, real. Real failures go back as one fix brief naming each test.

### Decision-to-unit map

| Decision | Units | Proof |
|---|---|---|
| C0 grown-up look | U1, U2 | KTD1 guard; U8 inventory |
| C1 compact card and reasons | U3, U4 | reason-line tests; film-card test; U8 heights; spec 2 |
| C2 first screen | U5 | tonight-filters test; U8 positions; specs 1, 5 |
| C3 bars | U7 | U8 search check; spec 9 |
| C4 states and timeouts | U7 | api-client test; spec 10 |
| C5 laptop | U6 | U8 laptop check; spec 6 |
| C6 selected states | U2 | selector check |
| C7 About you More | U14 | about-form test; spec 7 |
| C8 Not this in place | U9 | pick-chain and pick-list tests; spec 3 |
| C9 rating packs | U11 | themes tests; `m6-packs.ts` |
| C10 stats | U12 | stats tests; spec 8 |
| C11 speed | U13 | candidates and runtime tests; `c11-identical.ts`; U15 timing |
| C12 session exclude | U10 | session-picks test; spec 4 |
| Hard rule | U8, U15, U18 | proof 1-5 |

---

## Verification Contract

- Every unit: `bash scripts/gate.sh` → `PASS`.
- End of part A (U8) and part B (U15): `cmp data/plan-c/top5-before.json data/plan-c/top5-after-<A|B>.json` silent; `git diff --exit-code main -- src/engine/__tests__/fixtures/` exits 0; `git diff --stat main -- src/engine src/eval` as in the stop conditions.
- U13: `npx tsx data/plan-c/c11-identical.ts <copy>` prints `identical N/N`, N = 12 x the profiles with at least 10 reactions.
- U19: the full gate prints `PASS`.
- `git status --short` after each part shows no tracked file a tool rewrote (`tsconfig.json`, `next-env.d.ts`, `eval/reports/*`).

## Definition of Done

- R1-R28 hold, each by a unit test, a scratch measurement in U8 or U15, or a spec in U16.
- The hard-rule proof 1-5 passes.
- The pull request on `feat/lighter-screens` is green after U19 and reviewed once with fixes applied.
- This plan carries "UI as built (part A)" and "UI as built (part B)" with measured numbers.

## Risks

| Risk | Cheapest check |
|---|---|
| Existing browser specs break on the closed details, the filters panel and the About-you "More": `picks`, `trust`, `no-keys`, `feedback`, `first-paint`, `header-fit`, `search`, `seen`, `tap-targets`, `about-you`, `stats` (all in `e2e/`) | U16 updates each; U19 runs them once |
| Unit tests that read reason lines move: `src/server/__tests__/api.test.ts` (era line and `reasons[0]` around the era-led check; kids line), `about-privacy.test.ts` (stated lines), `src/components/__tests__/pick-list.test.ts` (card markup) | run them in U3 and U4; change an expectation only when the old one described the removed text, and say so in the commit |
| `themes.test.ts` "best-known first" breaks with tiers | re-specify to "each tier by sitelinks" in U11 |
| A hidden typed-request field is found less often | the row names it ("Describe it or set limits"); spec 5 |
| Long titles or two directors push a card past 216 px, or the laptop grid past 900 px | U8 measures with the real catalogue; the reason line clamps at 3 lines |
| The replacement can add a third film of a series to the page (the engine's series cap acts within one call) | rare; the first request keeps most of the page, so the engine's own cap mostly holds; noted, not blocked |
| The scale cache goes stale after a change to the embedding table | the stamp check drops the cache on any insert, update or delete; a test adds a film and compares warm with cold; `c11-identical.ts` compares cold and warm |
| The first request after a restart is still slow (cold cache) | the start warm-up covers the liked films of stored profiles; a film liked later costs one slow request |
| Today's primary genres are wrong for many films, so packs and the card genre look odd until the re-tag | accepted by the decisions; acceptance in the catalogue pull request |
| The session list grows past the 100-id cap in a long visit | the cap keeps chain ids first and drops the oldest session ids |
| `AbortSignal` timing differs in old Safari | KTD11 uses `setTimeout` and its own controller, not `AbortSignal.timeout` |
| A scratch script under `eval/` writes reports into tracked files | `top5-freeze.ts` writes only its own file; `git status --short` after each part |

## Scope Boundaries

- No ranking change: the weight of taste on bare moods, a "changed because of your ratings" line, era balance and the kids rule stay as they are.
- Not here: one question per screen in About you; the History laptop layout; a film page; series in picks; import; search ranking; the mood tiles as one radio group.
- No re-tagging of genres or axes (the catalogue pull request does it).
- `admin.css` and the admin screens are not restyled.

### Deferred to Follow-Up Work

- Catalogue pull request: re-tagged primary genres; the final acceptance of the card genre and the rating packs against them.
- A later ranking pull request: taste weight on bare moods and a line saying how many picks changed because of the ratings.

---

## UI as built (part A)

Measured on a production build over a throwaway copy of `data/pglite-full`, installed Chrome, phone 390x844 (light and dark give the same numbers) and laptop 1440x900 (light). Captures: `data/plan-c/shots-a/` (local, not committed).

### Numbers against the targets

| Target | Built |
|---|---|
| Collapsed card ≤ 216 px | 202 px (all five) |
| Five picks ≤ 1,130 px on the phone | 1,058 px, 1.25 screens |
| First tile y ≤ 220 | 213 |
| 12 tiles end above y 779 | 601 (tile 167x58) |
| First-run line ≤ 48 px | 44 px |
| Accent fill on the phone home, before and after a mood tap | 0 px², 0 px² (laptop 0 px²) |
| Interface font sizes ≤ 6 | phone 5 (12, 14, 16, 20, 28 px); laptop 6 (+40 px) |
| Radii ⊆ {4, 8, 999} px plus radio inputs | {4, 8, 999} px, 50% on radios |
| Weights ⊆ {400, 500, 600} | {400, 500, 600} |
| Nav label 12 px | 12 px |
| Controls under 44 px | 0 on Tonight (closed, picks, a card open, filters open), search, About you, Taste, Stats, History, My list, Similar |
| Nothing under the sticky bars | 0 elements at the end of each screen above; About-you favourite search 0 |
| No sideways scroll at 390 px | 0 px |
| Laptop: tiles and cards end y ≤ 900, no mood label wraps | tiles 811, cards 885 (2 columns, 340x202), no wrap |
| Same five films per mood as `m1.json` | 12/12 moods with an empty profile, 2/2 with 30 ratings |
| Hard rule | top 5 of 92 queries byte-identical to `top5-before.json`; P@5 0.650 / 0.560 / 0.433; `eval:gate` exit 0; identity fixtures identical; no diff under `src/engine` or `src/eval` |
| Reason lines, 12 moods, empty profile | largest group sharing a word set 2; words restating the mood 0; 5 distinct lines in 12/12 moods; with 30 ratings "Fast pace" leads 2 cards under Edge of the seat |

### Components and tokens

- Tokens: six sizes `--text-xs|s|m|l|xl|2xl` (12-40 px), `--weight-regular|medium|semibold`, `--radius-s|m|pill`; `--text-3xl` and `--radius-l` are gone. `tokens.test.ts` guards sizes, weights, radii, the ink selected state on seven selectors and the accent-fill list.
- Reason line: `src/server/reason-line.ts` (new) builds `Pick.why` per page; `directorNames()` in `films.ts`; `openAxes()` and `PRIVATE_FACTS` in `reason-templates.ts`, where a mood line with no open-axis word is dropped; `axisWordList(axes, { max, only })` in `i18n/index.ts`. The LLM rewords `why` only, never a line with a private part; `reasons` keep the template lines.
- `FilmCard`: 80x120 poster, title, "year · runtime · genre", the reason line, a row of actions and More/Less; the details hold every reason line, the plot, the source and `details` (the rating and Hide). Same card for picks, Similar and search. `WatchlistButton`, `NotThisButton`, `HideButton` and `CardControls` in `PickList.tsx`.
- Tonight: the eyebrow and the lead are visually hidden under 640 px and from 1000 px; "New here?" is one line; `TonightFilters` (new) holds the typed request, Runtime and Watching behind one row whose second line names the runtime and company. Mood hints are visually hidden under 640 px.
- Layout: from 640 px a tile stands up (icon on top, hint shown; 4 columns, 2 in the rail); from 1000 px a 380 px rail with a 2.5rem gap and the title row; a card list has two columns once its own box is 600 px wide (container `card-grid` on the list's parent).
- States: `api(path, { timeoutMs })` fails with code `timeout`; picks 30 s (90 s with the model line), lists and Stats 10 s; "Still working" after 8 s on picks and 5 s on lists and Stats; `LoadState.tsx` (new: `useSlow`, `SlowNote`, `LoadError`, `loadErrorText`). Search results and opened card details scroll with `block: 'nearest'`.

### Test ids

- New: `card-more`, `card-details`, `filters-toggle`, `filters-summary`, `filters-panel`, `state-slow`, `picks-error`, `lists-error`.
- Renamed: none. Removed: none.

### Copy keys

- New: `reasons.directedBy`, `reasons.feel`, `reasons.part`, `card.whyIntro`, `card.more`, `card.less`, `card.aboutTitle`, `card.moreAbout`, `tonight.filters`, `tonight.filtersSummary`, `tonight.filtersGroup`, `tonight.slow`, `errors.timeout`.
- Removed: `card.firstPick`, `tonight.firstRunBody`.

### Deviations

1. The filters row is two lines, the name over the summary (12 px), 51 px high. On one 44 px line the name wrapped on the phone and in the 380 px rail.
2. Phone tiles are 58 px high (56 plus the border), so they end at y 601 and the filters row starts at y 617, not 583 and 599.
3. The laptop content is 1,116 px wide inside the shell padding, so the results column is 696 px and a card 340 px. The header stays 76 px; everything ends above y 900 without the 64 px header.
4. On Tonight the eyebrow is also visually hidden from 1000 px, with the lead, to keep the title row and the y 900 budget.
5. The "still working" flag is computed in the views (`useSlow`), not in `usePicks`; a refresh with the cards on screen shows no slow line.
6. The card-grid query container is the list's parent, not `.results`: `.results` holds the fixed status line, and a container must not become its containing block.
7. The film part of the reason line (director or loved film) also leads at most 2 cards per page.
8. `tonight.slow` also serves the lists and Stats (one line for one state).
9. With the banner CSS gone, `.banner-actions` keeps its 8 px top margin at every width.
10. Found on the captures and fixed: the series banner ratio drew the film poster as a strip (scoped to the series card); a status line now keeps a gap above the card list; the taste line keeps "Edit" on its last line.

## UI as built (part B)

Measured on a production build over throwaway copies of `data/pglite-full`, installed Chrome, phone 390x844 (light) and laptop 1440x900 (light). Load average 8-21 during the runs; each time below names its load. Captures: `data/plan-c/shots-b/` (local, not committed).

### Numbers against the targets

| Target | Built |
|---|---|
| "Not this" on card 2: the other four stay (R21, U9 m4 rule) | 4 of 4 in place for Cozy, Edge of the seat, Make me laugh and Epic adventure (empty profile) and for Cozy with 30 ratings, phone and laptop. The new card's heading takes the focus. Toast: "Fewer films like The 40-Year-Old Virgin from now on. Wag the Dog took its place." with Undo |
| "Hide", the same (P6) | 4 of 4 in place; "Wag the Dog is hidden and will not come back. Sideways took its place."; Undo puts Wag the Dog back in slot 2 and focuses it |
| No replacement (R22) | the card leaves, the other four keep their order, `no-replacement` shows under the list, the list takes the focus; toast "Fewer films like The 40-Year-Old Virgin from now on." with Undo |
| Tap to new card | 0.8-1.9 s (load 8-15) |
| Two moods in a row (R23) | Romantic, then Calm and beautiful: asked alone, Calm and beautiful shares Lost in Translation with Romantic; in the session it shares none. Edge of the seat, then Adrenaline: Apocalypse Now alone, none in the session. The first mood again gives the same five in both pairs. Cozy, then Feel good with 30 ratings: no shared film either way |
| Packs (R24, R25) | table below; fill check pass; Borat not in Documentary |
| Stats with ratings and no series (R26, R27) | no series split; the films split spans the row (342 px phone, 1,116 px laptop); no "No ratings yet." |
| Picks time with 30 ratings (R28): warm median ≤ 400 ms, load < 8 | warm median 165 ms (151-167), 12 HTTP requests, load 8.5-9.3; before 2,932 ms. First request after start, cold for its liked films: 6,867 ms (the model loads alongside). Empty profile: median 162 ms (157-173); before 139 ms |
| Picks identical with and without the cache | `c11-identical.ts`: identical 72/72 (6 stored profiles with 10 or more reactions, 12 moods; cache off, cold, warm). In process, load 15-21: cache off median 5,093 ms, cache on first request 170 ms, warm 159 ms |
| Cache drops itself after an admin add | `add-title.test.ts`, "adds a film with text, vector and axes…": a source warmed on the Prisoners refs before the add gives, after it, the scales of a cold source with no cache, and not its own warm values (pass) |
| Cache memory | 3.1 MB for 12,000 film entries (275 bytes each). The start warm-up holds 22 entries: "scales of 22 liked films ready in 2368 ms" |
| About you collapsed on a phone ≤ 1,000 px (R20) | 983 px on the first visit (1,298 px after part A); open 1,314 px. Laptop 911 / 1,109 px |
| Hard rule | top 5 of 92 queries byte-identical to `top5-before.json` (`top5-after-B.json`, `cmp` silent). Through the scale cache, cold and warm, with the evaluation's memory scales and with the server's SQL scales: identical. P@5 0.650 / 0.560 / 0.433; `eval:gate` exit 0; fixtures diff empty; no diff under `src/engine` or `src/eval` |

Packs, no answers (largest series or franchise group, and films of another primary genre, in the first 10):

| Pack | Largest group, before → after | Other primary genre, before → after |
|---|---|---|
| Action | 1 → 1 | 10 → 0 |
| Comedy | 3 → 1 | 9 → 0 |
| Drama | 1 → 1 | 9 → 0 |
| Science fiction | 1 → 1 | 2 → 0 |
| Horror | 1 → 1 | 6 → 0 |
| Thriller | 1 → 1 | 8 → 0 |
| Romance | 1 → 1 | 9 → 0 |
| Animation | 3 → 1 | 2 → 3 (the bucket, P2) |
| Documentary | 1 → 1 | 3 → 0 |
| Crime | 2 → 1 | 3 → 0 |
| Fantasy | 5 → 1 | 4 → 0 |
| Well-known (first 30) | 2 → 1 | — |

In all 24 films every pack now has a largest group of 1 (before: fantasy 8, science fiction 6, comedy 4, animation 4) and every genre pack but Animation 0 films of another primary genre (Animation 5).

Animation, first 10. No answers: Avatar, The Three Caballeros, Mary Poppins, Who Framed Roger Rabbit, Space Jam, Happy Feet, Sonic the Hedgehog 2, Tom & Jerry, Alvin and the Chipmunks, The SpongeBob SquarePants Movie; South Park at place 16. Kids only: the same without Avatar, then Looney Tunes: Back in Action; South Park not in the pack. Kids and Partner: the same as Kids only, because the family films fill all 24.

### Components

- U9: `usePicks` keeps the page's cards (`ShownItem`, with the `requestId` that brought each) and exposes `replace(filmId, kind)` and `restore(replaced)`; `pick-chain.ts` adds `capExclude` and `replacementOf`. `PickList` shows the replacing card, moves the focus, writes the toasts and `no-replacement`; `FilmCard` takes `replacing` (`aria-busy`, poster, title and meta at 0.55 opacity, the reason line replaced by "Finding another film…"). "Not this" and "Hide" wait on every card while one runs. Similar uses the same flow.
- U10: `session-picks.ts` (module memory): the films shown per mood in this visit and, per request key, the session ids its first page sent. Mood pages and replacements send them after the chain ids; "Reset profile" calls `forget()`.
- U11: `themes.ts` reads a pack tier by tier (`packTiers`, 200 rows a tier, the next tier only while the pack is short) through `onePerGroup()` in `films.ts`; Animation is its bucket, with Kids only the kids rule in its base and with Kids among several the family films first. `onboardingFilms` reads 20 spare films and applies the same cap.
- U12: `Stats.tsx` renders the series split only when a series has a rating; a lone split spans the row (`.stats-grid > :only-child`).
- U13: `scale-cache.ts` (new), `createPgSource(db, cache?)` with `measureScales` split out, the runtime's `scaleCache`, `warmScales` and `likedFilmIds()` in `profile.ts`.
- U14: About you puts the never genres and the eras behind "More questions", a button with the part A filters-row look (`filters-toggle`, chevron, the hint on a second line); the panel opens by itself when either answer is saved. The eyebrow is visually hidden under 640 px and the lead is one line.

### Scale cache as built

- Key: SHA-256 (base64) over `film:` or `vector:` and the Float32 bytes of the reference vector.
- Stamp: `count(*)` and `max(xmin::text::bigint)` of `film_embedding`, read with one small query before each lookup. A different stamp clears every entry. An insert, a re-embed (a new row version) or a delete changes it, whatever path wrote it.
- Lookup: hits come from memory; the misses, de-duplicated, go to one `measureScales` call in their order; the result keeps the input order. A result measured while another lookup saw a newer stamp is returned but not kept.
- Owner: the runtime of the pgvector backend; the memory backend and the evaluation have none. A restore builds a new runtime and so a new cache. Entries are not capped.
- Warm-up: 10 s after the runtime opens, one background job reads the liked films of the stored profiles (latest reaction a love, or a seen mark rated `LIKED_RATING` or more), sorts them by id and measures 4 per query through the same cache. It logs the count and the time; a failure is logged, never thrown.

### Test ids

- New: `card-replacing`, `no-replacement`, `about-more`, `about-more-panel`.
- Renamed: none. Removed: none.

### Copy keys

- New: `tonight.replacing`, `tonight.noReplacement`, `actions.replaced`, `actions.hiddenReplaced`, `actions.replaceFailed`, `aboutYou.more`, `aboutYou.moreHint`.
- Changed: `aboutYou.lead` ("All optional. Kept on this machine.").
- Removed: `actions.notThisDone`, `stats.noRatings`.

### Deviations

1. The warm-up is one background job that measures 4 liked films per query, not one query for all, so a request that arrives meanwhile waits for at most one small query.
2. The About-you panel id comes from `useId` (`<id>-more`), not the literal `about-more-panel`; the test id is `about-more-panel`.
3. The replacing note takes the place of the reason line, so the card keeps its height.
4. A failed replacement request: the card leaves, the error toast shows and the list takes the focus.
5. A replacement overtaken by a newer request: the reaction stays saved; the toast is the plain saved line, and its Undo removes the reaction only.
6. Undo of a replacement keeps the replacement's id in the chain's shown pages, so "Five more" does not bring it back at once.
7. The list's outer `aria-live="polite"` region is unchanged; a screen reader may read the new card as well as the toast.
8. The full-catalogue fill check is the scratch `m6c-packs-b.ts`, not a gate test.
9. The Well-known list is now capped, so its first 30 films are not m1's; the timing rated m1's saved films.
10. Cache entries are not capped (3.1 MB for every film in the catalogue).
11. The 92-query cache proof runs both the memory scales and the SQL scales through the cache, because the evaluation reads the memory source.
12. To reach 1,000 px, About you hides its eyebrow on a phone (as Tonight does) and its lead is one line. Found on the captures (1,034 px) and fixed.
13. The no-replacement capture is simulated: the answers after the tap came back with no items. No real request in the catalogue runs dry at five.

## Review fixes (U18)

These change items of the deviation lists above.

- Hover styles apply only on devices that can hover (`@media (hover: hover)`), so a replaced card's "Not this" under the finger shows no hover tone.
- "No other film fits" takes the slot of the card that left, as a list item, and scrolls into view; the list keeps the focus (part B deviation 4 unchanged).
- One announcement after a replacement: a card being replaced and a card put in a slot (a replacement, an undone one) carry `aria-live="off"`, so the status line alone names them (part B deviation 7 removed).
- Stats: the rating split is at most 30rem wide, so a lone split across the laptop row keeps each count near its label.
- Scale cache: at most 50,000 entries, least recently used first out (part B deviation 10 removed). The stamp adds the sum of row versions, so an update committed after a newer transaction (a Postgres server with several writers) also clears it.
- The pack fill rule is a gate test on the fixture (`themes.test.ts`), with the pack size as a parameter: the fixture has no genre with 24 primary-genre films, so a pack sized to its primary-genre films stands in for a full one. The full-catalogue counts stay a scratch check (`m6c-packs-b.ts`) (part B deviation 8 narrowed).
- "Not this" and "Hide" lock every card from the tap, not from the saved reaction, so two fast taps start one replacement. Undo never adds a sixth card and leaves a running replacement alone. A rating on a replaced card is saved with the request that brought that card.
