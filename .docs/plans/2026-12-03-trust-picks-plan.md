---
title: Picks You Can Trust - Plan
type: fix
date: 2026-12-03
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Picks You Can Trust - Plan

## Goal Capsule

- **Objective:** every pick and every line on Tonight is true. A never genre never appears unless the person names that genre. "With kids" shows only films made for children or families. The About-you company sets the Watching chip. A typed request is read, or the screen says what was not read. "Five more" gives the next five. Search says when it shows the closest titles instead of the film asked for.
- **Means:** one strict never rule (KTD1); one family signal for the chip, the under-13 rule and the Kids lean (KTD2); a company preset with a lean that counts once (KTD4); a text reader with word lists, a person rule, a title rule and a mood confidence rule, every one measured (KTD5-KTD9); a stateless exclude list for Five more (KTD10); a `closest` flag on both search endpoints (KTD11).
- **Authority:** the director decisions T1-T7 below win on product behaviour, except where "Deviations from the decisions" says otherwise. The KTDs win on mechanism. Fixed and not touched: the golden labels under `eval/golden/`, the About-you privacy rules, the teen rule, the age weights, `tasteWeight`.
- **Execution profile:** one pull request on branch `feat/trust-picks`. Fifteen units in the order below. U1-U9 are Opus part A (engine, parser, API, evals). U10-U12 are Opus part B (UI). U13-U15 are OpenClaw (mechanical). Each unit ends with `bash scripts/gate.sh` printing `PASS` and one checkpoint commit `fix(trust): U<n> <title>`. A resumed run reads `git log --oneline origin/main..` and starts at the first unit with no commit. Browser specs are written in U13 and run once in U15. One review with fixes (Opus) after U15. Nobody merges; the owner merges.
- **Stop conditions:** stop and report if an identity-test row without the kids rule changes (D1); if a golden P@5 differs from the expected values in "Measured facts" after the unit that owns it; if the engine stops beating a baseline; if no `aboutKids` value in the tuning range passes both A10 and A13 (KTD3); if eval:text X3 keeps a wrong mood; if any About-you answer appears in a request log, local storage, a cookie or the URL.

---

## Product Contract

### Summary

Six fixes from the critics' reports (`data/critics/*.md`), all on the picks the person sees: never genres are strict, "With kids" is a hard family filter, the About-you company presets the chip, typed requests are read or reported, "Five more" pages through a request, and search admits when it shows only close titles.

### Director decisions (owner decisions already taken, do not revisit)

- T1. Never genres are strict. D2 of the About-you plan is revoked. Only naming that genre (text or genre filter) lifts it; a seed lifts only its own genres. The "Without …" chip is true for every pick. eval:about A1 covers typed requests that name a different genre; blocking; share 0. Governs R1-R3.
- T2. One strict signal "made for children or families": a family or animation genre bucket, or rated G; never horror or war; never tone or intensity level 4 or more; never rated above PG. Used for the Tonight "With kids" chip as a hard filter, for the About-you Kids lean, its extra candidate group and its reason line, and (decided here with numbers) for the under-13 rule. Fewer than five picks show the existing "Only N films fit every limit you set." line. Blocking properties: no With-kids pick lacks the signal; no kids reason line without it. Governs R4-R9.
- T3. The About-you company presets the Tonight "Watching" chip: Kids → With kids, Partner → As a couple, Friends → a friends chip if one exists, Alone → Solo; several answers or none → the default. The person can change the chip for one request without changing the profile. The chip and the lean never count twice. Governs R10-R13.
- T4. A typed request is never guessed silently: people, titles, series, unread text, a mood confidence rule, dropped words, and an exact word list for pace and negation. Governs R14-R24.
- T5. "Five more": the next five, excluding everything shown in the chain, with the same filters; asking again is no longer silently identical. Governs R25-R28.
- T6. Search honesty: "No film called “<q>”. Closest titles:" when there is no exact or prefix match, in header search, the Similar picker, the Taste "add a film" field and the About-you favourite field; exact and prefix matches first; adding a favourite shows the added film with Undo, without leaving the form; no alternate-title data. Governs R29-R32.
- T7. Rejected for this PR: stored axes and reason words (PR B), era balance (PR B), compact cards and layout (PR C), series in picks, a film page, import.

### Deviations from the decisions

- D1. **The identity tests no longer compare rows with the kids rule byte for byte.** `src/engine/__tests__/no-about-identity.test.ts` and `no-viewer-identity.test.ts` keep comparing every other row with the unchanged snapshot files; rows with company `kids` or a viewer under 13 are checked by property (every pick has the family signal, at most five picks, no duplicates). The two JSON snapshot files stay byte-identical. Reason: T2 changes those rows by design. Measured on the 48-film fixture: 72 of 72 company-kids rows and 24 of 24 born-2016 rows change; only 5 fixture films carry the signal.
- D2. **Golden main P@5 moves from 0.642 to 0.650.** The premise "no company chip in the golden sets" is false: main q43-q46 and mood m05 use company `kids`. With the hard filter: q43 0.60→0.40, q44 0.60→1.00, q45 0.40→0.60, q46 0.60→0.60, m05 0.60→0.60. Judged coverage main 0.983→0.966 (gate floor 0.9). Relevance 0.560 and mood 0.433 do not move.

Measured, not deviations:
- The strict pool is 381 films, not the expected 450-500. The rule is kept as decided; the axis cut (tone or intensity level 4) removes 63 of 444 otherwise eligible films (for example The Iron Giant, intensity 4; The Jungle Book 2016, tone 4).
- T3 has no friends chip, so Friends presets Solo (the decision's fallback).
- T4 changes four golden text parses: q25, q26 ("a dark, slow, complex film"), q33 ("a slow-burn psychological horror") and r02 ("a slow, sad film that makes me think") gain a pace bound (stored pace ≤ 3). Their P@5 is unchanged (0.80, 0.80, 1.00, 0.40). No other golden text parse changes (mood rule: 0 of 18 golden texts change mood; no golden text has a person, title, era, negation or series word).
- Fact correction for the critics: "films by Andrei Tarkovsky" reaches Tarkovsky today only through text meaning, with no chip; after U6 it is a person request with the chip "Director: Andrei Tarkovsky".

### Requirements

**T1 never genres**
- R1. A pick never has an active never genre. Active = the stored never genres minus the genres the request names (text words or genre filter) minus the seed film's own genres. A film with a named genre and an active never genre fails.
- R2. The SQL candidate query and the memory source agree on R1 for every film.
- R3. eval:about A1 is blocking with share 0, and its explicit queries include typed requests that name a genre other than the profile's never genres.

**T2 family signal**
- R4. `familyFilm(c)` is true when the film has a mood row, has the `family` or `animation` bucket or `min_age = 0` (G), has neither `horror` nor `war`, has no rating above PG (`min_age` null or ≤ 8), and has normalised tone < 0.75 and intensity < 0.75 (stored level < 4).
- R5. Company `kids` (chip or text) is a hard filter on `familyFilm`. Fewer than five matches return fewer picks with the existing "Only N films fit every limit you set." line.
- R6. A viewer under 13 gets only `familyFilm` picks, in Tonight, the Taste grid, theme packs and the onboarding films (they share `suitabilitySql`). The "Family-safe" chip stays. The teen rule is unchanged.
- R7. The About-you Kids lean, its extra candidate group and the reason line "You said you watch with kids" use `familyFilm`.
- R8. The reason line appears only on a `familyFilm` pick (A12) and never on a With-kids-chip pick (A15).
- R9. The SQL mirror of `familyFilm` returns the same set as the TypeScript rule on the fixture catalogue.

**T3 company preset**
- R10. `presetCompany(watchWith)`: exactly `['kids']` → `kids`; exactly `['partner']` → `couple`; exactly `['alone']` or exactly `['friends']` → `solo`; none or several → `solo`.
- R11. Tonight sets the chip from the profile before the first request. A change lasts until the page is left and is never saved: not to the profile, local storage, a cookie or the URL.
- R12. Lean by chip (KTD4): Solo applies every stated company lean (today's rule); As a couple applies the partner lean only, and only when Partner is an answer; With kids applies the hard filter and no lean.
- R13. With empty answers and the default chip, picks are identical to today (identity tests, golden).

**T4 typed requests**
- R14. A person request names a director or actor by full name, or by surname under the surname rule (KTD8). It picks only that person's films and shows "Director: <name>" or "Actor: <name>".
- R15. "like <title>" seeds only on an exact or word-boundary prefix title match (KTD7). The seed chip shows the year: "Like Arrival (2016)".
- R16. "like <series>" shows "“<title>” is a series. Picks cover films only." with a search link, and no picks.
- R17. "like <typo>" with a film at trigram similarity ≥ 0.6 shows "Did you mean <title> (<year>)?" and no picks; the button resubmits with the title.
- R18. Text that reads as nothing shows "I could not read “<text>”. Pick a mood or try a genre, a director or a film title." with a search link, and no picks.
- R19. A semantic mood attaches only under the mood confidence rule (KTD6).
- R20. The word list in KTD5 is the complete list of pace, runtime, comparative, negation, era and series phrases. Each applied phrase shows in Understood; each understood but unapplied phrase shows as dropped with its reason.
- R21. A pace bound or a negation bound holds on every pick.
- R22. "noir" is a topic word, not a dark-tone word; "sci fi" with a space names science fiction.
- R23. Words read only by meaning show "Other words matched by meaning".
- R24. Golden text parses change only as listed in "Measured, not deviations".

**T5 Five more**
- R25. `POST /api/v1/recommend` accepts `exclude` (up to 100 film ids); no returned film is in it; filters and limits are the same as the first page.
- R26. A "Five more" button under the picks requests the next five, excluding every film shown in the chain and every film rejected with "Not this". Asking the same request again does the same.
- R27. "Not this" on any page refills that page from films not shown earlier in the chain; Undo puts the film back.
- R28. When no film is left: "No more films fit this request. Change the mood, the runtime or the company." and "Back to the first five".

**T6 search honesty**
- R29. Both search endpoints return `closest: true` when no title hit is an exact or prefix match and at least one title hit exists.
- R30. Header search, the Similar picker, the Taste add field and the About-you favourite field show "No film called “<q>”. Closest titles:" when `closest` is true.
- R31. Exact matches rank first, then prefix matches, then the rest.
- R32. Adding a film in the About-you favourite field or the Taste add field shows "Added <title> (<year>)." with Undo, and the form stays open.

---

## Measured facts

All numbers from the 12,000-film copy `data/pglite-full`, read-only scripts in `data/plan-trust/` (git-ignored): `m1-family.ts`, `m1b-family.ts`, `m2-text.ts`, `m3-mood-rule.ts`, `m4-miyazaki.ts`, `m5-fixture.ts`; outputs `m1.out`, `m2.out`, `m3.out`.

**Golden today:** main 0.642, relevance 0.560, mood 0.433 (`npx tsx src/eval/run.ts --dir data/pglite-full --set main|relevance|mood`). **Expected after part A:** main 0.650, relevance 0.560, mood 0.433.

**T2 signal**

| Measure | Value |
|---|---|
| Catalogue / strict signal / today's kids rule (`kidsOk`) / today's `familyFilm` | 12,000 / 381 / 914 / 668 |
| Made-for candidates (family or animation bucket, or G) | 494 |
| Of those, fail: horror or war / rated above PG / tone ≥ 4 / intensity ≥ 4 | 30 / 23 / 56 / 58 |
| Strict via family / animation / G (overlapping); G only; without a family-leaning genre | 315 / 69 / 63; 43; 11 |
| Fixture catalogue (48 films) with the signal | 5: Paddington 2, My Neighbor Totoro, Kiki's Delivery Service, Coco, The Straight Story |

Per mood, empty profile, With kids (strict films with mood fit ≥ 0.5; mean mood fit today → strict): cozy 355, .946→.941; funny 213, .915→.877; feel_good 350, .893→.881; romantic 39, .891→.846; adrenaline 55, .878→.794; tense 32, .866→.733; scary 0, .738→.466; mind_bending 49, .902→.822; moving 97, .893→.779; dark_gritty 21, .876→.573; epic 249, .916→.877; calm_beautiful 98, .894→.895. Every mood still returns five picks. Today's With-kids picks with the signal: 11 of 60 (Jaws, Poltergeist, Vertigo and Badlands appear today).

Under 13 (born 2016), the 12 generic moods: with the strict rule, five picks on every mood, 0 without a family-leaning genre (P4 holds), P1 holds by construction. Today 42 of 60 picks lack the signal and 22 of 60 fail even a middle rule (kids rule + no horror or war + axes < 4: Jaws, Poltergeist, Dr. No, Badlands, The Sting). The middle rule keeps 660 films and still lets 30 of 60 picks without the signal through.

**T4 titles** (labels fixed before running: 28 film titles including short ones and three typos, 8 series, 23 non-titles; Appendix A):

| Rule | Right of 36 | Wrong title | Missed | False seed of 23 |
|---|---|---|---|---|
| Today (`similarity ≥ 0.4` on films) | 26 | 9 (every series → a film: The Wire → The Wiz, Breaking Bad → Breakin'; Amelie → Amelia; Eternal Sunshine → Sunshine) | 1 | 17 |
| Exact, then prefix (KTD7), no fuzzy seed | 33 | 0 | 3 (Arival, Casablanka, Inceptoin) | 1 (Moana → Moana, 1926: an exact homonym; the 2016 film is not in the catalogue) |
| Plus fuzzy seed at 0.45 / 0.5 / 0.55 / 0.6 | — | — | — | 13 / 9 / 5 / 3 |

Fuzzy ≥ 0.6 is used only for "Did you mean": Arival → Arrival 0.67; non-titles above 0.6: Inside Out → Inside 0.64, nothing too long → Nothing to Lose 0.60.

**T4 people:** 30,856 person-role rows, 4,474 directors. Surname rule (KTD8) on labelled surnames (Appendix A): 24 of 24 right (Kubrick, Ozu, Hitchcock, Scorsese, Spielberg, Tarkovsky, Kurosawa, Fellini, Bergman → Ingmar Bergman, Nolan, Godard, Truffaut, Wilder, Lynch, Fincher, Tarantino, Coppola → Francis Ford Coppola, Haneke, Bresson, Antonioni, Herzog, Almodovar, Villeneuve, Kieslowski); 0 of 22 false on non-names and ambiguous names (Anderson, Lee, Scott stay unresolved). A ratio of 2 instead of 3 gives one false person (Scott). Without the one-leftover-word condition, "a feel-good sports film" resolves "good" to Meagan Good. Person picks with the genre cap off: Kubrick → Dr. Strangelove, 2001: A Space Odyssey, Spartacus, Full Metal Jacket, Barry Lyndon; Wong Kar-wai → In the Mood for Love, Chungking Express, 2046, The Grandmaster, Fallen Angels; Ozu returned 3 of his 8 films with the genre cap on.

**T4 mood confidence** (42 labelled texts: 14 cinephile requests without a seed + 28 more, fixed before running; Appendix A):

| Rule | Right mood | Silent wrong mood | Dropped though acceptable | No mood, rightly |
|---|---|---|---|---|
| Today (margin ≥ 0.02) | 20 | 10 | — | — |
| Margin ≥ 0.08 only | 11 | 1 | 9 | 21 |
| KTD6 (margin ≥ 0.02 and a cue or a matching genre) | 18 | 0 | 4 (quiet slow explosive action, rainy afternoon, heartwarming story, zombies) | 20 |

Golden text moods changed by KTD6: 0 of 18. Pace bounds simulated on q25, q26, q33, r02: P@5 unchanged.

**T4 unread:** "asdfgh" (no catalogue word, lead 0.173) and "Miyazaki" (no catalogue word, lead 0.232) read as nothing. Miyazaki's films are not in the 12,000-film catalogue; the only "Miyazaki" person is Yoshiko Miyazaki. "qwerty zxcv" has a catalogue word and is read by meaning.

**T4 content readings that stay weak** (no fix in this PR): "Le Salaire de la peur" → Belle de Jour, Boudu Saved from Drowning, … (alternate titles are PR B); "noir" by meaning → Psycho, Unforgiven, The Pianist (U5 drops the tone target; the picks stay a meaning match).

---

## Planning Contract

### Key Technical Decisions

- **KTD1. Never genres: per-genre lift only.** `activeNeverGenres` (`src/engine/about.ts`) is unchanged. `neverOk` fails any film with an active never genre; the escape "unless it has a genre the request names" is removed. `Filters.namedGenres` is removed from `types.ts`, `buildFilters` and `neverSql`; `request.namedGenres` stays (it feeds `activeNeverGenres`). Per R1-R3.
- **KTD2. One family signal.** `familyFilm` in `src/engine/filters.ts` becomes the R4 rule and replaces `kidsOk` wherever the kids rule acts: `passesFilters` for `Filters.kids` (company `kids` or a viewer under 13), `statedTerms` `withKids`, the extra candidate group in `recommend`, `pick`'s mood-fit sets. `kidsOk` is deleted and its export removed from `src/engine/index.ts`. `suitabilitySql`'s kids part becomes `((f.genre_buckets && array['family','animation'] or f.min_age = 0) and not (f.genre_buckets && array['horror','war']) and (f.min_age is null or f.min_age <= 8) and m.film_id is not null and m.tone < 4 and m.intensity < 4)`. `familyLeaning` and `FAMILY_GENRES` stay for P4, the kids mood term and the ceiling fallback. (session-settled: user-directed — chosen over the middle rule "kids rule + no horror or war + axes < 4": with two signals the "Family-safe" chip and the Kids lean could disagree, and the middle rule still let 30 of 60 child picks through without the signal.) Per R4-R9.
- **KTD3. Kids weight tuning.** After U2, run `npx tsx src/eval/about.ts --dir data/pglite-full` at the current `aboutKids` 0.05. If A10-A13 pass, keep it. Otherwise try `--kids` 0.08, 0.1, 0.15, 0.2, 0.3, 0.4 (inside `TUNING.aboutKids`) and keep the smallest value that passes A10-A13 with A13 at least 0.02 above its floor. If none passes both A10 and A13, stop and report the table. Per R7.
- **KTD4. The chip decides; answers lean only where the chip leaves room.** `presetCompany` lives in `src/engine/about.ts` (pure, imported by `Tonight.tsx`). `statedPrior` lean by chip:

  | Chip in the request | Stated company lean | Kids lean | Hard filter |
  |---|---|---|---|
  | Solo | every answer's lean (today) | when Kids is an answer (today) | none |
  | As a couple | partner lean, only when Partner is an answer | none | none |
  | With kids | none | none | `familyFilm` |

  Empty answers make every lean zero, so R13 holds; the only new behaviour is the partner lean on As a couple. A Kids-only viewer who switches to Solo keeps today's Kids lean. Per R10-R13.
- **KTD5. Text reading order and the exact word list.** `parseRules` reads in this order; each reader consumes its phrase so later readers never see it: runtime, short and company (today); era; negations; pace bounds; comparatives; series words; the seed phrase (KTD7); a person (KTD8); genres; the mood rule (KTD6); the remaining words by meaning. The vector text drops person names and negation phrases (embeddings do not read "not"). Word list, case-insensitive, word-bounded:

  | Phrase | Condition | Effect | Understood |
  |---|---|---|---|
  | `slow-burn` | — | pace target 0.25 (today) + bound pace ≤ 0.5 (stored ≤ 3) | `applied: slow` |
  | `slow` (also in "slow burn") | — | pace target low (today) + bound pace ≤ 0.5 | `applied: slow` |
  | `fast-paced`, `fast paced` | — | pace target high + bound pace ≥ 0.5 (stored ≥ 3) | `applied: fast` |
  | `short` | — | up to 100 min (today) | runtime chip (today) |
  | `shorter` | no seed | up to 100 min | runtime chip |
  | `lighter` / `darker` / `faster` | no seed | tone low / tone high / pace high target, as `light` / `dark` / `fast` | Feel chip (today) |
  | `newer` | no seed | nothing | `dropped: needs_film` |
  | NEG + `depressing`, `sad`, `bleak`, `dark`, `grim`, `gloomy` | — | bound tone ≤ 0.5; the word sets no tone target and is no mood cue | `applied: not_dark` |
  | NEG + `scary`, `creepy`, `spooky`, `frightening`, `horror` | — | no `horror` film; the word sets no genre and no cue | `applied: not_scary` |
  | NEG + any other feel word (`AXIS_WORDS`) or any genre word | — | the word sets nothing | `dropped: not_supported` |
  | Two feel words that set one axis on opposite sides of 0.5 (for example `light` and `dark`) | — | the word later in the text sets nothing | `dropped: conflict`, `with` = the earlier word |
  | `series`, `tv series`, `tv show`, `tv shows`, `miniseries` | — | nothing | `dropped: series` |
  | `1920s`…`2020s`, `'20s`…`'90s`, `30s`…`90s`, `00s`, `10s`, `thirties`…`nineties` | — | years from–to of that decade (two-digit forms are 19x0s except `00s` and `10s`) | `era` |
  | `noir` | — | topic word (leaves the dark tone group) | — |
  | `sci fi` | — | `science_fiction` (regex `sci[- ]?fi`) | genre chip (today) |

  NEG is `not`, `no`, `nothing`, `without` or `never`, optionally followed by one of `a`, `an`, `too`, `very`, `overly`, `so`. Today `wordAxes` lets the first-listed rule win whatever the word order; the conflict row replaces that with text order. The bounds join `Filters.axisMin` / `axisMax` (a target outside a bound is clamped to it); `not_scary` joins a request-level `withoutGenres` set checked like a never genre but never lifted; the era joins `Filters.afterYear` and a new `beforeYear`. Per R20-R22.
- **KTD6. Mood confidence rule.** A text without a seed and without a person gets the nearest mood only when the margin to the second mood is at least `MOOD_MARGIN` (0.02) **and** either the text names a `TEXT_GENRES` genre that `MOOD_GENRES[best]` contains, or the text has a mood cue: `cozy`, `cosy`, `laugh`, `adrenaline`, `edge`, `scary`, `scare`, `think`, `cry`, `dark`, `gritty`, `epic`, `calm`, `beautiful`, `fun`, `warm`, `heartwarming`, `sweet`, `gentle`, `tense`, `suspenseful`, `exciting`, `thrilling`, `creepy`, `spooky`, `moving`, `touching`, `emotional`, `inspiring`, the phrase `feel-good` / `feel good`, or any non-negated `AXIS_WORDS` match. Otherwise no mood; the text ranks by content. Per R19.
- **KTD7. Title rule.** Only the seed phrase after `like` / `similar to` (today's `SEED_RE` and `CLAUSE_RE`) is looked up, in the search index (`src/server/search.ts`, `normalizeTitle`, a second key without a leading article). Tier 1: exact key. Tier 2: prefix at a word boundary, only for a phrase of at least two words or six characters. In a tier, films (embedded, not hidden) beat series; the most sitelinks wins. A series hit with no film hit → series answer. No hit → films at trigram similarity ≥ 0.6 for a phrase of at least five characters → "Did you mean", never a seed. Still nothing → the phrase is read as ordinary words; when it has a capitalised word in the original text and no genre, feel or rule word, Understood adds `dropped: no_title`. The LLM parser (`src/llm/parse-query.ts`) gets the same rule through its `resolveTitle` adapter (series → null). Per R15-R17.
- **KTD8. Person rule.** Full name: any 2-4-word span of the folded text (lower case, diacritics removed) equals a person's folded name → that person. Surname: only when the leftover content words (after the KTD5 readers, genre words, mood cues and filler including `films`, `movies`, `by`, `from`, `directed`) are exactly one word of three letters or more, and that word is the last name of a director with at least 3 catalogue films (else of an actor with at least 8) whose prominence (sum of sitelinks of their films in that role) is at least 3 times the next candidate's. A person who directed a catalogue film is a director; their directed films form `request.onlyIds`; otherwise their cast films. `onlyIds` is a hard filter and turns the per-genre diversity cap off. Per R14.
- **KTD9. Honest empty answers.** Series, "Did you mean" and unread text return no picks. Reason: default picks next to a notice look like an answer to the request, which is the silent guess T4 forbids. The field `understood.unclear` keeps its name; its copy now quotes the text.
- **KTD10. Five more is a client-held chain over a stateless API.** The server takes `exclude` and knows nothing else; `usePicks` keeps `{ key, pages, rejected }`, where `key` is the request (mood or text, runtime, company). Nothing about the chain is stored. Per R25-R28.
- **KTD11. `closest` is computed on the server from the match tiers** in `queryIndex`, so every client shows the same line. Per R29-R31.
- **KTD12. eval:text with frozen labels.** Label files are copied from Appendix A before any parser change; `eval/text/golden-parse.json` freezes today's parse of every golden and about/age text before U5. No label is written after seeing picks.

### High-Level Technical Design

*Directional sketches; the units hold the contract.*

Text request flow (KTD5-KTD9):

```text
text ─► rule phrases (runtime, short, company, era, negation, bounds, comparatives, series words)
     ─► seed phrase? ── exact/prefix film ──► seed ("Like Arrival (2016)")
     │                ├─ series only ────────► series notice, no picks
     │                ├─ fuzzy ≥ 0.6 ────────► "Did you mean", no picks
     │                └─ none ───────────────► words (+ dropped no_title)
     ─► person? (full name, or one leftover surname) ──► onlyIds + "Director: …"
     ─► genres ─► mood rule (margin + cue/genre) ─► leftover words by meaning ("Other words matched by meaning")
     ─► nothing read and no catalogue word ─► unclear, no picks
```

Five more chain (KTD10):

```text
page 1 ──Five more / same request──► page n (exclude = all shown + rejected)
  ▲                                   │ items < 5 ─► button hidden
  │                                   │ items = 0 ─► "No more films fit…"
  └──────── Back to the first five ◄──┘   any input change ─► new chain
```

### API and UI contract

**`POST /api/v1/recommend`** — body adds `exclude?: string[]` (QIDs `^Q\d+$`, at most 100; more → 400). `understood` adds:

| Field | Shape | When |
|---|---|---|
| `person` | `{ id, name, role: 'director' \| 'actor' }` | KTD8 |
| `seed` | adds `year` | KTD7 |
| `series` | `{ id, title }` | series answer, `items: []` |
| `didYouMean` | `{ phrase, filmId, title, year }` | fuzzy, `items: []` |
| `era` | `{ from, to }` | KTD5 |
| `applied` | `Array<'slow' \| 'fast' \| 'not_dark' \| 'not_scary'>` | KTD5 |
| `semantic` | `true` | the request ranks by leftover words |
| `dropped` | `Array<{ phrase, reason: 'needs_film' \| 'conflict' \| 'not_supported' \| 'series' \| 'no_title', with? }>` | KTD5, KTD7 |
| `unclear` | today's flag | `items: []` |

**`GET /api/v1/films/search`** → `{ films, closest }`; **`GET /api/v1/search`** → `{ query, results, closest }`.

**Copy** (all in `src/i18n/en.ts`):

| Key | Text |
|---|---|
| `understood.director(name)` / `understood.actor(name)` | `Director: ${name}` / `Actor: ${name}` |
| `understood.like(title, year)` | `Like ${title} (${year})` |
| `understood.era(from)` | `The ${from}s` |
| `understood.applied` | `slow: 'Slow pace'`, `fast: 'Fast pace'`, `not_dark: 'Not dark or depressing'`, `not_scary: 'Not scary'` |
| `understood.semantic` | `Other words matched by meaning` |
| `understood.dropped.needs_film(p)` | `“${p}” needs a film to compare with, such as “like Arrival but ${p}”` |
| `understood.dropped.conflict(p, w)` | `“${p}” conflicts with “${w}” and was left out` |
| `understood.dropped.not_supported(p)` | `“${p}” cannot be applied yet` |
| `understood.dropped.series(p)` | `Series are not recommended, so “${p}” was left out` |
| `understood.dropped.no_title(p)` | `No film called “${p}” in the catalogue` |
| `tonight.unclear(text)` | `I could not read “${text}”. Pick a mood or try a genre, a director or a film title.` |
| `tonight.unclearSearch` | `Search the catalogue` |
| `tonight.series(title)` / `tonight.seriesSearch(title)` | `“${title}” is a series. Picks cover films only.` / `Find ${title} in search` |
| `tonight.didYouMean(title, year)` | `Did you mean ${title} (${year})?` |
| `tonight.more` / `tonight.page(from, to)` | `Five more` / `Picks ${from}–${to} for this request` |
| `tonight.restart` / `tonight.noMore` | `Back to the first five` / `No more films fit this request. Change the mood, the runtime or the company.` |
| `company.preset` | `Set from your About you answers` |
| `search.closest(q)` | `No film called “${q}”. Closest titles:` |
| `filmSearch.added(title, year)` / `filmSearch.undo(title)` | `Added ${title} (${year}).` / `Undo adding ${title}` |

**Test ids:** `understood-person`, `understood-era`, `understood-applied` (one item per value, `data-value`), `understood-semantic`, `understood-dropped` (one item per phrase, `data-reason`), `series-notice`, `series-search`, `did-you-mean` (button), `unclear` (today) and `unclear-search` (link to `/search?q=<text>`), `company-preset`, `more-picks` (button "Five more"), `picks-page`, `picks-restart`, `no-more`, `search-closest`, `similar-closest`, `film-search-closest`, `film-search-added` (`role="status"`), `film-search-undo`.

### Evaluation properties

| Id | Where | Kind | Rule |
|---|---|---|---|
| A1 | eval:about | blocking (changed) | no top-5 pick has an active never genre; no named-genre escape; the explicit set gains `{"id":"thriller","kind":"explicit","text":"a thriller"}`, `{"id":"paranoia","kind":"explicit","text":"a slow-burn paranoia thriller"}`, `{"id":"crime","kind":"explicit","text":"a crime film"}`, `{"id":"adventure","kind":"explicit","text":"an adventure film"}` |
| A8 | eval:about | reported (changed) | family metric becomes the `familyFilm` share |
| A9 | eval:about | blocking (changed) | every pick of a viewer under 13 is `familyFilm` |
| A10-A13 | eval:about | blocking (re-measured) | as today, on the R4 `familyFilm` |
| A14 | eval:about | blocking (new) | with the With-kids chip, every top-5 pick of every profile (empty included), generic and explicit, is `familyFilm` |
| A15 | eval:about | blocking (new) | couple profile: chip couple top 5 = chip solo top 5 on every generic query; empty profile: same; family profile on chip kids: no pick has a `withKids` component above 0 or the kids reason line |
| A16 | eval:about | blocking (new) | page 2 (exclude page 1) shares no film with page 1 and passes A1, A5, A9 and A14 |
| P1 | eval:age | blocking (redefined) | a viewer under 13 is checked with `familyFilm`; the teen rule unchanged |
| P3, P4 | eval:age | blocking (unchanged) | — |
| X1 | eval:text | blocking | every person case resolves as labelled (24 surnames, 0 of 22 non-names, full names) |
| X2 | eval:text | blocking | titles: wrong title 0, series → film 0, false seeds ≤ 1 of 23, misses ≤ 3 of 36; "Did you mean" hits reported |
| X3 | eval:text | blocking | moods: kept wrong 0, kept right ≥ 18 of 42 |
| X4 | eval:text | blocking | every phrase case in `phrases.jsonl` parses to its expected applied, dropped, era, bounds and runtime |
| X5 | eval:text | blocking | on the 12,000-film copy, every pick of every bound phrase case satisfies its bound |
| X6 | eval:text | blocking | `asdfgh` and `Miyazaki` are unclear; no golden text and no mood-cue text is unclear |
| X7 | eval:text | blocking | every golden, about and age text parses as in `golden-parse.json`, except the axis bounds on q25, q26, q33, r02 and the about/age noir text's tone target |
| X8 | eval:text | reported | the 16 cinephile requests with their Understood chips and top 5 |

eval:text prints one gate line in the eval:age style: `text X1-X7: OK` or `text: FAIL X<n> (<reason>)`.

---

## Implementation Units

Each unit: `bash scripts/gate.sh` prints `PASS`, then one commit `fix(trust): U<n> <title>`. Evaluation commands run on `--dir data/pglite-full` (read-only). Never start a server on port 4310.

### Part A (Opus)

#### U1. Strict never genres
- **Goal:** R1-R3, KTD1.
- **Files:** `src/engine/about.ts` (`neverOk`), `src/engine/filters.ts`, `src/engine/types.ts` (drop `Filters.namedGenres`), `src/server/candidates.ts` (`neverSql`, `withoutNeverSql`), `src/eval/about.ts` (`neverMisses` without the named escape; header comment), `eval/about/queries.jsonl` (the four A1 queries), `src/engine/__tests__/about.test.ts`, `src/engine/__tests__/invariants.test.ts`, `src/server/__tests__/candidates.test.ts`.
- **Tests:** a horror-thriller for a never-thriller viewer asking "a horror film" fails `neverOk` (was kept under D2); the same film passes when the request names thriller too; a seed lifts only its own genres; SQL and memory agree on the fixture for three never sets.
- **Acceptance:** eval:about A1 OK with share 0 on all explicit queries, A2 and A3 OK; golden 0.642 / 0.560 / 0.433 unchanged.

#### U2. One strict family signal
- **Goal:** R4-R9, KTD2, KTD3, D1.
- **Files:** `src/engine/filters.ts` (`familyFilm`, delete `kidsOk`), `src/engine/index.ts`, `src/engine/recommend.ts`, `src/engine/score.ts`, `src/server/candidates.ts` (`suitabilitySql` and its comment), `src/eval/age.ts` (P1 `unsuitable`), `src/eval/about.ts` (A8, A9, A10-A13 on the signal, new A14; header), `src/eval/gate.ts` (header: blocking list), the identity tests (D1), `src/engine/__tests__/score.test.ts`, `invariants.test.ts`, `src/server/__tests__/themes.test.ts`, `api.test.ts`, `candidates.test.ts`.
- **Tests:** an R4 truth table (family PG tone 3 → true; animation PG-13 → false; G drama with axes < 4 → true; family horror → false; unrated family tone 4 → false; no mood row → false); the SQL kids rule returns the same set as `familyFilm` over `fixtureCandidates` (5 films today, listed in "Measured facts"); company kids on the fixture returns only those films, with fewer than five picks and no error; identity rows with the kids rule pass the property and every other row is byte-identical.
- **Acceptance:** eval:about A9-A14 OK (KTD3 tuning recorded in the commit message); eval:age P1, P3, P4 OK; golden main 0.650, relevance 0.560, mood 0.433; engine beats both baselines; coverage ≥ 0.9.

#### U3. Company preset and a lean that counts once
- **Goal:** R10, R12, R13, KTD4 (the UI part is U10).
- **Files:** `src/engine/about.ts` (`presetCompany`, `statedPrior`), `src/engine/score.ts` if the partner lean moves, `src/eval/about.ts` (A15), `src/engine/__tests__/about.test.ts`.
- **Tests:** the R10 table, including `['kids','partner']` → solo and `[]` → solo; the KTD4 table on the fixture; empty answers with chip couple equal chip solo.
- **Acceptance:** A15 OK; every other eval:about property OK; golden as after U2.

#### U4. eval:text harness and frozen labels
- **Goal:** KTD12, the X properties as a runner; no behaviour change.
- **Files:** `src/eval/text.ts` (new: loads labels, parses with the production deps, prints the X table and the gate line; `--freeze` writes `golden-parse.json`), `eval/text/people.jsonl`, `titles.jsonl`, `moods.jsonl`, `phrases.jsonl` (copied from Appendix A), `eval/text/golden-parse.json` (frozen now, from the unchanged parser), `package.json` (`"eval:text": "tsx src/eval/text.ts"`), `src/eval/__tests__/text.test.ts`.
- **Tests:** the label loader rejects a malformed line; the X7 comparer reports a changed field by query id.
- **Acceptance:** `npx tsx src/eval/text.ts --dir data/pglite-full` runs and prints the table; X7 OK against the freeze; the other X properties may fail until U6 (not in the gate yet).

#### U5. Text words
- **Goal:** R19-R24, KTD5, KTD6.
- **Files:** `src/server/parse-text.ts` (word readers, `noir`, `sci fi`, negations, bounds, era, comparatives, series words, the mood rule, the vector text), `src/engine/types.ts` (request `axisBounds`, `years`, `withoutGenres`; `Filters.beforeYear`), `src/engine/filters.ts` (bounds merge and clamp, years, `withoutGenres`), `src/server/candidates.ts` (SQL mirror for `beforeYear` and `withoutGenres`), `src/server/recommend-service.ts` (`Understood`: `era`, `applied`, `semantic`, `dropped`), `src/server/__tests__/parse-text.test.ts`, `src/engine/__tests__/score.test.ts`.
- **Tests:** one case per KTD5 row; "rainy Sunday, melancholic, not depressing" → `not_dark`, no tone-high target; "not violent" → dropped `not_supported`; "a light but dark comedy" → "dark" dropped `conflict` with "light"; "a 1970s thriller" → years 1970-1979; "noir" sets no tone target; "sci fi movie" → science fiction; existing parse tests that encode the old reading are changed and listed in the commit body.
- **Acceptance:** eval:text X3, X4, X5, X7 OK; golden 0.650 / 0.560 / 0.433; eval:about and eval:age OK.

#### U6. Text names and honest answers
- **Goal:** R14-R18, KTD7-KTD9.
- **Files:** `src/server/text-names.ts` (new: person maps, title tiers and fuzzy, from `SearchIndex`), `src/server/search.ts` (export what the module needs), `src/server/parse-text.ts` (`ParseDeps.names` replaces `resolveTitle`; person and title readers; `onlyIds`), `src/engine/types.ts` and `filters.ts` (`onlyIds` filter; genre cap off), `src/server/candidates.ts` (`onlyIds` in SQL), `src/engine/recommend.ts` (cap), `src/server/recommend-service.ts` (deps from `rt.searchIndex()`; `person`, `seed.year`, `series`, `didYouMean`, `dropped no_title`; `items: []` per KTD9), `src/llm/parse-query.ts` (adapter), callers of `titleResolver`: `src/eval/run.ts`, `age.ts`, `about.ts`, `gate.ts`, `tune.ts`, `scripts/recommend-cli.ts`, `src/server/runtime.ts` warm-up, and their tests (`src/eval/__tests__/about.test.ts`, `age.test.ts`, `cache.test.ts`, `src/llm/__tests__/service.test.ts`, `src/server/__tests__/candidates.test.ts`); `src/eval/gate.ts` (eval:text joins the blocking list).
- **Tests:** on the fixture: "Villeneuve" → Director: Denis Villeneuve, only Prisoners, Sicario, Arrival, Dune; "Miyazaki" (2 fixture films) → no person; "like Arrival" → seed with year 2016; "like Breaking Bad" → series, no picks; "like Arival" → did you mean Arrival, no picks; "asdfgh" → unclear, no picks; "a feel-good sports film" → no person.
- **Acceptance:** eval:text X1-X7 OK and the gate line prints; golden 0.650 / 0.560 / 0.433; eval:about and eval:age OK.

#### U7. Five more API
- **Goal:** R25, KTD10, A16.
- **Files:** `src/server/recommend-service.ts` (`exclude` in `recommendBody`; into `request.excludeIds`), `src/engine/filters.ts` (merge with the profile's exclusions), `src/eval/about.ts` (A16), `src/server/__tests__/api.test.ts`.
- **Tests:** excluded ids never return; 101 ids → 400; a malformed id → 400; page 2 on the fixture shares no film with page 1; unknown ids are ignored.
- **Acceptance:** A16 OK; golden unchanged.

#### U8. Search closest API
- **Goal:** R29, R31, KTD11.
- **Files:** `src/server/search.ts` (`closest` from tiers), `src/server/api.ts` (`handleSearch`, `handleTitleSearch`), `src/server/__tests__/search.test.ts`, `api.test.ts`.
- **Tests:** "arrival" → Arrival first, `closest: false`; "Arival" → `closest: true` with Arrival in the hits; a person-only query → `closest: false`; no hits → `closest: false`; "The God" prefix → The Godfather first.
- **Acceptance:** unit tests; gate PASS.

#### U9. Part A acceptance run
- **Goal:** one measured record of part A.
- **Steps:** run golden main, relevance and mood; eval:about; eval:age; eval:text; `npm run eval:gate` with `DATABASE_URL=pglite:data/pglite-full`. Append a section "API and engine as built (part A)" to this plan with the numbers, the final `aboutKids` value and any parse test whose expectation changed.
- **Acceptance:** golden 0.650 / 0.560 / 0.433; every blocking property OK; engine beats both baselines.

### Part B (Opus)

#### U10. Tonight: preset chip and honest Understood
- **Goal:** R11, R14-R18, R20, R23 on screen.
- **Files:** `src/components/Tonight.tsx` (chip from `GET /api/v1/profile` `about.watchWith` via `presetCompany` before the first request; a request made before the profile arrives waits for it unless the chip was touched; `company-preset` note while the chip equals a preset from a single answer), `src/components/UnderstoodChips.tsx` (person, seed year, era, applied, semantic, dropped), `src/components/PickList.tsx` (series notice with search link, did-you-mean button that replaces the phrase with the title and resubmits, unclear line with the text and a search link), `src/i18n/en.ts`, component tests next to the files.
- **Tests:** Kids-only profile → With kids checked and the note shown; switching to Solo sends `company: 'solo'` and does not call `PATCH /api/v1/profile`; each new Understood field renders its test id and text; the did-you-mean button submits "like Arrival".
- **Acceptance:** gate PASS; no new key in local storage (component test reads `localStorage.length` before and after).

#### U11. Five more on screen
- **Goal:** R26-R28 in Tonight and Similar.
- **Files:** `src/components/usePicks.ts` (chain), `src/components/PickList.tsx` (button, page label, restart, no-more), `src/components/Tonight.tsx` and `SimilarFilms.tsx` (same request again = Five more; any input change starts a new chain), `src/i18n/en.ts`, tests.
- **Tests:** Five more sends `exclude` with the five shown; "Not this" then Five more excludes the rejected film too; Undo removes it from `rejected`; fewer than five items hide the button; zero items show `no-more` and `picks-restart`; the chain stops at 100 excluded ids.
- **Acceptance:** gate PASS.

#### U12. Search honesty on screen
- **Goal:** R30, R32.
- **Files:** `src/components/SearchResults.tsx` (`search-closest`), `SimilarFilms.tsx` (`similar-closest`), `FilmSearch.tsx` (`film-search-closest`; `film-search-added` status and `film-search-undo` through a new `onUndo` prop), `AboutYou.tsx` (Undo removes the favourite from form state), `Onboarding.tsx` (Undo removes the added film from the grid; ratings already given stay), `src/i18n/en.ts`, tests.
- **Tests:** a `closest: true` response renders the line above the hits; adding Amélie shows "Added Amélie (2001)." and the Undo button; Undo removes it and the form stays open.
- **Acceptance:** gate PASS.

### OpenClaw (mechanical; everything needed is in this plan)

#### U13. Playwright specs
- **File:** `e2e/trust.spec.ts` (new). Reuse the `seed(page, about)` and `profile(page)` helpers pattern from `e2e/about-you.spec.ts` and `EMPTY_ABOUT` from `src/server/about-answers.ts`. Fixture facts: the five family films are Paddington 2, My Neighbor Totoro, Kiki's Delivery Service, Coco, The Straight Story; Denis Villeneuve directed Prisoners, Sicario, Arrival, Dune; Breaking Bad is a fixture series.
- **Tests:**
  1. On `/`, check the "With kids" radio, tap Cozy: at least one `film-card`, and every card's text contains one of the five family titles.
  2. Seed `{ ...EMPTY_ABOUT, watchWith: ['kids'] }`, open `/`: "With kids" is checked and `company-preset` is visible; check "Solo", tap Cozy: the Understood list does not contain "With kids"; reload: "With kids" is checked again; `profile(page)` still has `watchWith: ['kids']`.
  3. Type "Villeneuve" and submit: `understood-person` has text "Director: Denis Villeneuve"; every card contains Prisoners, Sicario, Arrival or Dune; the text "Only 4 films fit every limit you set." is visible.
  4. Type "like Arrival": the Understood list contains "Like Arrival (2016)".
  5. Type "like Breaking Bad": `series-notice` has "“Breaking Bad” is a series. Picks cover films only."; `series-search` links to `/search?q=Breaking%20Bad`; no `film-card`.
  6. Type "like Arival": `did-you-mean` has "Did you mean Arrival (2016)?"; click it: the Understood list contains "Like Arrival (2016)".
  7. Type "asdfgh": `unclear` has "I could not read “asdfgh”. Pick a mood or try a genre, a director or a film title."; no `film-card`.
  8. Type "a 1980s film, not scary": `understood-era` has "The 1980s"; `understood-applied` has "Not scary".
  9. Tap Cozy, note the five card titles, click `more-picks` ("Five more"): `picks-page` has "Picks 6–10 for this request" and no card title repeats one of the first five; click `picks-restart`: the first card title equals the first title noted.
  10. Open `/search?q=Arival`: `search-closest` has "No film called “Arival”. Closest titles:" and a result contains Arrival.
  11. On `/onboarding` (a fresh profile sees About you first), fill `about-film-search` with "Amélie" and click the first `about-film-add`: `film-search-added` has "Added Amélie (2001)."; click `film-search-undo`: the status is gone and the About-you form is still visible.
- **Acceptance:** the file type-checks and lints (`bash scripts/gate.sh` PASS). Do not run Playwright here; U15 runs it once.

#### U14. README and CHANGELOG
- **README.md:** under "How the algorithm works", add one short paragraph each: never genres are strict; "With kids" and the under-13 rule use one family signal (R4, 381 films in the full catalogue); typed requests read people, titles, series, eras, pace and negation words, or say what was not read; Five more. Under "Quality", add `npm run eval:text` next to eval:age and eval:about with its gate line. Under "Limitations": the strict family pool is small for dark moods; alternate titles (such as "Le Salaire de la peur") are not read yet. Images: no change in this PR (Tonight layout changes in PR C).
- **CHANGELOG.md** under `## [Unreleased]` → `### Changed` / `### Added` / `### Fixed`, one line each: strict never genres; With kids as a hard family filter and the one family signal for under-13; the About-you company presets the Watching chip; typed requests: people, titles, series, eras, pace and negation words, dropped words, unread text; Five more; search says when it shows closest titles; Added with Undo.
- **Acceptance:** gate PASS.

#### U15. One full test run
- **Command:** `DATABASE_URL=pglite:data/pglite-full PW_PORT=4317 bash scripts/gate.sh --full` once, when nothing else runs. Port 4310 is a live server; do not use it.
- **Report:** PASS, or each failed step with `grep -nE "✘|Error|expected" <log> | head -40`. Re-run each failed spec alone once and sort into pass / flake / real. Do not fix anything; real failures go back to Opus as a fix brief naming the test.

---

## Verification Contract

- Every unit: `bash scripts/gate.sh` → `PASS`.
- Part A end (U9): golden main 0.650, relevance 0.560, mood 0.433 (`npx tsx src/eval/run.ts --dir data/pglite-full --set <set>`); `npx tsx src/eval/about.ts --dir data/pglite-full` all blocking OK; `npx tsx src/eval/age.ts --dir data/pglite-full` P1, P3, P4 OK; `npx tsx src/eval/text.ts --dir data/pglite-full` prints `text X1-X7: OK`.
- Identity tests: every row without the kids rule byte-identical; snapshot files unchanged (`git diff --stat origin/main -- src/engine/__tests__/fixtures/` empty).
- U15: the full gate prints `PASS`.

## Definition of Done

- R1-R32 hold, each by a unit test, an eval property or a spec named above.
- The PR on `feat/trust-picks` is green, reviewed once by Opus with fixes applied, and not merged.
- This plan carries the "as built (part A)" numbers.

## Risks

- The strict pool (381) gives dark moods weak With-kids picks (dark_gritty fit .876 → .573, scary has no fitting film); measured and accepted by T2.
- A10 or A13 may fail on the smaller signal at every tuning value; KTD3 stops the run instead of loosening the signal.
- Baselines also read `passesFilters`; their P@5 with the hard kids filter was not measured; the engine must still beat them.
- Children's Taste grid and theme packs draw from 381 films instead of 914; a thin pack can show fewer films.
- The e2e catalogue tags moods with zero-shot vectors; if its axes differ from `fixtureCandidates`, the five family films can differ and spec 1 fails for a data reason.
- The mood cue list was built on the same 42 texts it is measured on; X3 can overfit; new texts may expose silent moods.
- Exact homonyms seed the wrong film (Moana → 1926); the seed chip shows the year so the person sees it.
- Catalogue gaps (no Ghibli films, no Spirited Away) make some requests read as nothing; data, not parser.
- A Kids-only viewer who switches to Solo keeps the Kids lean (today's behaviour, KTD4).
- A coverage drop below 0.9 after U5 or U6 cannot be fixed by labelling picks; stop and report.

## Scope Boundaries

- Not in this PR (T7): stored axes and reason words, era balance, compact cards, series in picks, a film page, import.
- No alternate-title data; no change to the teen rule, the age weights, the About-you storage or privacy.
- The Similar page keeps its own company chip with no preset.

### Deferred to Follow-Up Work

- PR B: alternate titles (fixes "Le Salaire de la peur"), stored reason words, era balance.
- PR C: compact cards and the Tonight layout; README screenshots refresh with it.

---

## Appendix A. eval:text labels (copy verbatim in U4)

**people.jsonl** — `{"text", "expect": {"name", "role"} | null}`:
- Surname → director: Kubrick → Stanley Kubrick; Ozu → Yasujirō Ozu; Hitchcock → Alfred Hitchcock; Scorsese → Martin Scorsese; Spielberg → Steven Spielberg; Tarkovsky → Andrei Tarkovsky; Kurosawa → Akira Kurosawa; Fellini → Federico Fellini; Bergman → Ingmar Bergman; Nolan → Christopher Nolan; Godard → Jean-Luc Godard; Truffaut → François Truffaut; Wilder → Billy Wilder; Lynch → David Lynch; Fincher → David Fincher; Tarantino → Quentin Tarantino; Coppola → Francis Ford Coppola; Haneke → Michael Haneke; Bresson → Robert Bresson; Antonioni → Michelangelo Antonioni; Herzog → Werner Herzog; Almodovar → Pedro Almodóvar; Villeneuve → Denis Villeneuve; Kieslowski → Krzysztof Kieślowski.
- Full name → director: "films by Andrei Tarkovsky", "Wong Kar-wai romance", "Christopher Nolan", "Stanley Kubrick".
- No person: Anderson, Lee, Scott, heist, boxing, space, zombies, dinosaurs, noir, french, paranoia, Bollywood, wave, love, christmas, vampires, sharks, robots, music, war, road, cowboys, "a feel-good sports film".

**titles.jsonl** — `{"phrase", "expect": {"film"} | {"series": true} | {"none": true}}`:
- Film: Arrival, Stalker, Casablanca, The Godfather, Heat, Alien, Her, Jaws, Vertigo, Seven Samurai, Blade Runner, The Third Man, Lost in Translation, Paddington 2, Knives Out, Pulp Fiction, In the Mood for Love, The Wages of Fear, Fargo; Godfather → The Godfather; the matrix → The Matrix; Amelie → Amélie; Mad Max Fury Road → Mad Max: Fury Road; Shawshank Redemption → The Shawshank Redemption; Eternal Sunshine → Eternal Sunshine of the Spotless Mind; Arival → Arrival; Casablanka → Casablanca; Inceptoin → Inception.
- Series: The Wire, Breaking Bad, The Sopranos, Twin Peaks, True Detective, Game of Thrones, Mad Men, Chernobyl.
- None: Toy Story, Shrek, Finding Nemo, Spirited Away, Coco, Moana, Inside Out, something funny, a comedy, a slow burn, a fever dream, Kubrick, Wes Anderson, the good old days, my dad's favourites, the 70s classics, a Sunday afternoon, nothing too long, a warm hug, rainy weather, an old western, the books, Tarantino.

**moods.jsonl** — `{"text", "ok": [mood ids]}` (empty = no mood expected):
- slow-burn 1970s paranoia thriller [tense]; Kubrick []; Iranian new wave []; French heist film []; rainy Sunday, melancholic, not depressing [calm_beautiful, moving]; sci fi movei about time travle [mind_bending]; quiet slow explosive action film under 80 min [adrenaline]; noir []; Le Salaire de la peur []; horror [scary]; films by Andrei Tarkovsky []; Wong Kar-wai romance [romantic]; Ozu []; a slow crime series like The Wire [].
- something cozy [cozy]; make me laugh [funny]; I want a good cry [moving]; scare me [scary]; edge of the seat [tense]; something to make me think [mind_bending]; a feel-good film [feel_good]; pure adrenaline [adrenaline]; dark and gritty [dark_gritty]; an epic adventure [epic]; something calm and beautiful [calm_beautiful]; a romantic evening [romantic]; something for a rainy afternoon [cozy, calm_beautiful]; a heartwarming story [feel_good, moving]; mind-bending puzzle [mind_bending]; Hitchcock []; Scorsese []; Miyazaki []; Christopher Nolan []; Spielberg []; Bergman []; asdfgh []; qwerty zxcv []; the best film ever []; Bollywood []; zombies [scary]; dinosaurs []; Japanese samurai [].

**phrases.jsonl** — `{"text", "expect": {applied?, dropped?, era?, axisBounds?, axes?, maxRuntimeMin?}}`, one per KTD5 row: "a slow-burn thriller" (slow; pace max 0.5); "something slow" (slow); "a fast-paced film" (fast; pace min 0.5); "something short" (100); "something shorter" (100); "something lighter" (no applied; tone target low); "something newer" (dropped needs_film); "rainy Sunday, melancholic, not depressing" (not_dark; tone max 0.5); "nothing too dark" (not_dark); "not scary" (not_scary); "no horror please" (not_scary); "not violent" (dropped not_supported); "not a comedy" (dropped not_supported; no genre); "a light but dark comedy" (tone target low; dropped conflict "dark" with "light"); "a crime series" (dropped series); "a 1970s thriller" (era 1970-1979); "something from the 80s" (era 1980-1989); "nineties comedy" (era 1990-1999); "a 2000s drama" (era 2000-2009).

**golden-parse.json** is not hand-written: U4 runs `npx tsx src/eval/text.ts --dir data/pglite-full --freeze` before U5 changes the parser.

---

## API and engine as built (part A)

Measured at U9 on the 12,000-film copy (`--dir data/pglite-full`). Part B builds on this section, not on the contract above where the two differ.

### Numbers

| Check | Result |
|---|---|
| Golden main | P@5 0.650, judged coverage 0.966; baselines popular 0.204, genre 0.525 |
| Golden relevance / mood | 0.560 / 0.433 |
| Moved requests | all by U2 (the kids filter), none since: q43 0.60→0.40 "an epic adventure with the kids"; q44 0.60→1.00 "something funny with the kids, under 100 minutes"; q45 0.40→0.60 "a feel-good family film"; q46 0.60→0.60 with new picks "a cozy film with the kids"; mood m05 0.60→0.60 with new picks "Feel good, with kids" |
| eval:about | `about A1-A6, A9-A16: OK; A7, A8 (report only): A7 couple ok, family ok, noir ok; A8 couple ok, family ok, friends ok` |
| eval:age | `age P1, P3 and P4: OK; P2 (report only): 2016 ok, 2011 ok, 2008 ok, 1990 ok, 1960 ok` |
| eval:text | `text X1-X7: OK` |
| eval:gate | every blocking line OK; the engine beats both baselines |
| `TUNING.aboutKids` | 0.08 |
| Unit tests | 629 → 688 |
| Identity snapshot files | unchanged |

eval:text table:

```text
X1 people     surnames 24/24, full names 4/4, no person 23/23  ok
X2 titles     right 33/36, wrong 0, series as film 0, false seeds 1/23, misses 3, did you mean 1/3  ok: false seed Moana -> Moana; missed Arival; missed Casablanka; missed Inceptoin (did you mean on no title: Inside Out -> Inside; nothing too long -> Nothing to Lose)
X3 moods      right 18/42, wrong 0, dropped though acceptable 4, rightly none 20  ok
X4 phrases    19/19  ok
X5 bounds     55/55 picks of 11 bound cases  ok
X6 unread     asdfgh unread, Miyazaki unread; golden read 18/18, mood texts read 22/22  ok
X7 frozen     35/35 unchanged  ok
```

X2 "did you mean" lists two phrases that are no title and still get a close film (Inside Out → Inside, nothing too long → Nothing to Lose); the answer is empty picks with the button, not a seed.

### `POST /api/v1/recommend`

Request body (strict: an unknown key answers 400 `invalid_request`):

| Field | Type | Notes |
|---|---|---|
| `moodId` | mood id | |
| `text` | string, 1-300 after trim | parsed on the server; what the text sets (mood, company, seed) wins over the body's field, except `maxRuntimeMin` and `k` |
| `maxRuntimeMin` | int 30-400 | the smaller of the body's and the text's |
| `company` | `solo` \| `couple` \| `kids` | optional; see "Company default rule" |
| `seed` | `{ filmId, modifiers: ('lighter'\|'darker'\|'shorter'\|'faster'\|'newer')[] ≤ 4 }` | a body seed wins over a series or "Did you mean" in the text |
| `k` | int 1-10, default 5 | |
| `exclude` | QID (`^Q\d+$`) array, at most 100 | new; see "Exclude contract" |

Response: `{ requestId, items: Pick[], understood: Understood, engineVersion, catalogVersion }`; `Pick` is `{ film: FilmView, reasons: string[], score, onList }`.

`Understood`, in full:

| Field | Shape | Set when |
|---|---|---|
| `company` | `solo` \| `couple` \| `kids` | always: the company the request names, else the preset |
| `moodId` | mood id | the body or the text gives a mood (KTD6 rule for text) |
| `maxRuntimeMin` | number | a limit is set |
| `genres` | string[] | the text names genres |
| `seed` | `{ filmId, title, year, modifiers }` | a seed the catalogue has (body or text) |
| `person` | `{ id, name, role: 'director' \| 'actor' }` | the text names a person (KTD8); every pick is theirs |
| `series` | `{ id, title }` | "like <series>" and no body seed; `items: []` |
| `didYouMean` | `{ phrase, filmId, title, year }` | a film spelled close to the seed phrase and no body seed; `items: []` |
| `axes` | `Partial<Axes>` | an axis target and no mood |
| `era` | `{ from, to }` | a decade; every pick is inside it |
| `applied` | `('slow' \| 'fast' \| 'not_dark' \| 'not_scary')[]` | the KTD5 rule words |
| `semantic` | `true` | words no rule reads rank the picks by meaning |
| `dropped` | `{ phrase, reason: 'needs_film' \| 'conflict' \| 'not_supported' \| 'series' \| 'no_title', with? }[]` | understood but set nothing; `with` only on `conflict` (the earlier word) |
| `includeDocumentaries` | `true` | as before |
| `lesserKnown` | `true` | as before |
| `unclear` | `true` | text alone (no mood, no seed) and `unreadText` is true; `items: []` |
| `suitability` | `'family'` \| `'teen'` | the viewer's age rule (under 13: the family signal) |
| `without` | `GenreTheme[]` | the never genres active for this request |
| `ceiling` | `Ceiling` | as before |

`series`, `didYouMean` and `unclear` are the only cases with `items: []` by design; a hard filter (kids, a person, an era) can also give fewer than `k` picks.

### Exclude contract

- `exclude` lists every film the client has shown in this chain of pages. The next page is the same body plus `exclude`; the server keeps no chain.
- No excluded film is picked. The ids join the profile's own exclusions (seen, hidden); filters, limits and the company are those of the first page.
- More than 100 ids or a malformed id answers 400 `invalid_request`. Unknown ids are ignored; an empty array is the same as no field.
- The request log stores the engine request, `excludeIds` included.
- A16 holds on the full catalogue: page 2 repeats 0 films of page 1 on every profile and keeps the never genres, the ceiling, the child rule and the kids filter.

### Search `closest`

- `GET /api/v1/films/search?q=` → `{ films, closest }` (up to eight films with an embedding).
- `GET /api/v1/search?q=&limit=` → `{ query, results, closest }`.
- `closest` = the hits hold a film or series hit and none of them matches `exact` or `prefix` (`onlyClosest` in `src/server/search.ts`). Person hits alone, no hits and an empty query give `false`. Order: exact, then prefix, then the rest.

### Company default rule

- `requestCompany` (`src/engine/about.ts`): the company the request names (the text's wins over the body's), else `presetCompany(about.watchWith)`: exactly `['kids']` → `kids`, exactly `['partner']` → `couple`, anything else → `solo`. A named company wins for that request only and is never stored; the log keeps only a named company.
- Leans (`statedPrior`, implicit requests only): no company named and the result is `solo` → every partner or friends answer leans, and Kids among other answers adds `aboutKids / 2`. Company `couple` (named or preset) → the partner lean only when Partner is an answer. Company `kids` → the `familyFilm` hard filter, no lean. A named `solo` → no company lean and no kids lean, so a Kids-only profile asking as Solo gets neither the kids lean nor the kids reason line.
- **Note for U10:** send `company` only when the chip differs from the preset. A body `company: 'solo'` that equals a Solo preset sets the answers aside and drops their leans.

### Engine request (internal)

- `RecommendRequest` adds `axisBounds` (text bounds, merged with the answers' bounds; a target outside a bound is clamped), `years`, `withoutGenres` (joins the never set, never lifted), `excludeIds` and `onlyIds`.
- `Filters` adds `beforeYear` and `onlyIds`, both mirrored in the SQL candidate query. `onlyIds` turns the per-genre cap off in `selectDiverse`.
- `ParseDeps` is `{ embedder, names: TextNames }`; `textNames(index)` (`src/server/text-names.ts`) holds the title tiers, the close-title rule and the person rule, cached per search index. `titleResolver` is gone; the LLM parser seeds only on a film through `names.title`.

### Texts

Part A adds no user text: the server returns codes, and `src/i18n/en.ts` is unchanged. U10-U12 map them to the keys in "API and UI contract → Copy": `person.role` → `understood.director` / `understood.actor`; `seed` → `understood.like(title, year)`; `era.from` → `understood.era`; each `applied` value → `understood.applied`; `semantic` → `understood.semantic`; each `dropped.reason` → `understood.dropped.<reason>(phrase, with)`; `series` → `tonight.series` / `tonight.seriesSearch`; `didYouMean` → `tonight.didYouMean(title, year)`; `unclear` → `tonight.unclear(text)` / `tonight.unclearSearch`; `closest` → `search.closest(q)`.

### Evaluation properties as built

- A1-A6, A9-A16 blocking; A7, A8 reported. A10 checks the Kids-only preset (family share 1.00) and that a named Solo adds no kids lean; A13 blocks on the soft lean only (parents: mood fit 0.886 with answers / 0.905 without, ratio 0.979, floor 0.9); the Kids-only filter's mood fit (0.721 / 0.847) is reported. A15: the company counts once. A16: see "Exclude contract". eval:about queries name no company.
- P1, P3, P4 blocking; P2 reported.
- X1-X7 blocking, X8 reported (the 16 cinephile requests with their reading and top 5; empty for series, "Did you mean" and unread text). `eval:text` is in `npm run eval:gate`.
- KTD3 sweep (U2, generic picks, family / parents profile; the U3 company rule then moved the Kids-only profile to the hard filter):

  | aboutKids | family share | A13 mood-fit ratio | verdict |
  |---|---|---|---|
  | 0.05 | 0.53 / 0.18 | 0.942 / 0.981 | A10 fails |
  | 0.08 | 0.73 / 0.23 | 0.909 / 0.979 | pass (kept) |
  | 0.10 | 0.80 / 0.28 | 0.902 / 0.971 | pass |
  | 0.15 | 0.92 / 0.42 | 0.879 / 0.955 | A13 fails |
  | 0.20 | 1.00 / 0.53 | 0.851 / 0.943 | A13 fails |
  | 0.30 | 1.00 / 0.77 | 0.851 / 0.911 | A13 fails |
  | 0.40 | 1.00 / 0.90 | 0.851 / 0.888 | A13 fails |

### Changed test expectations

- Identity tests: rows with the kids rule are checked by property (D1); every other row still equals the snapshot files.
- `GET /api/v1/films/search` answers the keys `films` and `closest`; a short title query answers `closest: false`.
- eval:about queries name no company; A2 keeps the watch company in its never-only comparison.
- No existing parse test expectation changed in U5 or U6.

### Deviations

1. `aboutKids` 0.08 is the smallest passing value; at U2 its A13 margin (family 0.909) was 0.009 above the floor, not the 0.02 KTD3 asks. After U3 A13 measures the parents' soft lean (0.979).
2. A named Solo drops every company lean (partner and friends too), not only the kids lean; the KTD4 row "Solo: every answer's lean" holds only when no company is named.
3. A2 keeps the watch company in its never-only comparison.
4. A10 and A13 are re-cut for the preset (see "Evaluation properties as built"); the Kids-only filter's mood fit is reported, not blocking.
5. X7 also allows the axis bound on about/paranoia (a query this plan added) and the lost mood of about/noir and age/noir ("noir" is no mood cue).
6. KTD6: a person request keeps a mood read from the words left after the name ("Wong Kar-wai romance" → romantic, as labelled). "No mood with a person" gives X3 17/42, under the floor of 18.
7. Label encoding: "not a comedy" expects `genres: []`; dropped labels compare the reason only; X8 prints the reading chips.
8. A series or "Did you mean" empties the picks only when the body has no seed.
9. Era words stay in the embedded text; only negation phrases and person names leave it.
10. Comparatives are read after the seed lookup (KTD5 lists them before): their effect depends on whether a seed was found.
11. Negations are read first, before runtime and company (KTD5 lists them after), so a negated word reaches no other reader.
12. An empty `exclude` array is ignored.
13. KTD8 surname evidence (review): the one leftover word must be written as a name. Any word counts as the whole request or after "by" / "from"; a word outside `COMMON_WORDS` (`src/server/text-names.ts`, everyday English words that are catalogue surnames) also counts with a capital or a following film noun ("kubrick films", "kurosawa's films"). So "a film about a king", "king movies" and "Black comedy" name no one, while "by king", "Lean" and "Black" alone do.
14. `understood.semantic` is left out of an answer with no picks by design (series, "Did you mean", unread text): no words were matched by meaning there. The chip list hides it on such an answer too (review).
15. KTD5 rule changed after the full run (review): NEG + a genre word now joins `withoutGenres` (romcom forms exclude romance only), is never named and shows in the Without chip, instead of `dropped: not_supported`; a negated genre that the text also names is dropped as `conflict`. `eval/text/phrases.jsonl` line 13 ("not a comedy") was re-specified from dropped to `without: comedy`, and five labels were added in a separate commit before the parser change, because the old expectation described the missing feature, not a user need.

Labels: none is plainly wrong. "Moana" (titles, expected no title) is debatable: the catalogue has the 1926 film, and it is the one allowed false seed.

---

## UI as built (part B)

U10-U12 on top of part A. No API field added; no file under `src/engine`, `src/server`, `src/eval`, `src/llm`, `src/db`, `src/data`, `eval/`, `drizzle/` or `fixtures/` changed (`git diff --stat e5ea151..HEAD -- <those folders>` is empty). Unit tests 688 → 715. The U13 specs build on this section.

### Components

| File | Change |
|---|---|
| `src/components/Tonight.tsx` | The Watching chip starts unchecked and takes the preset when `GET /api/v1/profile` answers, unless it was chosen first. A request sends `company` only when the chip differs from the preset. The text field is held here, so "Did you mean" can put the title in it. |
| `src/components/tonight-request.ts` (new) | `presetOf`, `tonightProfile` (reads the profile, keeps only the two summary counts in local storage), `companyField`, `withTitle` (replaces the phrase, case- and space-tolerant). |
| `src/components/UnderstoodChips.tsx` | One chip list with test ids: seed with year, person, era, applied words, meaning match, plus the existing suitability, without and ceiling. Dropped phrases are a list of notes under the chips. |
| `src/components/PickList.tsx` | Empty answers: series notice with a search link, "Did you mean" button, unread text with a search link, or the old empty line. Five more under a full page; a later page shows its range and "Back to the first five"; a later page with nothing shows the end note. After Five more or Back, the focus moves to the new list (or the end note) and it scrolls to the top. "Not this" rejects the film in the chain; its Undo restores it. |
| `src/components/usePicks.ts` | Holds the chain: `run` (the same request again is Five more when offered, else page 1), `more`, `restart`, `refresh(change)`, `clear`. The done view carries `request`, `page` and `more`. |
| `src/components/pick-chain.ts` (new) | `PICKS_K` (moved from `PickList.tsx`), `MAX_EXCLUDE` (equal to the API's, tested), `requestKey`, `newChain`, `excludeFor`, `withPage`, `withRejected`, `canAskMore`. |
| `src/components/SimilarFilms.tsx` | Five more and Back; the closest line above the suggestions. |
| `src/components/SearchResults.tsx`, `src/app/(pages)/search/page.tsx` | The closest line replaces the count line; the page passes `initialClosest` from `onlyClosest`. |
| `src/components/FilmSearch.tsx` | Closest line; `AddedStatus` (a persistent `role="status"` region) with Undo through the new required `onUndo` prop; Undo puts the focus back in the field. |
| `src/components/AboutYou.tsx`, `src/components/Onboarding.tsx` | `onUndo` removes the film from the form, or from the grid (its ratings stay saved). |
| `src/components/RadioGroup.tsx` | Optional `note` under the row, linked with `aria-describedby`. |
| `src/components/FreeTextInput.tsx` | Controlled: `text` and `onChange` come from the page. |
| CSS | `.dropped-list` (controls.css), `.picks-page`, `.picks-more` (cards.css), `.search-closest`, `.film-search-status` (screens.css). |

### Test ids

| Id | Element | State it marks |
|---|---|---|
| `company-preset` | text in the Watching group's note | the chip equals a preset that one single company answer set |
| `understood-person` | chip | "Director: <name>" or "Actor: <name>" |
| `understood-era` | chip | "The <decade>s" |
| `understood-applied` | chip, one per word, `data-value` = `slow` \| `fast` \| `not_dark` \| `not_scary` | "Slow pace", "Fast pace", "Not dark or depressing", "Not scary" |
| `understood-semantic` | chip | "Other words matched by meaning" |
| `understood-dropped` | note under the chips, one per phrase, `data-reason` = the drop reason | a phrase read and left out |
| `series-notice` | paragraph | "like <series>": no picks |
| `series-search` | link to `/search?q=<title>` | with `series-notice` |
| `did-you-mean` | button "Did you mean <title> (<year>)?" | a title spelled close to a film; a click puts the title in the field and asks again |
| `unclear` | paragraph with the quoted text (was on the state box) | unread text: no picks |
| `unclear-search` | link to `/search?q=<text>` | with `unclear` |
| `empty` | paragraph (was on the state box) | page 1 with no film and no notice |
| `more-picks` | button "Five more" under the cards | the page was full and the chain is under 100 ids; `aria-disabled` while the list is rebuilt |
| `picks-page` | paragraph "Picks 6–10 for this request" | page 2 and later |
| `picks-restart` | "Back to the first five": a link-style button beside `picks-page`, or a button under `no-more` | page 2 and later |
| `no-more` | paragraph | a later page with no film left |
| `search-closest` | the status line on `/search` | `closest: true` |
| `similar-closest` | note above the Similar suggestions | `closest: true` |
| `film-search-closest` | note above the film search results (About you and Taste) | `closest: true` |
| `film-search-added` | paragraph "Added <title> (<year>)." inside the `role="status"` region under the field | after Add; gone after Undo |
| `film-search-undo` | button "Undo", accessible name "Undo adding <title>" | with `film-search-added` |

Unchanged ids now built by the same chip list: `understood-suitability`, `understood-without`, `understood-ceiling`.

### Copy keys (`src/i18n/en.ts`)

`company.preset`; `understood.like(title, year)` (was `like(title)`), `understood.director`, `understood.actor`, `understood.era`, `understood.applied.*`, `understood.semantic`, `understood.dropped.*(phrase, other)`; `tonight.unclear(text)` (was a string), `tonight.unclearSearch`, `tonight.series`, `tonight.seriesSearch`, `tonight.didYouMean(title, year)`, `tonight.more`, `tonight.page(from, to)`, `tonight.restart`, `tonight.noMore`; `search.closest(q)`; `filmSearch.added(title, year)`, `filmSearch.undo(title)`. A null year drops the brackets.

### Deviations from U10-U12

1. No wait for the profile. A request before the preset arrives sends no `company`, and the server applies the same preset (Company default rule), so waiting gives nothing. The chip shows no selection until then.
2. The note also shows for a Friends-only or Alone-only profile (Solo, set by one answer).
3. Component tests: vitest runs in node with no DOM library and no dependency may be added. Behaviour is tested through the pure helpers and static renders. "Switching to Solo sends `company: 'solo'`" is `companyField`; "no PATCH" and "no new key in local storage" are `tonightProfile` with stubbed `fetch` and `localStorage` (one GET; only the summary key is added; no year or answer in it). The click flows were checked in a browser (below); the U13 specs cover them.
4. `film-search-added` carries the test id on the text; `role="status"` is on its persistent wrapper, so the first add is announced and the text matches the copy exactly.
5. Dropped phrases are notes under the chips, not chips (they are sentences).
6. Copy says "catalog", not "catalogue", as the rest of the UI does (`understood.dropped.no_title`, `tonight.unclearSearch`).
7. On `/search` the closest line replaces the count line.
8. Five more and Back keep the cards on screen while loading (the `refreshing` state), then move the focus as above. The same request again is Five more only when Five more is offered; otherwise it starts again at page 1.
9. Films rejected with "Not this" stay out after "Back to the first five".
10. A later page with fewer than five films shows no "Only N films fit" line (it would be false); the card numbers continue (06-10), and "First pick" shows on page 1 only.
11. A page refreshed late in a long chain sends at most 100 ids, the oldest dropped, so the API never answers 400.

### Visual check

Production build on port 4321, a throwaway copy of `data/pglite-full`; 24 screenshots in `data/design-shots/trust-b/` (git-ignored), 390 px and 1280 px: preset note (Kids-only), page 1 and page 2 of Cozy with kids, Understood with era, applied and dropped, a person request, series, "Did you mean" (the field reads "like Arrival" after the click), unread text, `/search?q=Arival`, the Similar picker, About you Added with Undo. No sideways scroll on any screen; every new control is at least 44 px; Undo leaves the form open with the focus in the field.
