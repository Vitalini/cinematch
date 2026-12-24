---
title: Redesign Base - Plan
type: feat
date: 2026-12-22
origin: .docs/brainstorms/2026-12-22-redesign-requirements.md
artifact_contract: ce-unified-plan/v1
product_contract_source: legacy-requirements
execution: code
---

# Redesign Base - Plan

## Goal Capsule

- **Objective:** a person who opens CineMatch on a phone sees the whole question on one screen, and after one tap sees the first film, why it was picked and what to do with it, in text they can read without effort.
- **Means:** one new token set (KTD1), a folded request and a new film card (KTD5, KTD6), reason lines chosen after the ranking (KTD3), five labelled tabs (KTD9).
- **Authority:** the origin file for look, words and D-numbers; this file for method, order and deviations. A section number such as "3.4" means the origin file. Where this file lists a deviation, this file wins.
- **Shape:** one branch `feat/redesign-base`, one pull request, 10 units, one review at the end.
- **Stop conditions:** guard E on `data/fresh/cat-e` is not identical; a change under `src/engine` or `drizzle` seems necessary; the empty-profile check of U2 fails after one change of the templates; less than 3 GB of free disk before a data copy.
- **Finish:** a green pull request with the review and the visual acceptance done. The merge waits for an explicit instruction.

---

## Product Contract

### Summary

The pull request delivers build steps S1 to S4 of the origin file: tokens and base rules, Tonight with the answers first, five tabs and Taste, lists and Search.
It changes what the product shows and says, not which films it picks.

### Problem Frame

On a phone the present Tonight screen puts the form above the films, hides the reason in 14 px text, and labels some controls with icons only.
The accent colour is a red that also means an error.
Similar, History and Stats stand as separate places although each is a part of another task.

### Key Decisions

Taken by the owner before this plan. They are not reopened here.

- One pull request for S1 to S4, with one review at the end.
- The ranking stays byte-identical; the strict guard of arm E is the proof. Governs R1.
- The accent is deep petrol. Red means an error only. Governs R2.
- Fonts, icon set and the plain CSS approach stay. No new UI framework. Governs R2.
- The Fresh mark stays as it is today. The shelf and the visit strip come later.

### Requirements

R-numbers group the D-numbers of section 6 of the origin file, which hold the exact acceptance text.

| R | Requirement | Origin |
|---|---|---|
| R1 | The same request and profile give the same films in the same order as before the pull request. | owner rule |
| R2 | Tokens, type, contrast, target size, focus and reduced motion follow section 2 in both themes. Admin keeps its text sizes and takes the new colours. | D1 to D7, D13, 4.10 |
| R3 | Tonight asks on one screen, folds the request after a choice, and opens it again with the same values. | D9 to D11, 3.2, 3.3, 4.2 |
| R4 | The film card states facts, feel, reason and three worded actions, and opens its detail in place. | D12, D16 to D21, 3.4, 3.5, 4.4 |
| R5 | The reason leads with taste or request, and the five reasons of a page do not repeat each other. | D13 to D15 |
| R6 | Five labelled tabs; You holds the profile, the settings and the hidden films. | D8, D21, D52, 3.1, 3.15 |
| R7 | Taste shows one film per row with worded ratings, wrapping pack chips and the progress of the pack. | D29 to D31, 3.9 |
| R8 | The first set after a visit to Taste says how many of its five picks changed because of the ratings. | D32 |
| R9 | My list has Saved and History, and an error is not shown as an empty list. | D33 (two of three views), D34, D57, 3.10 |
| R10 | Search is useful before typing, its rows have a worded action, and "Films like this" reuses the results of Tonight. | D26 to D28, 3.7, 3.8 |
| R11 | A typed request folds, shows removable parts, names what it does not know, and offers one limit at a time when nothing fits. | D22, D23, D25, 3.6 |
| R12 | Messages stand where the action was, and slow or failed requests say so in words. | 4.3, D19 |

### Acceptance Examples

- AE1. Phone, empty profile, tap on "Cozy": the mood grid is gone, the bar says "Cozy", the first card starts at most 200 px under the viewport top, and its reason and "Add to list" are visible. Covers R3, R4.
- AE2. A profile that loved one film close to three of five picks: one card leads with that film; the other two lead with a feel pair of their own. Covers R5.
- AE3. "Not this" with the new request failing once: "Try again" sends one request for a film and no feedback. Covers R12.
- AE4. Three new "Loved it" ratings, then "Show my picks": the line gives N, and N equals the films that are missing from the set computed without those ratings. "Show five more" shows no such line. Covers R8.
- AE5. "like Arrival but newer, under two hours": three chips with a remove mark ("Close to Arrival", "Released 2017 or later", "Up to 120 min") and the chip "Solo" without one. Covers R11.
- AE6. "a silent western from 2024": a line starts with "Not used:" and names "silent". Covers R11.

### Success Criteria

- Every D-number in the table above passes, apart from the listed deviations.
- Guard E prints identical picks, identical top 20 with scores and the same checksum on the last commit.
- The visual acceptance has no open defect.

### Scope Boundaries

Not in this pull request:

- a change under `src/engine`, a database migration, a run of setup or refresh on any catalogue;
- posters. The origin rules them out. When the optional TMDB data is on, its rating and credit stay in the detail and the image goes.

#### Deviations from the origin file

| Origin | Here | Reason |
|---|---|---|
| D33: three views | Saved and History | "Following" has no data until S7. The switch takes a third part without a layout change. |
| 3.3: three columns on a laptop from 1180 px | two columns: moods, then request and cards | The right column holds only the fresh shelf (S5) and Coming soon (S7). An empty column would look broken. |
| 3.10: History shows ratings only | a closed group "Films you sent away with Not this" stays at the end of History | Today it is the only way to take a "Not this" back. D21 keeps these films out of Hidden films. |
| D33: each Saved row shows the saved reason | no reason line for a film saved from Search or with a private line | There is no line, or it must not be stored (KTD8). |
| 3.15: hit rate on You | "34 films rated" and the link "Your stats and badges" | The hit rate is D35 in S6. |
| 3.15: the row "Email" | absent | S8. |
| 4.8: two actions in Your data | "Delete my profile" only | It is the present action. Resetting ratings alone needs a new endpoint and belongs to S9. |
| 3.6: "Which Frozen?" and nearest films for a series | the present answers with the new words | Both change which films a typed request gives. |
| 3.6: "Not used: "silent"." | "Not used: "silent" as a limit. CineMatch does not know this about its films." | The words still take part in the match by meaning. Taking them out would change picks. |
| U1: three test files use `fast-check` | four, with `src/server/admin/__tests__/marks-io.test.ts` | The search for the plan missed it. In version 5 `assert` and `sample` return a promise, so each call is awaited. |
| U1: style files only | `Tonight.tsx`, `SimilarFilms.tsx` and `PickList.tsx` lose `behavior: 'smooth'` | A smooth scroll set in a script ignores the reduced-motion rule of the stylesheet. |
| U1: spacing repairs on the not-found page | a new `src/app/not-found.tsx` with three lines of text | The framework's page paints its own white background and sets the serif at 14 px. |
| 2.2: `--shadow-tint` is not in the list | kept, neutral, without a use outside Admin | The backdrop of the Admin dialogs needs it. |
| U2: the title is marked in the reason line | in the card line only (`whyTitle`), not in the sentences of the detail | The detail list has no use for the mark yet. |
| U2: a line per film from the listed forms | one more last form, "Speed is an action film." | Three films without tags can share genre, length and year. No set of the check needs it. |
| U2: "as you asked" | only when the film meets two words, at most once per card | One word gives no pair. The film then gets a line of its own two words. |
| U2: critic score and awards | out of the card line and the detail list, only in the film view | They are facts, not reasons. No screen shows them until U3. |
| U2: the average of the loved films | needs five loved films and averages those with tags | A loved film without tags has no place on the axes. |
| U2: the listed files | also `candidates.ts`, `cover-art.ts`, `UnderstoodChips.tsx`, `src/llm/try.ts` and `e2e/catalogue.spec.ts` | They use the changed fields, words or lines. The chips name an axis word from 0.4 and 0.6, as the cards do. |
| U3: "Films like this" in the detail | absent | The route that takes a film belongs to U9. |
| U3: the marker of loved films | on Tonight only; Search and Similar draw the scales without it | Only Tonight reads the profile summary. |
| U3: "Change limits" | on Tonight only; Similar shows the message alone | Similar has no limits panel. |
| U3: `InlineMessage` for every card | Search keeps the status line at the top until U9 | Its results are not a pick list, and U9 rebuilds the screen. |
| U3: TMDB rating and credit in the detail | only when the film has a rating with votes | The poster is gone, so without a rating nothing comes from TMDB. |
| U3: facts in the detail | also a row "Awards" | U2 took the awards out of the reasons, and no other place names them. |
| U3: five cards inside the laptop viewport | the test asks for the twelve moods, the block beside the text and no sideways scroll | The new card is taller by design. |
| U3: the listed specs | also `catalogue.spec.ts` | It read the facts line by its old class. |
| U4: the listed files | also `usePicks.ts`, `PickList.tsx`, `SimilarFilms.tsx`, `UnderstoodChips.tsx`, `ResetProfile.tsx` | The failure that keeps the last good set, the short set and the forgotten request live there. |
| U4: the listed specs | also `narrow.spec.ts`, `feedback.spec.ts` and `seen.spec.ts`, one "Change" press each | They press a control that is folded while cards are on screen. |
| U4: Understood | for a mood the chips name only what the bar does not (a ceiling, an age rule, left-out genres) | The bar already names the mood, the company and the length. |
| U4: polite live region | one short status line; the card list is no live region, on Similar too | A live list reads five whole cards aloud. |
| U4: the limits line above cards on a phone | hidden with the chooser; it shows under the bar when a card or a short set opens the limits | The bar names the limits. A second line costs the first card its place. |
| U4: focus after a change of a limit | stays on the limit | The person may change a second one. The status line says the result. |
| U5: My list has no link to History | a plain "History" link under the title of My list | With five tabs nothing else leads to History until the Saved and History switch lands. That switch removes the link. |
| U5: the bar at the top of a phone | kept, with the wordmark only | It names the app and is the way to Tonight from Admin and an unknown address. |
| U5: editing About you | Save and Cancel both go to You | The form opens from You. The Taste tab leaves it for the films. |
| U5: the lead of Taste | hidden from sight on a phone over the films, still read aloud; shown over the first questions | Two lines of lead cost the first screen a row of films (two whole films, not four). |
| U5: the listed specs | also `consumer-routes.ts` (the three You screens and a hidden film) | Every spec that walks the screens covers the new ones. |
| U6: the three ratings of a row | the shared control keeps `radiogroup` and `aria-checked` | One control serves Taste, the cards and the lists. Section 5 allows a radio group. |
| U6: pack progress | read from `/api/v1/badges`; `themes.ts` is unchanged; the onboarding answer also holds `lovedAxes` | The badges already count both numbers of each pack. The scales need the axes. |
| U6: progress of the starting pack | every rated film counts toward ten; no "Loved" line | It has no badge and no fixed list of films. |
| U6: Taste on a laptop | "Add a film you know" stands above the scales; the scales and the last rated films show from 1180 px | The focus order follows the page order. A narrower page has no room for a third column. |
| U6: the lead of Taste | shown on a phone again | Rows replace the grid, so the four whole films no longer apply. |
| U6: the badge list | no longer on Taste, stays on Stats; a new badge is one line over the rows | The pack progress shows the same counts. |
| U6: "Show more" | opens all the remaining films at once | One tap, and the focus stays easy to follow. |
| U6: the listed files | `ChoiceChips.tsx` unchanged; `first-paint.spec.ts` changed too | The pack chips are their own component. The title "Taste" also matches the tab, so the spec looks for the heading. |
| U7: where the count comes from | its own request, `POST /api/v1/recommend/changed`, sent once the cards are on screen; the recommend body and answer are unchanged | The picks never wait for the second ranking. |
| U7: the request ranked again | the server keeps the last 20 answered requests in memory; a profile reset drops them | The log leaves out the text vector, and reading the text again could call the language model. |
| U7: the onboarding answer | each rating also holds its stored kind and 1-10 rating | An old 1-10 row weighs differently from its level, so it must go back exactly. |
| U7: when the record is written | after each saved rating on Taste, so any way out of Taste keeps it | The line belongs to the first set after the visit, not to one button. |
| U7: a replaced card | the line goes away after "Not this" and returns on Undo; no line when the comparison fails or more than 100 films changed | The count would no longer be true. |
| U7: a set of fewer than five | "This set is the same as before your new ratings." | "These five" would be wrong. |
| U7: the listed files | `usePicks.ts` unchanged; `runtime.ts`, `api.ts`, `save-queue.ts`, `Onboarding.tsx`, `layout.css`, README and `api.test.ts` changed too | They carry the record, the kept requests and the route. |
| U8: the listed files | also `list-view.ts`, `useRatings.ts`, `RatingChoice.tsx` and `tabs.ts` | They hold the orders and months, the words of a removed rating, the icons and the address inside a tab. |
| U8: the listed specs | also `lists.spec.ts`, `lists.ts`, `consumer-routes.ts`, `header-fit.spec.ts` and `search.spec.ts` | The checks of the two views have their own file. The others visit History by its new address. |
| D34: "Remove this rating" on every History row | a series says "Remove from History" | It leaves with its seasons, not only with its rating. |
| U8: the icons of the ratings | a heart, a circled minus and a cross, on Stats too | One set of icons serves both screens. |
| U8: a profile with no marks at all | one state for both views, with the ways to Taste and to Tonight | A new visitor needs both ways. With any mark, each view has its own empty text. |
| U8: the height of a Saved row | 89 px with a reason of one line, 113 px with two | The 88 px rule is for History. The reason is shown whole. |
| U8: a mark brought back by Undo | takes the time of the Undo, so after a reload it stands first | A mark is a new row in the log of marks. |
| U9: the listed files | also `LinkRow.tsx`, `useRowChanges.tsx`, `InlineMessage.tsx`, `film-label.ts`, `tonight-session.ts`, `You.tsx`, `ProfileLists.tsx`, `src/server/api.ts` and the admin panels | They hold the shared rows and messages, the request for one film, and the toast's last users. |
| U9: the listed specs | also `lists.ts`, `consumer-routes.ts`, `design-rules`, `header-fit`, `no-keys`, `admin-profiles`, `lighter`, `you` and `picks` | They name an address, a class or a text that changed. |
| U9: the messages of the admin panels | a status line in the panel, `admin-notice` | The toast they used is gone. |
| U9: the field on Search | takes no focus on arrival | A focused field opens the keyboard over the two start groups. |
| U9: "Add to list" on a listed film | reads "On my list", and a second tap takes the film off; the line says "On your list" | One button both ways, as on a pick card. |
| U9: a search row | no "Not this"; "Hide this film" and the rating are in the detail | "Not this" replaces a pick, and a search has none to replace. |
| U9: a person's films | open at `/search?person=<id>` inside Search | The address can be reloaded, and Back returns to the words. |
| U9: "Seen it" on a series row | marks the series as seen in full and opens the row | The seasons and the rating are one tap away. |
| U9: a film with no text vector in `like` | opens the chooser with the same note as an unknown id | Nothing can be compared with it. |
| U9: the label "Understood" | "Understood as" | The toggles stand in the same list, so the label starts a sentence. |
| U10: "Close to Arrival" taken back | "Released 2017 or later" and "Shorter" leave with it | They compare with that film; without it they have no meaning. |
| U10: `drop` lists every part | a part that names a limit of the panel also changes the panel | The panel would show a limit that is not in force. |
| U10: rows of a request no film fits | also "Older than Arrival too", "Any pace", "Scary films too", "Western too" | The requirements name only year, genre, length and company; every limit needs a row. |
| U10: a count | stops at 100 and says "100 or more films" | A blocked request needs no exact large number, and the count stays fast. |
| U10: no film and no limit to take away | "No film fits this" and "Try another mood, or say it in other words." | There is no row to offer, for example when every film of a mood is hidden. |
| U10: a negated genre beside the never genres | two chips, and only the one from the text has a remove mark | The never genres belong to the profile. |
| U10: `--radius-l` in Admin | `--radius-m` | The token does not exist, so four Admin panels had square corners. |

#### Deferred to Follow-Up Work

- S5: shelf, visit strip, release chips (D24), release reasons (D42), the year pack first on Taste, the right laptop column.
- S6 to S8: Stats, "Seen it?", Coming soon, Follow, email.
- S9: onboarding, About you, About and Admin restyling, D54 to D56, D58. These screens take the tokens now and must stay usable.
- Banners and the social preview image in the old accent colour: S9.

---

## Planning Contract

### Key Technical Decisions

**KTD1. New values under the present token names, in the present files.**
`src/styles/tokens.css` keeps `--text-xs` to `--text-2xl` and gains `--text-3xl`, the `--leading-*` and `--weight-*` tokens, the surfaces, `--inverse`, `--accent-soft` and 15 block colours.
Each colour is written in `light-dark()` and in the fallback places, as today.
`--shadow-s`, `--shadow-m` and `--shadow-l` become `none`, as in 2.2. `--shadow-tint` stays for the backdrop in `admin.css`. `--cover-*` goes with its last user in U9.
`src/styles/__tests__/tokens.test.ts` states the new rules: a view switch is filled with `--inverse`, a value with `--accent` or `--accent-soft`.

**KTD2. Admin is protected by one scope, and nothing else is.**
`.admin` sets the five text sizes of 4.10. Shared controls inside `.admin` inherit them.
`SiteHeader` stands outside `.admin` and follows the consumer scale.
Every other screen takes the larger type at once, so U1 checks all of them (see "Risk 2").

**KTD3. The reason line is chosen after the ranking, from facts the response already has.**
`recommend()` returns films, order and facts. `cardLines` in `src/server/reason-line.ts` then chooses one sentence for each card.
Its input gains the film's own four values, so a line is possible for a film without engine facts.
It never adds, drops or moves a film, so the guard cannot change.
The candidates of one card, in order:

1. the loved film: "Close to **Once**, which you loved."; key: the loved film;
2. the seed of the request, with the true differences in years and minutes; key: the seed;
3. the mood or typed words that the film meets: "Gentle and slow, as you asked."; key: the word pair;
4. an answer from About you; key: the kind of answer; the line stays private;
5. every other pair of the four feel words, the pair farthest from the middle first;
6. for a film without tags: "A 95-minute comedy from 1994."; key: genre and length. When that key is taken: "From 1994, a comedy of 95 minutes."

The walk goes in rank order. A key leads one card at most, and a pair counts the same in either order.
The four feel words always exist for a tagged film (middle words included), which gives six pairs, so five tagged films always get five different lines.
Director, critics, awards and "lesser known" leave the reason. The first three stand in the facts line, the last in the detail.

**KTD4. A replacement knows the lines on the page.**
Each pick carries `whyKey`. The client sends the optional field `taken` with the film id and key of each card that stays.
`cardLines` leaves these keys out, and the listed films use none in the new answer.
The keys are a closed set of short codes and film ids. They are checked and never logged.
The optional language model gets the chosen line of each card as its only reason, in place of the engine's reason lines, so a critic score or an award cannot come back.
Its line is kept only when it holds the lead (the film title, or both feel words) and does not repeat the first four words of another line. Otherwise the template line stands.

**KTD5. One component owns the request on Tonight.**
`Tonight` holds one of three states: open, folded, folded with the limits open. The cards belong to `usePicks`, as today.
The last request lives in module memory beside `src/components/session-picks.ts`, not in browser storage. A reload starts fresh.
"Show my picks" and "Films like this" both open Tonight with a request, so there is one results view.

**KTD6. The detail is a block of its own, used by every row and card.**
`FilmDetail` gets a film and an optional reason list. The card uses it in U3, the lists in U8 and Search in U9.
The present disclosure pattern stays: the button names a mounted panel. The card list sets `overflow-anchor: none`, and closing keeps the button in view.

**KTD7. "Changed because of ratings" is a second ranking with the earlier ratings.**
Taste records, for each film rated in this visit, the value before the first change (or none).
The next set sends it once as the optional field `ratingsBefore`, at most 100 films.
The server builds a second profile: the stored reactions without the present ratings of these films, plus the earlier values. It runs `recommend()` again with the same request, day, exclusions and About you answers.
The response gains `changedByRatings`: the shown films that the second set does not hold.
The second run renders nothing, stores nothing and calls no language model.
An as-of-time query is not used, because clearing a rating deletes its row.

**KTD8. The saved reason uses the present request log, without a migration.**
The guard and the gate open `cat-e` through the same code that applies migrations, so a new column would write to a folder that must stay as it is.
A reaction already stores `request_id`. The log row's JSON gains `lines` (film id to reason) for lines that are not private.
My list reads the line of the saving request. A film saved from Search, or with a private line, shows no reason.
The log goes with the profile, as today. `resetMarks` also deletes the profile's log rows, because the lines name loved films.

**KTD9. Addresses.**

| Address | Shows |
|---|---|
| `/` | Tonight; `/?like=<film id>` opens it with "Films like this" |
| `/search`, `/onboarding`, `/list` | Search, Taste, My list; the addresses do not change |
| `/list?view=history` | History; `/history` redirects to it |
| `/similar` | redirects to `/search` |
| `/you`, `/you/hidden`, `/you/data` | new |
| `/stats`, `/about`, `/onboarding?about=edit` | as today, reached from You, which is the current tab there |

**KTD10. Removed parts and "nothing fits" share one field.**
The optional field `drop` lists parts of the request to leave out: `seed`, one of its modifiers (`lighter`, `darker`, `shorter`, `faster`, `newer`), `person`, `runtime`, `era`, `released`, `genres`, `axes`, `without`, `company`, `documentaries`, `lesser_known`, or one applied word.
The server parses the whole sentence, merges it with the limits panel and the preset company as today, and then removes the parts. The sentence stays as typed.
So `runtime` clears the limit of the panel and of the text, and `company` sets "Solo", because an absent company would bring the preset back. A mood request uses the same parts.
The client then shows the limits of the answer in the limits line and keeps them for the next request.
The company chip has no remove mark, as in 3.6; only a "nothing fits" row such as "Without kids" drops it, after a tap. The age rule of a child's own profile is never a part and never drops.
The number beside each "nothing fits" row counts the films that pass the filters without that part, through the present candidate source. It is no ranking.
The count query has no vector and no target, because the source otherwise joins two lists that are each cut at the limit.
A count over one second is left out, as section 9 allows. A count at the query limit shows as "100 or more".

**KTD11. `fast-check` 5 by hand.**
U1 raises it from 4 to 5. It is used in three test files.
If they need more than small edits, it stays at 4 and the unit report says so.

### High-Level Technical Design

Directional, not a specification of names.

How one request becomes five cards:

```mermaid
flowchart LR
  B[request body] --> P[parse text]
  P --> D["leave out `drop` parts (U10)"]
  D --> R["recommend(): films and order (unchanged)"]
  R --> V[film views, directors, critics]
  V --> C["cardLines(): one distinct line per film (U2)"]
  C --> S[response]
  D -. "only with `ratingsBefore` (U7)" .-> R2["recommend() with the earlier ratings"]
  R2 -. "ids only" .-> N[changedByRatings] --> S
  D -. "only with no film (U10)" .-> Q[count without each part] --> S
```

States of Tonight:

```mermaid
stateDiagram-v2
  [*] --> Open
  [*] --> Loading: opened with a request
  Open --> Loading: mood, Find
  Loading --> Folded: films
  Loading --> Failed: error or timeout
  Failed --> Loading: Try again
  Loading --> NothingFits: no film
  NothingFits --> Loading: a row
  Folded --> Open: Change or Edit
  Folded --> Loading: limit changed, chip removed
```

States of a card's action area:

```mermaid
stateDiagram-v2
  [*] --> Actions
  Actions --> OnList: Add to list
  OnList --> Actions: press again or Undo
  Actions --> Rating: Seen it
  Rating --> Actions: Not seen yet
  Rating --> Rated: a rating
  Rated --> Rating: Undo
  Actions --> Finding: Not this, feedback saved
  Finding --> NewFilm: film found
  Finding --> OldCard: no other film
  Finding --> FindFailed: request failed
  FindFailed --> Finding: Try again, one request
  NewFilm --> Actions: Undo
  Actions --> SaveFailed: feedback failed
  SaveFailed --> Actions: Try again
```

### The three known risks

**Risk 1: card actions and rating control at 390 px and 360 px.**
Decision: the actions wrap (`flex-wrap`) and keep their words; the rating control is a grid of three equal parts without icons and stacks when the control is narrower than 300 px (a container query).
Proof: `e2e/narrow.spec.ts` at 360 px and 320 px, for a pick card, a Taste row, a Saved row with the rating open and a History row. Each word fits its button, each button is 44 px high, and nothing scrolls sideways. The bounds come from the elements, not from recorded pixels.

**Risk 2: the type scale moves every screen.**
Decision: U1 changes the tokens and then visits every consumer route at 390 px and 1440 px in both themes.
Screens that a later unit replaces (Tonight, card, header, Taste, lists, Search, Similar) need only pass the no-overflow test until then.
Screens that no later unit touches must be finished in U1: Stats, About, the About you form, the first steps of onboarding, series cards, the not-found page. Repairs there are wrapping and spacing only.
Admin keeps its sizes by KTD2. U1 proves it: the computed sizes of six named Admin elements equal the present ones.

**Risk 3: weak reasons for an empty profile.**
Decision: a weak line is a line with no loved film, no request word, no About you answer and no feel word, which is candidate 6 of KTD3.
U2 adds `npm run eval:reasons -- --dir <folder>`. It prints the five lines of all 12 moods for an empty profile and for the rated fixture profile, with a count of repeats and weak lines.
S2 is accepted when the run on `data/fresh/cat-e` shows no repeated key, no repeated first four words, no weak line on a tagged film and at most one weak line in a set. The unit report quotes the 60 lines of the empty profile.
The run also marks each line that uses a middle word such as "steady pace". More than one such line in a set is not a failure; the reviewer of the unit reads those sets once and may change the template words.
One change of the templates is allowed when the check fails. A second failure stops the work with a report. The films are never changed to get a better line.

### Assumptions

- The mood request sends the same exclusions in both rankings of KTD7, so an exclusion does not count as a change.
- The About you step that a first visitor sees on Taste stays as it is; onboarding is S9.
- Words of 4.11 apply to every string a unit touches. The copy test D56 is S9.
- A browser spec may use the fixture catalogue only. Where the fixture has no film for a case (D22, D23, D25), the unit test covers the server part and the spec uses a sentence that the fixture answers.

### Sequencing

U1 comes first because every later unit uses its tokens.
U2 gives the card its data; U3 builds the card; U4 puts it on Tonight.
U5 moves the content of the removed tabs before Taste and the lists are rebuilt.
U7 needs the request memory of U4 and the ratings of U6.
U10 is last because it needs the folded bar of U4 and the like-request of U9.
The units run one after another on one branch. No two run at the same time, because most of them edit `src/i18n/en.ts` and `src/styles/`.

---

## Implementation Units

| U | Title | Main files | Depends on |
|---|---|---|---|
| U1 | Tokens, base rules, Admin scope, `fast-check` 5 | `src/styles/*`, `src/app/theme.ts` | - |
| U2 | Card data and reason rules | `src/server/reason-line.ts`, `src/server/films.ts` | - |
| U3 | Film card and its detail | `src/components/FilmCard.tsx`, `PickList.tsx`, `usePicks.ts` | U1, U2 |
| U4 | Tonight: chooser, folded request, limits | `src/components/Tonight.tsx` | U3 |
| U5 | Five tabs, You, Hidden films | `src/components/SiteHeader.tsx`, `src/app/(pages)/you/` | U1 |
| U6 | Taste rows, packs, progress | `src/components/Onboarding.tsx` | U3, U5 |
| U7 | "Your ratings changed N of these 5 picks" | `src/server/recommend-service.ts`, `src/server/profile.ts` | U4, U6 |
| U8 | My list: Saved and History | `src/components/ProfileLists.tsx`, `src/server/reactions.ts` | U3, U5 |
| U9 | Search rows and "Films like this" | `src/components/SearchResults.tsx`, `src/server/search.ts` | U4, U8 |
| U10 | Typed request: chips, unused words, nothing fits | `src/components/UnderstoodChips.tsx`, `src/server/parse-text.ts` | U4, U9 |

Rules for every unit:

- One commit at least, after `bash scripts/gate.sh` prints PASS. Each spec named in the unit runs alone, once.
- Test ids keep their names unless the unit lists them. A spec that a unit breaks is repaired in that unit.
- Strings go to `src/i18n/en.ts`. A user-visible change adds a line to `CHANGELOG.md` under Unreleased, with no date and no version.
- A unit removes the styles and strings it made unused.

### U1. Tokens, base rules, Admin scope, fast-check 5

- **Goal:** the whole product uses the values of section 2, and Admin keeps its sizes.
- **Requirements:** R2. Closes D1, D3, D4, D7 and the 16 px floor of D13. Starts D2, D5, D6, which later units keep green.
- **Dependencies:** none.
- **Files:** `package.json`, `package-lock.json`, `src/styles/tokens.css`, `base.css`, `layout.css`, `controls.css`, `cards.css`, `screens.css`, `admin.css`, `src/styles/__tests__/tokens.test.ts`, new `src/styles/__tests__/contrast.test.ts`, `src/app/theme.ts`, `public/manifest.webmanifest`, `scripts/icons.ts` and the files in `public/icons`, new `e2e/design-rules.spec.ts`, new `e2e/narrow.spec.ts`, the three test files that use `fast-check` (`src/server/__tests__/search.test.ts`, `stats.test.ts`, `src/engine/__tests__/invariants.test.ts`).
- **Approach:**
  - Run guard E first and keep its output as the baseline.
  - Raise `fast-check` in its own commit, by KTD11.
  - Replace the tokens (KTD1). Remove capitals, letter spacing and shadows outside `admin.css`. An edge that a shadow gave becomes a surface or a 1 px rule.
  - Focus ring 3 px, reduced motion as in 2.4 with a computed duration of 0 s.
  - Chosen states: view switches `--inverse`, values `--accent`, both with weight 600.
  - Add the Admin scope (KTD2). Keep the two page background values of `theme.ts` and the manifest equal to `--bg`. Regenerate the icons with `npm run icons`.
  - Finish the screens named in "Risk 2".
- **Patterns to follow:** `.docs/solutions/best-practices/themes-from-one-token-file-2026-11-25.md`, `.docs/solutions/developer-experience/layout-assertions-use-bounds-not-captured-pixels-2026-12-03.md`.
- **Browser specs rewritten:** none by design. Run `tap-targets`, `header-fit`, `first-paint`, `admin-overview`.
- **Test scenarios:**
  - The token test finds each value of 2.1, 2.2, 2.3 and 2.4, and equal values in the `light-dark()` block and the fallback places.
  - The contrast test computes each pair of 2.2 and 2.3 in both themes; it fails for a text pair under 4.5 and a control border under 3.0.
  - A style test finds no uppercase, no letter spacing above 0 and no shadow outside `admin.css`.
  - `design-rules`: on each consumer route on a phone no visible text is under 14 px; with reduced motion each computed `transition-duration` is 0 s; tabbing through Tonight and Taste shows a 3 px accent outline each time.
  - `design-rules`: six named Admin elements keep their present computed sizes.
  - `narrow`: no consumer route scrolls sideways at 360 px and 320 px.
- **Verification:** gate PASS, the two new specs pass, guard E identical, the version of `fast-check` stated.
- **Next unit needs:** the baseline output of guard E and the list of routes in `design-rules`.

### U2. Card data and reason rules

- **Goal:** the service gives five different, truthful reason lines and the facts the new card shows.
- **Requirements:** R1, R5. Closes D14, D15; the data half of D16.
- **Dependencies:** none; runs after U1 on the branch.
- **Files:** `src/server/films.ts`, `src/server/reason-line.ts`, `src/server/reason-templates.ts`, `src/server/recommend-service.ts`, `src/server/api.ts` (profile summary), `src/llm/explain.ts`, `src/i18n/en.ts`, `src/i18n/index.ts`, new `src/eval/reasons.ts`, `package.json` (script `eval:reasons`), `src/server/__tests__/reason-line.test.ts`, `src/llm/__tests__/service.test.ts`, `src/server/__tests__/about-privacy.test.ts`.
- **Approach:**
  - `FilmView.look` gains pace and complexity. The view gains directors, critic score and award wins. The values are read, never derived again.
  - One module maps an axis value to its word and to its step of five (4.4). The line, the card and the scales use it.
  - `cardLines` follows KTD3. The page-level counter becomes a set of used keys.
  - A kids-fill pick leads with a feel pair of its own; "Close to 'Cozy'" stays in the reason list and in the note above the cards.
  - `whyKey` and `taken` follow KTD4. The seed line gives true differences only: no years when the film is older, no minutes when it is longer or a length is unknown.
  - Each reason of the detail list is a full sentence (3.5).
  - The response marks the place of a film title inside the reason (start and length), so the card can set it in weight 600.
  - The profile summary gains the average of the four axes over the loved films, only from five loved films on.
  - `eval:reasons` follows "Risk 3". It opens the folder as the guard does and writes nothing.
- **Patterns to follow:** the fact and template split in `reason-templates.ts`; `src/eval/arms.ts` for the command line; `.docs/solutions/developer-experience/reason-assertions-must-ignore-hidden-prefixes-2026-12-03.md`.
- **Browser specs rewritten:** the reason assertions in `picks`, `catalogue`, `feedback`, `no-keys`, `search` that expect "Directed by" or a critic score in the line.
- **Test scenarios:**
  - 12 moods with the empty and with the rated fixture profile: no repeated pair, no repeated loved film, no equal first four words.
  - A pick with a `similar_to_liked` fact, a director and a critic score: the line holds the loved title and neither of the others.
  - Two picks close to the same loved film: the second leads with something else.
  - Five films with equal values on all axes: five different pairs.
  - A film without tags: the genre and length line, no feel words. Without a length: no number of minutes.
  - A film that does not meet the word of the mood never says "as you asked".
  - `taken` with four keys: the new film's line uses none of them. An unknown key format gives a 400.
  - A line with an About you answer is marked private and does not reach the log or the language model.
  - With the language model on and a pick with a critic score: the score is not in the facts it gets, and a line without the lead is refused.
  - Two films without tags, with the same genre and length: two different lines.
  - A reworded line that repeats the first four words of another card is refused.
  - Values 0.39, 0.4, 0.6 and 0.61 give low, middle, middle and high; 0 and 1 give step 1 and step 5.
  - The marked place of a title gives exactly the title, also when the title stands twice in the line.
  - The summary has no average with four loved films and has one with five.
  - Property test: for any film facts, the ids and their order in the response equal those of `recommend()`.
- **Verification:** gate PASS, guard E identical, `npm run eval:reasons -- --dir data/fresh/cat-e` meets "Risk 3", and the report quotes the 60 lines.
- **Next unit needs:** the field names of the view, `whyKey`, `taken`, the title mark, the average in the summary, and the axis word module.

### U3. Film card and its detail

- **Goal:** the card of 3.4 with all its states, and the detail of 3.5 inside it.
- **Requirements:** R4, R12. Closes D12, D13, D16 to D20. D21 closes in U5.
- **Dependencies:** U1, U2.
- **Files:** `src/components/FilmCard.tsx`, `PickList.tsx`, `usePicks.ts`, `RatingChoice.tsx`, `SeriesCard.tsx` (rating control only), `useRatings.ts`, new `FilmDetail.tsx`, `FeelScales.tsx`, `InlineMessage.tsx`, new `src/components/title-block.ts` with its test, `src/styles/cards.css`, `controls.css`, `src/i18n/en.ts`, unit tests in `src/components/__tests__/`.
- **Approach:**
  - DOM order as in D12. `title-block.ts` maps genre and tone to one of 15 classes, or to the neutral block.
  - Three bordered buttons with words. The present `data-action` values stay.
  - `RatingChoice` shows words only, keeps its radio semantics and `data-level`, and uses the grid of "Risk 1".
  - A film title inside the reason has weight 600. The server marks its place; the client does not search the text.
  - `InlineMessage` shows text, an optional "Undo" and an optional "Try again" where the action was. Failures use `role="alert"`, changes one polite region.
  - `usePicks` keeps apart "feedback failed", "the new film failed" and "no other film". The last one puts the old card back with "No other film fits these limits."
  - The detail shows the marker of loved films from five loved films on. The average comes with the profile summary (U2).
  - The poster image goes; the TMDB rating and credit move into the detail.
- **Patterns to follow:** `.docs/solutions/logic-errors/disclosure-controls-must-name-a-mounted-panel-2026-12-03.md`, the notes on replacement state and on one announcement in `.docs/solutions/logic-errors/`, `.docs/solutions/conventions/tmdb-display-only-licence-2026-11-16.md`.
- **Browser specs rewritten:** `picks` (poster, facts), `feedback` (replace, undo, messages), `lighter` and `seen` (detail, rating words), `no-keys`, `tap-targets`, `first-paint` (card selectors), `search` and `series` (rating words). Test ids that go: `film-poster`. Test ids that stay: `film-card`, `film-why`, `card-more`, `card-details`, `card-replacing`, `rating-choice`, `tmdb-credit`.
- **Test scenarios:**
  - Each genre of 2.3 gives its family; tone 0.2, 0.5 and 0.8 give light, middle and deep; no tags gives neutral and no feel line.
  - The card has facts, title, feel, reason, credits, actions and detail link in this order, and no single-letter cover.
  - At 360 px the three words are whole and nothing scrolls sideways. The rating control stacks in a 290 px container.
  - "Not this" on card three: another film stands in the slot, `scrollY` is unchanged, "Undo" brings the first film back.
  - The replacement fails once: "Try again" sends one film request and no feedback request. The feedback fails: "Try again" sends the feedback.
  - No other film: the old card is back with the message and "Change limits".
  - The detail opens with `aria-expanded="true"`, the reasons, four scale rows with their text for assistive technology, the excerpt and the rating control; the address does not change.
  - "Add to list" pressed twice: "Removed from your list." and "Undo".
- **Verification:** gate PASS, the listed specs, `narrow` with the card added, guard E identical.
- **Next unit needs:** the props of `FilmDetail` and `InlineMessage`.

### U4. Tonight: chooser, folded request, limits

- **Goal:** one screen to ask, and the films first after a choice.
- **Requirements:** R3, R12. Closes D9, D10, D11.
- **Dependencies:** U3.
- **Files:** `src/components/Tonight.tsx`, `MoodPicker.tsx`, `FreeTextInput.tsx`, `TonightFilters.tsx`, `LoadState.tsx`, `tonight-request.ts`, `visitor.ts`, new `FoldedRequest.tsx`, new `tonight-session.ts` with its test, `src/app/(pages)/page.tsx`, `src/styles/screens.css`, `layout.css`, `src/i18n/en.ts`.
- **Approach:**
  - Phone order: title, 12 moods in two columns, the text field with "Find", the limits line. The invitation for a new visitor and the line about the preset company stand under the limits line, so D9 holds with them.
  - The folded bar is sticky with the values of 3.3. Under 600 px of viewport height it scrolls with the page. `scroll-padding` equals the bar heights.
  - "Change" opens the chooser with the same values and the focus on the chosen mood. The focus goes to "Five for tonight" when films arrive.
  - Limits follow 4.2: a change applies at once; "Done" closes the panel.
  - Loading words come after 1 s and "This is slow. Still trying." after 8 s, with a clock the test owns.
  - From 1180 px the moods stand as a list with hints at the left, as in "Deviations". From 1000 to 1179 px they fold as on a phone.
  - `tonight-session.ts` holds the last request (KTD5).
- **Patterns to follow:** `.docs/solutions/logic-errors/` on Enter in a form that holds a search field; `.docs/solutions/developer-experience/a-test-owns-its-clock-2026-12-22.md`; the head script in `visitor.ts`, which must keep the first paint stable.
- **Browser specs rewritten:** `picks`, `catalogue`, `no-keys`, `trust`, `lighter`, `tap-targets`, `first-paint` ("Find films" becomes "Find"; `filters-toggle` keeps its id with the words "Change limits"; steps that choose a second mood press "Change" first). `header-fit` where it reads the invitation. Test ids that go: `filters-summary` becomes `limits-line`.
- **Test scenarios:**
  - At 390 by 844 the 12 moods, the field and the limits line are above the tab bar without a scroll.
  - A tap on "Cozy": the first card starts at 200 px or less; title, reason and "Add to list" are in the viewport.
  - The mood grid is hidden with cards on screen; "Change" shows it with "Cozy" marked and focused.
  - A new limit with cards on screen asks again and keeps the mood.
  - A viewport of 390 by 560: the folded bar is not fixed.
  - The request fails: the message and "Try again" stand in place; the last good set stays when there was one.
  - A short set names its size and offers "Change limits".
  - A held answer: words after 1 s, the slow message after 8 s.
- **Verification:** gate PASS, the listed specs, guard E identical.
- **Next unit needs:** how to open Tonight with a stored request.

### U5. Five tabs, You, Hidden films

- **Goal:** five labelled places, and a home for what the old menu and History held.
- **Requirements:** R6. Closes D8, D21, D52.
- **Dependencies:** U1. It runs after U4.
- **Files:** `src/components/SiteHeader.tsx`, `ThemeControl.tsx`, `ResetProfile.tsx`, `ProfileLists.tsx` (hidden films leave), `Onboarding.tsx` (the About you summary leaves), `AboutSummary.tsx`, new `You.tsx`, `HiddenFilms.tsx`, `BackLink.tsx`, new pages under `src/app/(pages)/you/`, `src/app/(pages)/similar/page.tsx`, `src/app/layout.tsx`, `src/styles/layout.css`, `src/i18n/en.ts`.
- **Approach:**
  - Tab bar and top bar follow 3.1. The current tab follows KTD9.
  - The header search and the "More" menu go. Admin keeps its address; the README states it where it names the menu.
  - Until S9 the consumer bars still show in Admin, as today.
  - You follows 3.15 with the listed deviations. Each row shows a current value from the present endpoints.
  - "Appearance" is a view switch with the present storage key.
  - Hidden films: rows with "Show again" and "Undo". The birth-year editor in History goes; the year is edited in About you.
  - `/similar` redirects in U9, when its content has moved. In this unit it stays without a link in the navigation.
- **Patterns to follow:** the page shell in `src/app/(pages)/`; `.docs/solutions/logic-errors/admin-access-must-fail-closed-2026-12-02.md`.
- **Browser specs rewritten:** `header-fit` (whole), `admin-access`, `admin-overview`, `admin-token` (no link to Admin in the navigation; they open the address), `admin-titles` and `search` (the header search goes; they open `/search`), `about-you` (summary and year), `taste-age` (year editor), `feedback` (tab names, hidden films, delete the profile), `tap-targets` (menu). Test ids that go: `history-age`, `age-save`, `age-remove`. New: `you`, `hidden-films`.
- **Test scenarios:**
  - A phone shows exactly five links with their words in order, one with `aria-current="page"`; no "More".
  - `/stats`, `/about` and `/you/hidden` mark "You" as current and show a back link.
  - "Hide this film" on a card: the film is in Hidden films. "Not this": it is not. "Show again", then "Undo": it is back in the list.
  - "Dark" in You changes the theme without a reload, and a reload keeps it.
  - Each row of You has a second line with a value, also for an empty profile.
  - Hidden films with a failing request shows the error, not "No hidden films."
  - Deleting the profile asks first and names what goes.
- **Verification:** gate PASS, the listed specs.
- **Next unit needs:** the current-tab rule and `BackLink`.

### U6. Taste rows, packs, progress

- **Goal:** one film per row with worded ratings, and packs that do not scroll sideways.
- **Requirements:** R7, R12. Closes D29, D30, D31.
- **Dependencies:** U3, U5.
- **Files:** `src/components/Onboarding.tsx`, `FilmSearch.tsx`, `Badges.tsx`, `ChoiceChips.tsx`, new `TasteRow.tsx`, new `PackChips.tsx`, `useRatings.ts`, `src/server/themes.ts` and the onboarding handler in `src/server/api.ts` (progress of every pack), `src/styles/screens.css`, `src/i18n/en.ts`.
- **Approach:**
  - Order of 3.9. The film grid becomes a list with six rows and "Show more".
  - Packs: the starting pack, three packs from the profile, then "All packs" in place. The year pack is S5.
  - Progress of both badges in one line with two thin bars; the numbers carry the value.
  - "Show my picks" is always enabled, waits for running saves, then opens Tonight.
  - A badge shows once as a line in place.
  - Laptop: packs at the left, rows in the middle, scales and last rated at the right.
  - The About you step of a first visit keeps its behaviour.
- **Patterns to follow:** the save queue in `src/components/save-queue.ts`; `.docs/solutions/best-practices/pack-fill-rules-need-fixture-sized-gate-tests-2026-12-03.md`.
- **Browser specs rewritten:** `onboarding`, `taste-age`, `about-you`, `lighter`, `seen`, `trust`, `stats`, `picks`, `admin-profiles`, `tap-targets` where they rate a film, open a pack or read progress. Test ids that stay: `onboarding-film`, `onboarding-continue`, `theme-chip`, `pack-default`, `film-search-*`, `progress`, `badge-progress`. The legend goes.
- **Test scenarios:**
  - Each row has one group with the three words; at 360 px no word is cut.
  - The chip container has equal `scrollWidth` and `clientWidth`; "All packs" shows every pack.
  - Six rated and three loved films of a pack: "Rated 6 of 10" and "Loved 3 of 10".
  - Pressing the chosen part clears the rating and the count follows.
  - A failed save shows the message in the row and keeps the other rows.
  - A film found by search is the first row; "Undo" takes the rating back.
  - "Show my picks" with a save still running: Tonight asks after the save.
- **Verification:** gate PASS, the listed specs, `narrow` with a Taste row added.
- **Next unit needs:** where Taste keeps the ratings of the visit.

### U7. "Your ratings changed N of these 5 picks"

- **Goal:** the first set after Taste says what the ratings did.
- **Requirements:** R1, R8. Closes D32.
- **Dependencies:** U4, U6.
- **Files:** `src/server/recommend-service.ts`, `src/server/profile.ts`, `src/components/useRatings.ts`, `tonight-session.ts`, `usePicks.ts`, `Tonight.tsx`, `src/i18n/en.ts`, `src/server/__tests__/profile.test.ts`, new `src/server/__tests__/changed-by-ratings.test.ts`.
- **Approach:**
  - KTD7. The record starts at the first change of a film and disappears when the film is back at its earlier value.
  - An empty record sends nothing and shows no line.
  - The record is used up by the first good answer. A failed request keeps it. "Try again" sends it again.
  - With no request in the visit, Tonight opens before a mood and the record waits for the first set.
  - `changedByRatings` is left out when the second ranking fails; the picks still arrive.
- **Patterns to follow:** `buildProfile` in `src/server/profile.ts`, which is pure; `.docs/solutions/logic-errors/` on undo in the reaction log.
- **Browser specs rewritten:** none by design; `onboarding` gains the case below.
- **Test scenarios:**
  - Three new "Loved it" ratings: N equals the films missing from the set of a profile without them, computed by a second call in the test.
  - A rating changed from "Loved it" to "Not for me", and a rating cleared: the second profile equals the profile before the visit.
  - A film that was on the list and is now rated is on the list again in the second profile.
  - One film rated and cleared again in the visit: no field is sent.
  - The next set and "Show five more" have no line. With N of 0 the second sentence shows.
  - The request writes one log row. The log holds no `ratingsBefore`.
  - The films and their order are the same with and without the field.
- **Verification:** gate PASS, `onboarding` spec, guard E identical.
- **Next unit needs:** nothing special.

### U8. My list: Saved and History

- **Goal:** saved films with their reason, and a compact history that can be corrected.
- **Requirements:** R9, R12. Closes D34, D57, and D33 for two views.
- **Dependencies:** U3, U5.
- **Files:** `src/components/ProfileLists.tsx`, new `FilmRow.tsx`, `src/app/(pages)/list/page.tsx`, `src/app/(pages)/history/page.tsx`, `src/server/reactions.ts`, `src/server/recommend-service.ts` (log lines), `src/server/admin/profiles.ts` (`resetMarks`), `src/styles/screens.css`, `src/i18n/en.ts`, tests beside the server files.
- **Approach:**
  - Two-part view switch in links, so the address holds the view. `/history` redirects.
  - `FilmRow` is the shared row of section 3; it opens `FilmDetail` in place.
  - The saved reason follows KTD8.
  - Order control: a native select with the four orders of 3.10.
  - History rows stand under month headings, series included, with the rating word and its icon. The "Not this" group stands closed at the end.
  - Month headings and dates use one formatter with a fixed locale.
- **Patterns to follow:** `latestReactions` in `src/server/reactions.ts`; `.docs/solutions/logic-errors/` on undo in the reaction log.
- **Browser specs rewritten:** `feedback`, `seen`, `series`, `lighter`, `about-you`, `taste-age`, `admin-profiles`, `tap-targets`, `search` where they open `/list` or `/history`. Test ids that stay: `watchlist`, `history`, `not-this`, `list-film`, `list-series`, `no-profile`, `lists-error`. `history-series` goes, because series stand among the months.
- **Test scenarios:**
  - A film saved from a pick shows its reason. Saved from Search, or with a private line: no reason and no empty line.
  - The log row holds no private line, and it goes with the profile and with `resetMarks`.
  - "Seen it", a rating: the film is in History, "Moved to History." with "Undo", and "Undo" brings it back with its reason.
  - Each order sorts by its value; films without a length stand last in "Shortest first".
  - A History row is 88 px high or less on a phone; a tap opens the rating control and "Remove this rating".
  - A failing list request shows the error and "Try again", not the empty text.
  - `/history` opens the History view.
- **Verification:** gate PASS, the listed specs, `narrow` with both rows added.
- **Next unit needs:** the props of `FilmRow`.

### U9. Search rows and "Films like this"

- **Goal:** search with useful rows, and one results view for similar films.
- **Requirements:** R10, R12. Closes D26, D27 (without "Follow"), D28.
- **Dependencies:** U4, U8.
- **Files:** `src/components/SearchResults.tsx`, `SeriesCard.tsx`, `SeedModifiers.tsx`, `FilmDetail.tsx`, `FoldedRequest.tsx`, `Tonight.tsx`, `FilmSearch.tsx`, `AboutYou.tsx`, new `recent-searches.ts`, `src/app/(pages)/search/page.tsx`, `src/app/(pages)/similar/page.tsx`, `src/server/search.ts`, `src/styles/`, `src/i18n/en.ts`, `README.md`. Removed: `SimilarFilms.tsx`, `FilmCover.tsx`, `cover-art.ts` with its test, `Toast.tsx`, the `--cover-*` tokens.
- **Approach:**
  - Groups Films, Series, People as in 3.7. The search answer gains `people` (id, name, role, number of films) from the present index. A person row opens that person's films.
  - "Recent" lives in browser storage, five entries at most, with "Clear". A blocked storage hides the group.
  - "Start from a film you loved" shows three rows, or nothing without a loved film.
  - "Films like this" opens `/?like=<film id>` (KTD5, KTD9): the folded line "Like Dune (2021)" and the four toggles Lighter, Darker, Shorter, Newer. "Faster" stays in typed requests only.
  - Remove the generated covers and the toast with their last users. The README sentence about covers goes.
- **Patterns to follow:** `.docs/solutions/best-practices/themes-from-one-token-file-2026-11-25.md` for removing tokens; the hit list `via` in `src/server/search.ts`.
- **Browser specs rewritten:** `search` (whole), `series`, `seen`, `catalogue`, `feedback`, `trust`, `tap-targets` (Similar), `admin-titles`, `admin-add-title`, `admin-backups` (they read results from `/search`). Test ids that go: `seed-chosen`, `similar-closest`, `toast`. On Search `film-card` becomes `search-film`.
- **Test scenarios:**
  - One earlier search and one loved film: both groups have a row. Neither: the page shows the field and its help line.
  - Each film row has "Add to list"; a film on the list says so. A series row opens the present controls.
  - A director's name gives one person row with the number of films; the row opens these films.
  - No exact title: "No exact match. Closest titles:". Nothing: the text and "Describe it on Tonight".
  - A failing search keeps the typed words and shows "Try again".
  - "Films like this" in a detail: the folded line, four toggles, "Lighter" pressed and asked again.
  - An unknown id in `like` opens the chooser with a message, not an error page.
  - `/similar` opens Search.
- **Verification:** gate PASS, the listed specs; `grep` finds no `cover-art`, `Toast` or `--cover-` in `src`.
- **Next unit needs:** how the folded bar takes a line and chips.

### U10. Typed request: chips, unused words, nothing fits

- **Goal:** a person sees how a sentence was read and can take back one part of it.
- **Requirements:** R1, R11. Closes D22, D23, D25. Checks D2, D5, D6 on all routes.
- **Dependencies:** U4, U9.
- **Files:** `src/components/UnderstoodChips.tsx`, `FoldedRequest.tsx`, `PickList.tsx`, new `NothingFits.tsx`, `src/server/parse-text.ts` (list of unknown traits), `src/server/recommend-service.ts`, new `src/server/limit-counts.ts`, `src/i18n/en.ts`, `src/styles/`, tests beside the server files, `README.md` (typed requests), `e2e/design-rules.spec.ts`.
- **Approach:**
  - Chips and `drop` follow KTD10. Company, age rule, never genres, intensity ceiling and "matched by meaning" have no remove mark.
  - "newer" shows as "Released <year of the seed + 1> or later" and "shorter" as its limit in minutes, so a chip says what the filter does.
  - The unknown traits are a short fixed list (silent, subtitles, dubbed, black and white, streaming services, picture formats). They are named only; the parsed request and the embedded text stay as they are.
  - A request without a film returns the removable parts with their counts. Fewer than five films keep the short-set line of U4.
  - "No film fits all three" says the real number of limits; with one limit it says "No film fits this".
- **Patterns to follow:** `dropped` in `src/server/parse-text.ts`; `.docs/solutions/logic-errors/` on what no picks may claim.
- **Browser specs rewritten:** `trust`, `no-keys`, `feedback`, `picks` where they read the "Understood" list. Test ids that stay: `understood-*`, `did-you-mean`, `unclear`, `empty`.
- **Test scenarios:**
  - AE5 and AE6 in the server tests; on a phone the first card starts at 420 px or less.
  - "Up to 120 min" removed: the request goes with `drop: ["runtime"]`, the sentence stays, and the seed still applies.
  - "like Arrival but newer and shorter" with "newer" removed keeps "shorter".
  - A limit of 90 minutes from the panel and a preset company with kids: `runtime` and `company` each remove their limit, for a mood request too. The age rule of a child's profile stays.
  - Each part removed alone: the request equals the parse without that part.
  - Every part removed: a request without limits, not an error.
  - The parse of the golden text queries is the same as before the unit.
  - No film for three limits: three rows; a tap sends the request without that limit only. No limit is dropped without a tap.
  - A count that takes over one second: the row stands without a number.
  - `design-rules`: each button, tab and field on each consumer route is 44 by 44 px or more, with disclosures open.
- **Verification:** gate PASS, the listed specs, `eval:text` with its results unchanged, guard E identical.
- **Next unit needs:** none; the closing steps follow.

---

## Verification Contract

### Per unit

`bash scripts/gate.sh` prints PASS before each commit.
A spec that a unit names runs alone, once: `bash scripts/e2e.sh <name>` on ports 4317 and 4318, or on another free pair through `PW_PORT`.
Guard E runs in U1, U2, U3, U4, U7 and U10: `npm run eval:arms -- --guard E --dir data/fresh/cat-e`.
It must exit 0 and print identical picks, an identical top 20 with scores and the same catalogue checksum. It takes no `--day`.
Before this plan it printed exactly that on the branch base.

### Closing steps, in this order

1. Simplification of the whole diff, then one review with its fixes.
2. Full gate, once, by a separate run: `DATABASE_URL=pglite:data/fresh/cat-e PW_PORT=4317 bash scripts/gate.sh --full`. A failed spec runs once more alone; the report says pass, flake or real.
3. Guard E, once more.
4. Visual acceptance.
5. README pictures.

### Visual acceptance

A separate run takes screenshots at 390x844 and 1440x900 in the light and in the dark theme and compares them with the approved mockups and with section 3.
It uses a copy of a catalogue folder and its own port, never the live server. It reports; a coding run repairs.

| Screen | States |
|---|---|
| Tonight before a mood | empty profile; rated profile with a preset company; limits open |
| Tonight with films | mood; loading; failed; short set; detail open; rating open; on my list; after "Not this"; the line after Taste |
| Typed request | chips; an unused word; nothing fits |
| Films like this | one toggle pressed |
| Search | before typing; film, series and person results; closest titles; nothing found; detail open |
| Taste | rows partly rated; "All packs" open; a film added by search |
| My list | Saved; Saved empty; rating open; History; History row open; error |
| You | You; Hidden films; Your data with the question open |
| Not redesigned, check only | Stats, About, the About you form, first visit, Admin overview and Admin titles |

A defect is one of these:

- sideways scroll of the page, or a chip row that scrolls sideways;
- a control under 44 by 44 px outside Admin;
- cut, clipped or overlapping text, or a control under a fixed bar;
- text under 14 px outside Admin, or a reason under 16 px;
- a contrast failure, or a chosen state shown by colour alone;
- a missing state of the table above, or a word that differs from section 3 or 4.11;
- an accent red, a shadow, capitals by style, or a poster;
- an Admin screen with changed text sizes.

A difference from a mockup is no defect where the origin file or "Deviations" says otherwise, for example feel words in place of slider marks.
All defects are repaired in one pass and only the affected screens are taken again.

### README pictures

The product pictures in `.github/assets` show the present design: hero (light and dark), picks, rating card, dark phone, search, series card, About you, Taste, Stats.
After the visual acceptance, one commit replaces them under the same names from a demo profile at the same sizes, with their alt texts and captions corrected.
The two banners and the social preview stay (see "Deferred").
The README text changes in the unit that changes the behaviour: Admin address (U5), covers (U9), typed requests (U10).

---

## Definition of Done

- U1 to U10 are committed on `feat/redesign-base`, each with a quiet gate PASS.
- Every D-number of the R table passes, with only the listed deviations.
- `git diff` against the branch base shows no change under `src/engine` except test files, and none under `drizzle` or `eval/arms`.
- Guard E is identical on the last commit, and the full gate prints PASS.
- The visual acceptance has no open defect and the README pictures show the new design.
- `CHANGELOG.md` has the user-visible changes under Unreleased, including what was removed: the Similar and History tabs, the "More" menu, the header search and the generated covers.
- No unused style, string, component or option of a rejected variant stays.
- The pull request is open; nothing is merged.

---

## Rollout and Rollback

No data step is needed: no migration, no setup run and no new setting.
After the merge, on an explicit instruction, the live checkout builds and starts as described in the README.
Rollback is a build of the earlier main. The extra JSON key in the request log does not disturb the earlier code.

---

## Risks and Open Questions

| # | Risk or question | Decision |
|---|---|---|
| 1 | Narrow phones: actions and ratings | "Risk 1" above; `narrow` runs at 360 px and 320 px. |
| 2 | The type scale moves every screen | "Risk 2" above; U1 finishes the screens no later unit touches. |
| 3 | Weak reasons for an empty profile | "Risk 3" above; the check on the real catalogue blocks S2. |
| 4 | Nearly all of the 24 browser specs change, some of them in several units | A unit changes only the steps its screen breaks. Selectors that several specs share go into one helper file in the first unit that needs it. |
| 5 | The branch is half new and half old between units | It is one pull request and nothing is released from the middle. Each unit still leaves every route usable. |
| 6 | The second ranking doubles the time of one request | It runs only on the first set after a changed rating, and its failure does not stop the picks. |
| 7 | Reason lines in the request log name loved films | They stay inside the profile's own log, without private lines, and go with it (KTD8). |
| 8 | Is "Not used" true for words that still count by meaning? | The text says "as a limit". Taking the words out changes picks and needs its own evaluation. |
| 9 | The count beside a "nothing fits" row can be higher than the picks it gives | The ranking keeps other rules, such as few films of one series. The count says how many films pass the limits, which is what the row offers. |
| 10 | Two fixed bars cover a focused control | `scroll-padding` equals the bar heights, and `design-rules` checks that no focused control is under a bar. |
| 11 | The pull request is large for one review | The review reads it unit by unit in commit order, with this file as the map. Server and client changes stand in separate units where possible (U2, U7). |
| 12 | `fast-check` 5 needs larger test changes | It stays at 4 and does not hold the pull request (KTD11). |
