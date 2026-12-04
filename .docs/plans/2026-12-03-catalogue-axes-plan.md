---
title: Catalogue and Axes - Plan
type: feat
date: 2026-12-03
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Catalogue and Axes - Plan

## Goal Capsule

- **Objective:** the catalogue holds the well-known animated and anime features; every film carries mood axes, moods, a "made for families" flag and an estimated minimum age from one validated tag file in the repository; the kids rules, era balance, "like X" and title lookup use them; and an evaluation written before any after-run shows no regression on labels judged blind after pooling.
- **Means:** an explicit id list of 528 animated and anime films on top of the 12,000 (KTD1-KTD3); a committed tag file, an absolute rubric and a resumable offline tagging run (KTD4-KTD7); three validation layers and one go/no-go checkpoint (KTD8); four frozen evaluation arms and one pooled blind judging (KTD9); rules for kids, era, seeds, alternate titles and equal titles (KTD10-KTD14); a fixed commit order (KTD15); a deploy-step rollout (KTD16).
- **Authority:** the decisions B1-B12 below are taken and are not revisited. The KTDs win on mechanism. Where a measurement contradicts a decision, or a decision cannot be built as written, "Readings and decided rules" states the rule the units follow; each rule is decided and its conditions sit in the units it names.
- **Execution profile:** one pull request on branch `feat/catalogue-axes`, staged commits in the order of "Commit order and arms". U1-U8 (part A) and U9-U14 (part B) are code-agent work; W, T and E units belong to the offline worker, the second tagger, the blind judge or the orchestrator, as each unit says. Each code unit ends with `bash scripts/gate.sh` printing `PASS` and one commit `feat(catalogue): U<n> <title>`. A resumed run reads `git log --oneline origin/main..` and starts at the first unit with no commit. Playwright specs are written in E4 and run once in E6. One review with fixes after E6.
- **Stop conditions:** stop and report if an identity snapshot file changes outside a switch commit (KTD15); if a switch commit changes a snapshot row that its assertion does not explain (Reading 10); if arm B frozen again after the rebase differs from `eval/arms/B.json` ("Run order"); if a tagging batch fails the checker twice; if any of the 40 named titles is missing after the add; if the judging is void twice (KTD9); if a blocking evaluation threshold still fails after the pre-registered fallbacks (KTD9); if a With-kids pick in any check has a known rating above PG.

---

## Product Contract

### Summary

Three gaps. (1) The catalogue takes only Wikidata items typed "film", so it holds 79 animated films; Toy Story, Spirited Away and Frozen are missing. (2) The mood axes are zero-shot catalogue quintiles: Match Point reads as cozy, Dog Day Afternoon as gentle, and a fresh clone cannot reproduce better tags. (3) The kids rule, the era mix and "like X" read those weak axes and a weak family signal. This PR adds the films, commits validated tags as data, and changes the rules that read them.

### Decisions (taken; not revisited here)

- B1. Animated and anime films join by an explicit id list on top of the 12,000 (no `--limit` change), through a new resumable "add these ids" path. `animation` is a format flag set from the class, not a primary genre. Homonyms, the series share and the largest franchise are measured before the sitelink floor is chosen. The 40 named titles are verified after ingest. Adult animation must not reach the kids pool: the kids rule change lands in this PR before the films roll out.
- B2. Tags are committed as a data file keyed by Wikidata id: numbers and ids only; model id, rubric hash, `known` flag and date per row. The tagger stays an optional step; zero-shot stays the fallback. The full run starts only after the rubric has anchors for all five levels and an intended-audience rubric. README: an honest provenance statement and an updated "Data and licences" table. Threshold pass rates and films per mood centroid are printed before and after.
- B3. Validation in three layers: a checker on every batch; 40 blind anchor films repeated across the run; a second independent tagger on a blind sample of 300. Thresholds as in KTD8. The known-wrong films are a smoke alarm only and stay out of the prompt. If the plot-only stratum fails alone, those films get the full plot and are re-run.
- B4. Evaluation pre-registered here, before any after-run: freeze the top 5 of all 92 queries per arm (before; plus films; plus tags; plus rules); pool every unjudged pick, hide the arm, judge with a model that did not write the tags; append labels, change no row; re-score all arms on the pooled labels; old-label numbers are report-only. Blocking thresholds as in KTD9. A paired bootstrap is reported; the gate is a regression alarm, not proof.
- B5. The two frozen snapshot files stay as the guard of the zero-shot path. Tag plumbing lands with old values and byte-identical snapshots; then the tagged fixture with new snapshot files for the tagged path (all 48 fixture ids in the tag file). A rule that changes the base ranking by design gets one commit with only the switch and its snapshot files, the changed rows listed in the message.
- B6. Kids rule: a tag admits a film; any stricter signal vetoes it. Details in KTD10. A mood that cannot fill five is never relaxed: what fits, then a labelled fill from the nearest mood inside the kids pool. README keeps "not a parental control".
- B7. Era: no hard year cap. Median year and band shares of the 12 bare moods before and after the re-tag; then, as needed: quality ranked inside an era band; an era spread in the diversity step (at most 2 of 5 per band); an About-you era answer gives at least 3 of 5.
- B8. Seed similarity after the re-tag: axis share measured between 0.35 and 0.4; audience distance; at least one shared mood among the top 3; the seed's own series limited to 1. Expected neighbours for 20 seeds are written before the change.
- B9. Alternate titles: original title (P1476) and original-language label, stored accent-stripped; exact and prefix match only, ranked below a primary-title hit, shown with the canonical title and year. If eval:text X2 moves, the column ships and the resolver waits.
- B10. One PR, staged commits, one go/no-go checkpoint at the tag validation. On NO-GO the PR ships the catalogue, alternate titles and a kids rule without tags (animation counts only with a family genre or a G or PG rating). One evaluation arm per stage; judging once on the pooled set. The data file stays out of the review diff; the validation report is reviewed.
- B11. Rollout is a deploy step: build on a copy of the data folder, back up, stop the server, swap; profiles, ratings and marks keep their ids.
- B12. Search tiebreak by popularity for equal titles (two "Frozen").

### Readings and decided rules

Each item names the measurement and the decided rule. The conditions of each rule are written into the units it touches.

1. **Studio canons are film series on Wikidata.** 124 of the 528 new films carry one of three canon "series" items: Walt Disney Animation Studios feature films (Q56070713), DreamWorks Animation feature films (Q26196748), Studio Ghibli feature films (Q104830727). With `maxPerSeries` 2, "Cozy, with kids" could show at most two Disney films; with B8's limit, "like Frozen" at most one more Disney film. Decided: these three ids are not series; the cap falls back to the franchise (Moana → its own franchise). A film with a canon id and a real series id keeps the real one (Frozen keeps the Frozen series); a test checks it. U4b is its own switch commit.
2. **X2 moves by B1 alone.** 7 of the 23 "no title" labels in `eval/text/titles.jsonl` become catalogue films after the add: Toy Story, Shrek, Finding Nemo, Spirited Away, Coco, Moana (the 2016 film outranks the 2026 and 1926 ones), Inside Out. Decided: U3a re-specifies those 7 labels in a label-only commit before the films land. The labels are written from catalogue facts (film id and year), not from resolver output. The commit message says that `eval:text` X2 is red on the old catalogue from that commit until the films land (W1), and `eval:text` is not run on the old catalogue after it. B9's rule compares X2 with and without the alternate-title resolver on the same catalogue (U13).
3. **The kids property of B4 needs ages for the With-kids picks of arm D.** The 300-film sample covers few of them. Decided: E1 writes one extra second-tagger file: the unique With-kids picks of arm D (at most 120 films) mixed with about 60 other catalogue films, with no hint of where a film comes from.
4. **"Above both baselines" needs the baselines' new picks judged.** Today 16 (popular) and 13 (genre) of their main-set top-5 picks are unjudged. Decided: the pool also takes the main-set baseline picks of every arm (KTD9, E1).
5. **The MPA check of layer 1 is circular if the tagger sees the rating** (the pilot showed it). Decided: the tagger input, the second tagger's input included, carries no MPA rating. The validation report also gives the one-sided number: how often the tag age is more than 4 years below the rating age.
6. **B6 "known age A" and the axis cut.** Decided: the known-age rule applies to viewers under 13 only (the kids rule); the teen rule (13-17) is unchanged. The horror or war veto applies at every child age ("any stricter signal vetoes"). For tagged films the trust-era axis cut (tone or intensity level 4) is dropped, because `min_age` carries it, with three conditions: a veto on intensity 5 stays for tagged films; the checker flags rows with `family` 1, `min_age` ≤ 8 and intensity ≥ 4; `catalog:report` prints the family-tagged films that the horror or war veto removes. The fallback rule keeps the axis cut. Open, not in this PR: the tag `min_age` could replace the teen proxy on unrated films.
7. **B10's fallback changes only the animation route.** Decided: the fallback rule keeps admission by a G rating alone (43 films today, City Lights among them); B6's "G alone no longer admits" applies to tagged films only.
8. **The pool query stays film-only.** Widening the class check at `src/data/wikidata/queries.ts:26` would let animated films compete for the 12,000 slots and drop up to 469 films at 16 sitelinks, against B1. Decided: the animated films come through the explicit id list with floor 20 (528 films); one shared class list feeds the list query and `classify`. README "Limitations" states both floors (16 sitelinks for films, 20 for animated films). The 119 new films with no English label are listed (`catalog:add` prints them) for a read by eye before the rollout.
9. **B12 is already the behaviour.** `byFame` in `src/server/search.ts` orders hits inside a match tier by sitelinks, and the title resolver uses it. Decided: U14 adds tests only, and prints the 8 of 37 homonym pairs where the older catalogue film stays first (Ghost in the Shell 2017 before 1995, so "like Ghost in the Shell" picks the 2017 film; Metropolis 1927 before 2001) for a read. If two or more are plainly wrong, the other film is offered as a one-tap chip; the ranking does not change.
10. **The animation flag changes four fixture films** (My Neighbor Totoro, Kiki's Delivery Service, Grave of the Fireflies, Coco have primary genre `animation`), so the zero-shot snapshot files change in the U4a switch commit, as B5 allows. Decided, with an assertion: every changed snapshot row contains one of the 4 films in its picks before or after; a changed row without one is a leak and blocks the commit.
11. **Era spread against a stated era.** Fix 2 (at most 2 of 5 per band) would break fix 3 (a stated era gives 3 of 5). Decided: the spread is off when the request names an era. For About-you era answers: when the answers name 1 or 2 bands, the spread is off; when they name 3 or 4 bands, the spread stays on among those bands.

### Decided at U4a

Measured while building U4a; each rule is written into the units it touches.

- **A. Genre recompute scope.** Measured: a recompute of every stored film on a genre tree fetched weeks after the build moves films that have nothing to do with animation, because Wikidata edits its genre tree. Decided: the `genres` step recomputes only films that carry the `animation` bucket today (also those that have it only through "live-action/animated film", whatever their primary genre) and the films of the id list. Every other film keeps the buckets of its build. The step saves the genre tree it used, with its date, in the catalogue, and reports how many genres moved since the saved tree. Limitation: the new films use the genre tree of their add; the other films keep the tree of their build.
- **B. Fixture of the animation switch.** Measured: putting the new primary genre first in a fixture film's bucket list changes its text, its vector and through the quintiles 20 snapshot rows without any of the 4 films. Decided: only the `primary_genre` field of the 4 animated fixture films changes; their buckets, text and vectors stay. The fixture rule becomes "the primary genre is the first bucket that is not a format flag, or the flag itself when no other bucket exists". A unit test shows where the switch acts: three animated films with different primary genres are not capped as one genre. The text a film is embedded from does not depend on its primary genre, so a recompute re-embeds nothing (proved on a copy).
- **C. Animation-only films.** Decided as KTD2 says: the primary genre is `animation` when no other bucket has a vote, also when the bucket comes from the class. No film has a null primary genre because of this rule.
- **D. Arm guards.** Measured: the arm file checksum read whole rows, so an added column changed it on an unchanged catalogue. Decided: the blocking guard compares the picks section of an arm file byte for byte. A second file per arm freezes the top 20 with scores of every query; the rebase guard compares it too. The catalogue checksum reads a fixed, named list of columns, so an added column leaves it unchanged.
- **E. Recorded answers in the cache.** Measured: a browser test run with recorded HTTP answers wrote them into the real answer cache, among them a genre tree of 11 genres. Decided, as its own commit in this pull request: with recorded answers on, the server caches in a separate folder; a catalogue build refuses a genre tree below a sane size and any cache entry that holds an id of the recorded test range. Builds and measurements of this plan use a clean copy of the live cache.

### Requirements

**B1 catalogue**
- R1. `catalog/animated-films.json` lists every item typed animated film (Q202866) or anime film (Q20650540) with an English Wikipedia article, a first release date in 1920-2026, a runtime of 60-300 minutes and at least 20 sitelinks (KTD1). The pool query and the 12,000 cut do not change.
- R2. `npm run catalog:add` adds the listed films to a built catalogue, resumable, and leaves every other film's facts, text, vector and tags as they were. On a fresh clone, `npm run setup` adds them in the `extra` step.
- R3. After the add, the 40 named titles (Appendix B) are in the catalogue.
- R4. `animation` is a format flag (KTD2): the class sets it; it wins the primary genre only when it is the only bucket; the genre "live-action/animated film" no longer sets it.
- R5. The admin "Add title" accepts animated and anime films.

**B2 tags**
- R6. `catalog/film-tags.jsonl` holds one row per catalogue film (12,528 rows, all 48 fixture ids), numbers and ids only (KTD4).
- R7. `npm run setup` applies the file in the `tags` step. Films without a row, and builds with `--no-tags` or without the file, keep zero-shot tags.
- R8. `src/data/axes/rubric.txt` holds Appendix A: five anchored levels per axis, the 12 moods, the intended-audience rule and the age rule; no smoke-alarm film appears in it.
- R9. `npm run catalog:report` prints the threshold pass rates, the films per mood centroid, the bare-mood eras and the kids pool per mood. This plan holds the numbers before (Measured facts) and after (T5).
- R10. README: provenance statement with the measured agreement; the "Data and licences" table lists the tag file and the id list.

**B3, B10 validation and checkpoint**
- R11. Every accepted batch passes the checker; anchors and the second tagger meet KTD8. Otherwise the NO-GO path applies (R24).

**B4 evaluation**
- R12. Arms A-D are frozen as files in `eval/arms/` before any judging; pooled labels are appended; no existing label row changes; KTD9 decides.

**B5 snapshots**
- R13. `no-about-snapshot.json` and `no-viewer-snapshot.json` change only in switch commits; the tagged path has `no-about-snapshot-tagged.json` and `no-viewer-snapshot-tagged.json`.

**B6 kids**
- R14. "With kids", age unknown, tagged film: `family` true, `min_age` ≤ 8, a plot-only row needs a second signal (a family genre bucket or a G or PG rating), no known rating above PG, no horror or war, intensity below 5 (no tone or intensity level-4 cut). Untagged film: the fallback rule (R24).
  - **Amended 2026-12-04 (kids property, first score):** the tag age cut is `min_age` ≤ **7**, not 8; it also replaces `ageMin ≤ 8` in the chip line of KTD10. The age is an estimate; its mean absolute difference against the second tagger is about one year (1.1 to 1.3), so the cut keeps a one-year margin below the property's limit. Nothing else in R14 or R15 changes: the rating cut and the second signal stay at PG, and the child rule keeps the viewer's real age.
- R15. Viewer of age A under 13: `max(min_age, rating age) ≤ A`, no horror or war, intensity below 5 for a tagged film; under 10 also `family` (with the second signal for plot-only rows); from 10 to 12 `family` is a lean. The teen rule (13-17) does not change.
- R16. A kids mood request with fewer than five fitting films shows those first, then a labelled fill from the nearest moods inside the kids pool (KTD10). The kids filter never relaxes.
- R17. README keeps "not a parental control".

**B7 era**
- R18. An About-you era answer gives at least 3 of 5 picks inside the stated eras when the well-fitting set holds them. Fix 1 and fix 2 apply only by KTD11's criteria.

**B8 seeds**
- R19. "like X" follows KTD12: share 0.35 or 0.4, audience distance, a shared mood, the seed's own series at most once; it ships only by KTD12's rule.

**B9 alternate titles**
- R20. `film.alt_keys` holds the folded original title and original-language label when they differ from the primary title.
- R21. Search and the title resolver match alternate keys exactly or by prefix only, below any primary-title hit, and show the canonical title with the year. The resolver part ships only when X2 does not get worse (KTD13).

**B10 NO-GO**
- R22. The tag file is marked `-diff linguist-generated` and is left out of the review; the validation summary `catalog/film-tags-report.txt` is reviewed.
- R23. One evaluation arm per stage; one pooled judging.
- R24. On NO-GO: the catalogue, alternate titles, the kids fill and the fallback kids rule (today's rule, with `animation` admitting only together with a family genre bucket or a G or PG rating; a G rating alone still admits) ship; no tag file, no era or seed change.

**B11 rollout**
- R25. The rollout follows "Data rollout"; profiles, ratings and marks keep their ids; the swap check passes before the swap.

**B12 equal titles**
- R26. Equal titles rank by sitelinks in search and in the resolver: Frozen (2013) before Frozen (2010); Moana (2016) before Moana (2026) and Moana (1926).

---

## Measured facts

Measured on 2026-12-03. Scripts in `data/plan-b/` (git-ignored): `m1-wikidata.ts`, `m1b-named-fix.ts`, `m1c-named-fix.ts` (Wikidata counting queries), `m2-catalog.ts` (engine and data on a copy of `data/pglite-full` at `data/plan-b/db`), `m3-animated.ts`, `m3b-homonyms.ts` (offline analysis), `m4-alt-titles.ts` (Wikidata counts of alternate titles). Outputs `m2.out`, `m3.out`, `m4.out`. Golden runs: `npx tsx src/eval/run.ts --dir data/plan-b/db --set main|relevance|mood`.

### B1: animated and anime candidates

Rule of the build: English Wikipedia article, first release 1920-2026, runtime 60-300 min (shortest stated duration). "New" means not in the 12,000.

| Measure | Floor 16 | Floor 20 |
|---|---|---|
| New films typed animated film or anime film | 689 | **528** |
| More through the 70 subclasses (mostly "animated television film") | +10 | +6 (not taken) |
| Anime films among the new | 175 | 110 |
| Title equal to a catalogue title (folded, with or without article) | 41 (6.0%) | 37 (7.0%) |
| ... the new film has more sitelinks (ranks first) | 29 | 29 |
| With a film-series id (P179 to a film series) | 304 (44.1%) | 246 (46.6%) |
| With a series or franchise (the cap key) | 390 (56.6%) | 306 (58.0%) |
| Carrying a studio-canon "series" id | 124 | 124 |
| Largest groups, canons ignored | Detective Conan 25, Pokémon 22, Doraemon 12, Naruto 11, Asterix 10, Barbie 9 | Pokémon 15, Asterix 10, Detective Conan 10, Toy Story 7, Winnie-the-Pooh 6, Ice Age 6 |
| Films in a group of 5 or more, canons ignored | 140 | 69 |
| Largest groups as stored | Disney canon 53, DreamWorks canon 39, Detective Conan 25, Ghibli canon 23, Pokémon 22 | Disney canon 53, DreamWorks canon 39, Ghibli canon 23, Pokémon 15, Asterix 10 |
| MPA rating | none 305, PG 217, G 112, PG-13 38, R 17 | none 173, PG 206, G 107, PG-13 28, R 14 |
| With a family genre bucket (stored genre map, approximate) | 304 | 262 |
| 40 named titles found (list or already in the catalogue) | 40 | **40** (39 by the list; The Iron Giant is already in) |

- **Floor chosen: 20 sitelinks, 528 films.** Both floors find all 40 named titles (the lowest is Watership Down at 24). Floor 20 cuts the franchise tail by half (films in groups of 5+: 140 → 69; Detective Conan 25 → 10; Doraemon, Naruto and Barbie leave the top six) at the cost of 161 films, mostly direct-to-video franchise entries. The catalogue becomes 12,528 films (+4.4%).
- New films by decade (floor 20): 1920s 1, 1930s 2, 1940s 6, 1950s 6, 1960s 6, 1970s 13, 1980s 28, 1990s 67, 2000s 169, 2010s 158, 2020s 78.
- 119 of the 528 have no English label; the title falls back to the label in `mul` or the article title (as `ingest` does today).
- Homonyms where the existing film stays first (floor 20): Gulliver's Travels 1939 < 2010; Ghost in the Shell 1995 < 2017; Metropolis 2001 < 1927; The Illusionist 2010 < 2006; Ballerina 2016 < 2025; The Addams Family 2019 < 1991; The Cat in the Hat 2026 < 2003; Smurfs 2025 < The Smurfs 2011. Examples where the new film goes first: The Lion King 1994 (132) over 2019 (61); Frozen 2013 (110) over 2010 (22); Beauty and the Beast 1991 over 2017; Mulan 1998 over 2020; Moana 2016 (90) over 2026 (33) and 1926 (17).
- Seed and title phrases: of 70 phrases (golden, about, age seeds and `eval/text/titles.jsonl`), the new films change exactly 7, all in `titles.jsonl` (Reading 2). No golden, about or age seed changes.
- The fixture: all 48 ids are in the catalogue after the add (Totoro, Kiki's Delivery Service, Grave of the Fireflies and Coco come in with the list). 66 catalogue films have primary genre `animation` today; 79 have the bucket.

### B2, F4: thresholds that read the axes, today (zero-shot quintiles)

| Threshold | Code | Pass today |
|---|---|---|
| Level distribution, every axis | `zero-shot.ts` quintiles | 2,400 films per level, all four axes |
| Ceiling Gentle (intensity ≤ 2) | `INTENSITY_MAX.gentle` 0.25 | 4,800 (40.0%) |
| Ceiling Some tension (intensity ≤ 4) | `INTENSITY_MAX.some_tension` 0.75 | 9,600 (80.0%) |
| Family axis cut (tone ≤ 3 and intensity ≤ 3) | `FAMILY_AXIS_BELOW` 0.75 | 5,822 (48.5%) |
| `familyFilm`, whole rule | `src/engine/filters.ts` | 381 (3.2%) |
| Teen rule, unrated films at 13 (intensity ≤ 3, no horror) | `TEEN_MAX_INTENSITY` 0.5 | 5,002 of 8,346 (59.9%) |
| Text bounds slow (pace ≤ 3) / fast (pace ≥ 3) / not_dark (tone ≤ 3) | `parse-text.ts` | 60.0% / 60.0% / 60.0% |
| Stored `family_ok` | `zero-shot.ts familyOk` | 673 (5.6%) |
| Reason line "Fits '<mood>'" (`axisMatch` ≥ 0.75) | `MOOD_MATCH_MIN` | cozy 27.9%, funny 25.6%, feel_good 37.5%, romantic 38.4%, adrenaline 25.0%, tense 42.1%, scary 21.9%, mind_bending 31.1%, moving 27.5%, dark_gritty 34.9%, epic 36.0%, calm_beautiful 31.6% |
| Films per mood centroid (stored fit ≥ 0.8; floor 20 never used) | `CENTROID_FIT` | adrenaline 1,662, calm_beautiful 1,517, cozy 1,505, dark_gritty 1,746, epic 1,294, feel_good 1,511, funny 1,630, mind_bending 1,287, moving 1,410, romantic 1,511, scary 1,315, tense 1,752 |

### B7: era of the 12 bare moods today (empty profile, solo)

- Top 5 (60 picks): median year **1986**; bands to 1969 **0.28**, 1970-89 **0.28**, 1990-2009 **0.30**, 2010 on **0.13**.
- Top 10 (120 picks): median 1991; bands 0.24, 0.24, 0.35, 0.17.
- Per mood, top 5: cozy 1960 [1960, 1961, 1938, 1940, 2005]; funny 1973 [1934, 1997, 1973, 1941, 1975]; feel_good 1999; romantic 1987; adrenaline 1987; tense 1979; scary 1986; mind_bending 2007; moving 1996; dark_gritty 1993; epic 1976; calm_beautiful 1988.
- Moods with 3+ of 5 before 1970: 1 (cozy). Moods with 3+ of 5 in one band: 3 (cozy, adrenaline, dark_gritty).

### B6: kids pool today

- `familyFilm` admits 381 films: 43 through a G rating alone, 9 through the animation bucket alone (no family bucket, not G or PG). The B10 fallback rule admits 372.
- Per mood (films with continuous fit ≥ 0.5, today's rule / fallback rule; mean fit of the With-kids top 5): cozy 355/346, .944; funny 213/210, .866; feel_good 350/347, .912; romantic 39/39, .916; adrenaline 55/55, .826; tense 32/30, .816; scary 0/0, .358; mind_bending 49/46, .794; moving 97/96, .884; dark_gritty 21/21, .508; epic 249/246, .978; calm_beautiful 98/97, .952. Every mood returns 10 With-kids picks today; scary and dark_gritty fill them with poorly fitting films.

### B4: labels and coverage today

| Set | Queries | Label rows | Engine P@5 | Coverage (top 5) | Unjudged top-5 picks: engine / popular / genre |
|---|---|---|---|---|---|
| Main | 48 | 6,423 (4,157 fit, 2,266 miss) | 0.650 | 0.966 | 8 / 16 / 13 |
| Relevance | 20 | 1,710 (fit only) | 0.560 | 0.571 | 42 / 89 / 72 |
| Mood | 24 | 2,068 (fit only) | 0.433 | 0.433 | 68 / 105 / 75 |

Baselines: main popular 0.204, genre 0.525; relevance 0.110, 0.280; mood 0.125, 0.375. The engine's main top 5 holds 238 picks (two queries return fewer than five). Arm A alone would send 118 engine picks and 29 main-set baseline picks to the judge.

### B9: alternate titles today (counting queries over the 12,000)

- 11,924 films have P1476; 10,817 have a label in their original language (P364 → P424). 3,039 films (25.3%) get at least one alternate key that differs from the primary title; 3,688 keys in total.
- 26 alternate keys equal another film's primary title (a primary hit outranks them: "police academy", "funny games", "the professional", "the jungle book"); 26 alternate keys are shared by two or more films.
- Probes: Le Salaire de la peur → The Wages of Fear; Les Quatre Cents Coups → The 400 Blows; Ladri di biciclette → Bicycle Thieves; Der Himmel über Berlin → Wings of Desire; El laberinto del fauno → Pan's Labyrinth; Cidade de Deus → City of God. La Haine and Das Boot are primary titles already. Romanised Japanese titles (Sen to Chihiro no Kamikakushi, Shichinin no samurai) are not found: those labels are in Japanese script.
- Of the 528 new films, about 41% have an alternate key.

### Tag file and run size

- Rows: 12,528 (12,000 + 528; the 48 fixture ids included). About 230 bytes per row: about 2.9 MB.
- Pilot speed: 0.886 s per film of active tagging over 200 films, 23.5% tagged from the plot only. Planned run: 330 batches of 38 films plus 2 anchors (13,188 rows), 110 sessions of 3 batches. Estimate 1.2 s per row (more fields) plus about 3 min per session: **about 10 hours** (range 8-12), in parts of at most 2 hours.

---

## Planning Contract

### Key Technical Decisions

- **KTD1. The id list.** `npm run catalog:list` (network, counting queries) writes `catalog/animated-films.json`: `{ "rule": { "classes": ["Q202866","Q20650540"], "minSitelinks": 20, "years": [1920, 2026], "runtimeMin": [60, 300], "enwiki": true }, "listedAt": "<date>", "films": [{ "id", "sitelinks", "class": "animated" | "anime" }] }`, sorted by numeric QID. Exact classes only (the 70-subclass walk adds 6 films, mostly animated television films). `WD.animatedFilm`, `WD.animeFilm` and `FILM_CLASSES = [film, animatedFilm, animeFilm]` live in `src/data/wikidata/queries.ts`; `classify` returns `film` for any of them. The pool query keeps `film` only (Reading 8). The orchestrator commits the generated list; a later regeneration is a new commit.
- **KTD2. Animation as a format flag; studio canons.** `animation` stays a genre bucket (never genres, theme packs and the fallback kids rule read it). It is set when the item's class is in `FILM_CLASSES` minus `film`, or when a P136 genre reaches the animation root through any genre other than "live-action/animated film" (Q25110269). `primaryGenreFor` votes without `animation` and returns `animation` only when no other bucket has a vote. `NOT_A_SERIES = ['Q56070713', 'Q26196748', 'Q104830727']` (studio canons) is dropped from P179 in `parseRelations` (Reading 1), before the smallest series id is taken, so a film with a canon id and a real series id keeps the real one (Frozen keeps the Frozen series). A new setup step `genres` recomputes `genre_buckets`, `primary_genre` and the canon `series_qid` from the stored `genre_qids`, the genre tree and the film's class, so no re-ingest is needed. Scope (decision A): films that carry the `animation` bucket and the films of the id list; every other film keeps its build values. The step saves the genre tree it used with its date in the `genres` step record and prints how many genres moved since the last saved tree. An animation-only film has primary `animation` (decision C).
- **KTD3. The add path.** `src/data/wikidata/extra.ts` exports `addFilms(db, ids, { pipeline })`. In chunks of 50, with the cursor `{ done }` in `setup_step` row `extra`: pool fields (`entryQuery`), `detailRows`, upsert, people and genre labels; with `pipeline: 'full'` also plot (`fetchPlots` for these titles), `buildText({ ids })`, `embedFilms` (skips unchanged texts), then zero-shot tags for these ids only (`tagCatalog({ ids })`) and, after the last chunk, a full `derive` (signals, centroids and fits move for every film, which arm B measures). A stopped run resumes at the next chunk; a chunk is written in one transaction. `npm run catalog:add` uses `full` on a built catalogue; the setup step `extra` (after `ingest`) uses `facts` and lets the later steps do the rest. Network: about 2 queries per chunk plus one Wikipedia request per new film.
- **KTD4. The tag file.** `catalog/film-tags.jsonl`, UTF-8, LF, one row per film, sorted by numeric QID:
  `{"id":"Q171048","t":1,"p":4,"i":2,"c":2,"m":[["feel_good",0.9],["funny",0.85],["cozy",0.8]],"fam":1,"age":5,"known":1,"in":"p250","model":"<model id>","rubric":"<12 hex>","date":"2026-12-06"}`
  Fields: `t p i c` axes 1-5; `m` 0-3 `[mood id, fit]` pairs, fit 0.60-1.00, best first; `fam` 0/1; `age` 0-18; `known` 0/1; `in` input code (`p250` stored text, `pfull` full plot section, `fx` fixture synopsis); `model` the tagger's model id as the run reports it; `rubric` the first 12 hex digits of the SHA-256 of `src/data/axes/rubric.txt`; `date` the tagging day. No free text. `.gitattributes` gets `catalog/film-tags.jsonl -diff linguist-generated=true`.
  **Apply:** the setup step `tags` (after `axes`, before `derive`) reads the file when it exists, validates every row (zod), and upserts `film_mood` for films in `film`: the four axes, `moods` as `[{id, fit}]`, `family`, `tag_min_age`, `known`, `method = 'tags'`, `method_version = 'tags-<rubric>'`, `family_ok = fam = 1 and age ≤ 8`; `text_hash` is kept. It prints rows applied, catalogue films without a row and rows for films not in the catalogue. **Fallback:** no file, `--no-tags`, or no row for a film → the zero-shot row stays. `tagCatalog` never overwrites `tags` rows (as it already protects the optional API tagger's rows) unless `--overwrite-tags`.
  **Fixture:** the 48 fixture ids get rows in the run like every catalogue film. `src/engine/__tests__/fixture-source.ts` adds `fixtureTaggedCandidates` from those rows (centroids and fits derived the same way); `src/db/fixture-catalog.ts` applies them after the zero-shot rows, so the e2e server runs the tagged path.
- **KTD5. Engine fields.** Migration `drizzle/0006_film_tags.sql`: `film_mood.family boolean null`, `film_mood.tag_min_age smallint null`, `film_mood.known boolean null`. `Candidate.mood` gains `family: boolean | null`, `ageMin: number | null`, `known: boolean | null` (null on zero-shot rows). "Tagged" means `family != null`. Every rule in KTD10-KTD12 has a tagged branch and an untagged branch, so a mixed catalogue (an admin-added film after this PR) stays safe.
- **KTD6. Rubric and tagger input.** Appendix A verbatim in `src/data/axes/rubric.txt`. Input per film: id, title, year, runtime, directors, genre buckets (without `other`), and `film_text.text_en` as stored (title, year, description, genres, directors, then up to 250 words of the plot, or the lead). No MPA rating (Reading 5; the same for the second tagger), no sitelinks, no stored axes. Output: one compact line per film (Appendix A "Line format"). A unit test checks that every level of every axis has at least one anchor film and that no smoke-alarm title (Appendix B) appears in the file.
- **KTD7. The tagging run.** `npm run tags:export -- --dir <catalogue B copy> --out data/plan-b/tagging` (refuses an existing folder) writes `films.jsonl` (all inputs), `anchors.json` (40 ids), `plan.json` (batch → ids) and `rubric.sha`. Order: the 48 fixture films first (batch 1 holds 38 of them, batch 2 the other 10), so the units after the checkpoint can be written while the run continues; then all other catalogue films except the anchors, shuffled with seed 42; batches of 38 films plus 2 anchors (anchors cycle in a seed-41 order with a period of 20 batches, so no anchor repeats inside 20 consecutive batches and none twice in one session), about 330 batches. Per batch: `npm run tags:next -- --session <id>` claims the lowest-numbered batch with no accepted output (`batches/<n>.tags.jsonl` missing) and no live claim. The claim is atomic (an exclusive create of `claims/<n>.json`), so two sessions running at once always get different batches; a session that already holds a live claim gets the same batch back. It prints the batch and writes a `start` line to `journal.jsonl`. A claim older than 30 minutes without an accepted output is stale: the next `tags:next` takes it over (an atomic rename, so one session wins) and the batch is redone from scratch. The worker writes `batches/<n>.out.txt`; `npm run tags:save -- <n>` parses, runs the checker, writes `<n>.tags.jsonl` on PASS and a journal line `{ batch, session, attempt, started, ended, seconds, rows, result, reasons, flags }`. A stopped run resumes with the next `tags:next`. A session takes at most 3 batches, then ends (fresh context per session, rubric read again); "Run order" says when two sessions run in parallel or a session takes 6 batches. Rejected twice → stop and report. `npm run tags:assemble` builds `catalog/film-tags.jsonl` from accepted batches (each film's first accepted tagging; an anchor's first occurrence) and refuses to write if a catalogue or fixture id is missing.
  **Checker (layer 1), pre-registered.** Rejects: R1 schema (line format; digits 1-5; known and family 0/1; age 0-18; moods from the 12 ids, fit 0.60-1.00 with two decimals, best first, no duplicates); R2 coverage (exactly the batch ids, in order); R3 drift (from batch 11 on, every axis: |batch mean - mean of all accepted non-anchor rows| ≤ 0.6; batches 1-10 are checked against the pooled mean of batches 1-10 once batch 10 passes); R4 laziness (every axis: the most common level ≤ 70% of the batch and at least 3 distinct levels); R5 rating (hidden MPA ratings: 3 or more films with `min_age` below the rating age minus 4, or a G film at 13+, or a PG film at 16+). Flags, listed and not rejected: horror bucket with intensity ≤ 2; `family` 1 with horror or war; `family` 1 with age > 10; `family` 1 with age ≤ 8 and intensity ≥ 4 (Reading 6: the axis cut is dropped for tagged films). Amended on 2026-12-03 (checker version 2, see "Amendment 2026-12-03: checker version 2"): R5 and the mood order no longer reject.
- **KTD8. Validation (B3), pre-registered.** PRNG mulberry32 with Fisher-Yates shuffles (`src/eval/prng.ts`). Seeds: 41 anchors, 42 batch order, 43 second sample, 44 controls, 45 pool order, 46 bootstrap, 47 re-judging, 48 the other films of the kids ages file.
  - **Layer 1:** every accepted batch passed the checker. The report lists flags, the smoke-alarm table (Appendix B films: stored axes and new tags side by side; read, not gated) and the share of rated films with `min_age` within 4 years of the rating age, and the one-sided share with `min_age` more than 4 years below the rating age (Reading 5).
  - **Layer 2, anchors:** 40 films drawn with seed 41 from catalogue B, 8 per sitelinks quintile, full text only, excluding rubric anchor films, smoke-alarm films and fixture films. Reference: each anchor's first accepted tagging. Over all (repeat, axis) pairs: within one level ≥ **95%**, exact ≥ **70%**.
  - **Layer 3, second tagger:** after the run, 300 films drawn with seed 43 from tagged films outside anchors, rubric anchor films and smoke-alarm films: 150 with main `known` 1 and 150 with `known` 0; inside each, decades allocated in proportion to the stratum's decade counts (largest remainder). The second tagger gets the same rubric and the same input and never sees the main tags. Per axis on the 300 pairs: quadratic-weighted kappa `κw = 1 - Σ w_ij O_ij / Σ w_ij E_ij`, `w_ij = (i - j)² / 16`, O the observed 5×5 proportions, E the product of the two marginals; within one = share with |a - b| ≤ 1; two or more = share with |a - b| ≥ 2. Blocking: tone and intensity κw ≥ **0.6**, within one ≥ **90%**, two or more ≤ **5%**; pace and complexity κw ≥ **0.5**, within one ≥ **85%**. `family`: Cohen's κ `(p_o - p_e) / (1 - p_e)` ≥ **0.8**; among sample films the second tagger ages 13 or more, the share with main `family` 1 under **1%**. Exact agreement, `min_age` mean absolute difference and mood overlap are reported, not gated.
  - **Plot-only retry:** if the full sample fails, the `known` 1 stratum passes every threshold on its own 150 and the `known` 0 stratum fails one, then every catalogue film with `known` 0 is re-exported with the full plot section (`tags:export --full-plot --only-unknown`, input code `pfull`) and re-tagged; the second tagger re-tags its 150 plot-only films with the same full input; layer 3 runs once more. One retry.
  - **GO** when layers 1-3 pass (after the one retry). Anything else is **NO-GO** (R24). The report is `catalog/film-tags-report.txt` (numbers only) and the verdict line `validation: GO` or `validation: NO-GO (<failed checks>)`.
- **KTD9. Evaluation (B4), pre-registered.** This section is fixed when the plan is committed, before U1. No number changes after an arm file exists.
  - **Arms:** A before; B plus films; C plus tags; D plus rules (KTD15 names the commit and catalogue of each). `npm run eval:arms -- --freeze <A|B|C|D> --dir <catalogue>` writes `eval/arms/<arm>.json`: `{ arm, catalogVersion, catalogChecksum, picks: { engine: { <query id>: [5 ids] }, baselines: { popular, genre }: main-set top 5, kids: { <mood id>: [10 ids] } } }` and `eval/arms/<arm>.top20.json` (the top 20 of every query and kids mood with scores, decision D) for all 92 queries (48 main, 20 relevance, 24 mood); `kids` holds the 12 bare moods with company kids and an empty profile. The files hold no commit hash and no time: a freeze on the same catalogue and the same ranking code writes the same bytes. `--guard <arm> --dir <catalogue>` freezes again and compares the picks section byte for byte (blocking) and the top-20 file; the rebase guard ("Run order") uses it. The catalogue checksum reads a fixed, named column list. The commit that adds a file records when it was frozen.
  - **Pool:** `--pool` takes every (query, film) pair in any arm's engine top 5 or main-set baseline top 5 (Reading 4) that no label file holds, adds 60 controls drawn with seed 44 from existing labels (10 main fit, 10 relevance fit, 10 mood fit, 30 main miss), shuffles with seed 45, and writes the judge files (Appendix C) plus `eval/arms/pool-key.json` (`{ k, set, query_id, film_id, control, expected? }`, committed only after E3). The arm is never in a judge file.
  - **Labels:** `--ingest <files>` appends judged non-control pairs to the set's label file in the existing five-field format with `provisional: true`; it refuses to change or duplicate a row.
  - **Scores:** `--score` re-scores every arm on the pooled labels. P@5(q) = fit labels among the top 5 / 5 (an unlabelled pick is a miss); a set's score is the mean over its queries; coverage = labelled top-5 picks / top-5 picks. Paired bootstrap: 10,000 resamples of queries with replacement (seed 46), statistic mean P@5(D) - mean P@5(A) per set, 2.5th and 97.5th percentiles reported. Old-label scores are printed as report-only.
  - **Blocking thresholds:** coverage ≥ **0.95** in every arm and set, else void. The judge agrees with the existing labels on the 60 controls at ≥ **0.8** (48 of 60), else void. Main: P@5(D) ≥ P@5(A) - **0.02**, and P@5(D) above popular(D) and genre(D). Mood: P@5(D) - P@5(A) ≥ **+0.05**, and more mood queries improved than worsened. Relevance: P@5(D) ≥ P@5(A) - **0.03**. Kids: in arm D, zero of the 120 With-kids picks (12 moods × top 10) has a known rating above PG or a second-tagger age above 9.
  - **On failure:** void → one re-judging with clarified instructions and controls reshuffled with seed 47; void again → stop and report. D fails while C passes → remove the rule switches in reverse commit order (U12, U11c, U11b), re-freeze D after each removal, judge only the new unjudged picks, re-score; ship the first passing state. U10 (kids), U11a (stated era), U13 and U14 are not removed for a score. C fails against A while B passes → the tags hurt: NO-GO path. B fails → stop and report (the add itself hurts). Kids property fails → list the films; the fix makes the rule stricter; no threshold or label changes.
- **KTD10. Kids rule (B6).** `Suitability` becomes `{ kids, childAge, teenAge }`: the chip sets `kids`; a viewer under 13 sets `childAge`; 13-17 keep `teenAge` (unchanged).
  - Second signal: a `family` genre bucket, or `min_age` 0 (G) or 8 (PG).
  - Chip, tagged film: `family` and `ageMin ≤ 8` and (`known` or second signal) and rating age ≤ 8 or unrated, and no horror or war, and intensity below 5. No tone or intensity level-4 cut for tagged films (Reading 6).
  - Child of age A (under 13 only), tagged film: `max(ageMin, rating age or 0) ≤ A` and no horror or war and intensity below 5; under 10 also `family` and (`known` or second signal); from 10 to 12 the `kidsFamily` age term reads `family` instead of the genre lean. The teen rule (13-17) is unchanged.
  - Untagged film (chip or child): the fallback rule (R24: the axis cut stays, a G rating alone admits); a child of 10-12 also admits a rated film with rating age ≤ A and no horror or war.
  - SQL mirrors in `suitabilitySql`; a test compares the SQL set with the TypeScript rule on the fixture for chip, age 7 and age 11.
  - Fill: for a mood request under the chip or a child rule, a film "fits" at continuous fit ≥ **0.5**. With fewer than five fitting films, the fitting ones come first, then the best-scored kids-pool films that fit the nearest moods in this order (target distance, ties by mood order): cozy → funny, feel_good, romantic; funny → cozy, feel_good, epic; feel_good → cozy, funny, romantic; romantic → feel_good, epic, calm_beautiful; adrenaline → tense, epic, romantic; tense → dark_gritty, scary, moving; scary → dark_gritty, tense, moving; mind_bending → tense, epic, romantic; moving → tense, romantic, scary; dark_gritty → tense, scary, moving; epic → romantic, feel_good, adrenaline; calm_beautiful → romantic, feel_good, epic. `understood.kidsFill = { fit: n, moods: [...] }`; each fill pick has the reason fact `close_mood`. Copy: `tonight.kidsFill(n)` = `Only ${n} films fit this mood with kids. Close ones follow.`; reason `Close to '${mood}'`; suitability `child: 'Child-safe'` next to `family` and `teen`. Test id `kids-fill`.
- **KTD11. Era (B7).** Bands = the About-you eras: to 1969, 1970-89, 1990-2009, 2010 on.
  - Fix 3 (U11a, always): an implicit request with stated eras keeps at least 3 of 5 picks inside them: after MMR, the lowest out-of-era picks give way to the best-scored in-era films of the well-fitting set that keep the caps, until 3 are in or none is left. New blocking property A17 in eval:about: the "2010 on" profile gets at least 3 of 5 from 2010 on in every bare mood where the well-fitting set has 3.
  - Fix 1 (U11b, only if on catalogue C the median year of the 60 bare-mood top-5 picks is before 1996): `quality_pct` becomes the percentile of `quality` inside the film's band (`derive`).
  - Fix 2 (U11c, only if after fix 1, or without it, any bare mood on catalogue C still has 3+ of 5 picks in one band): `maxPerEra` 2 in `breaksCap`. Off when the request names an era, and off when the About-you answers name 1 or 2 bands; when the answers name 3 or 4 bands, the spread stays on among those bands (Reading 11).
  - Each fix is one switch commit with both snapshot sets. `catalog:report` prints the median and band shares after each.
- **KTD12. Seed similarity (B8).** For "like X" with a tagged seed: (a) the seed's cap key admits at most 1 pick; (b) audience distance: when the seed's `family` is true, a candidate whose `max(ageMin, rating age)` exceeds the seed's by more than 4 years loses 0.1 of score; (c) shared mood: candidates whose top-3 tag moods share none with the seed's top 3 rank after those that share one; if fewer than 5 share, the rest fill by score; (d) `SEED_AXIS_SHARE` 0.35 or 0.4. Measure: hits = expected neighbours (T1) in the top 5 of "like <seed>" (empty profile, solo), summed over 20 seeds, for share 0.2 without (b)-(c) (the arm-C state), 0.35 and 0.4 with (a)-(c). Choose the share with more hits (tie → 0.35). Ship (a)-(d) only if its hits ≥ the arm-C hits; else ship (a) only and report. The commit lists the primary-genre mix of the 100 picks (the "generic light comedies" risk).
- **KTD13. Alternate titles (B9).** Migration `drizzle/0007_alt_titles.sql`: `film.alt_keys text[]`, nullable like every migration of this plan: null until the step has run for the film, empty when no alternate title differs. Setup step `alt-titles` (after `extra`): the films with null keys, chunks of 300 ids, P1476 and the label in the original language (P364 → P424), folded with `normalizeTitle`, kept when different from the primary key; resumable by chunk; `fetchTitle` does the same for one film. Search: new tiers after `prefix`: `alt-exact`, `alt-prefix`; `onlyClosest` treats them as real hits; a hit shows the canonical title and year. Resolver (`textNames().title`): exact, prefix, alt exact, alt prefix; no fuzzy match on alternate keys. Rule: on catalogue C with the U3 and U13a labels, X2 with the resolver must keep wrong 0, series → film 0, false seeds ≤ 1, misses not above X2 without the resolver, and resolve the 6 alternate-title probes; else the resolver part is reverted in the same unit and search keeps alternate matching.
- **KTD14. Equal titles (B12).** No ranking change (Reading 9). Tests: an index with Frozen 2013 (110 sitelinks) and Frozen 2010 (22): search "frozen" lists 2013 first; the resolver returns 2013; Moana 2016 before 2026 and 1926; every film hit in the search and Similar pickers shows the year.
- **KTD15. Commit order and arms.** See the table below. Zero-shot snapshot files change only in rows marked "switch". The data file is committed by the orchestrator, alone in its commit.
- **KTD16. Rollout (B11).** See "Data rollout". `scripts/swap-check.ts` opens both folders with PGlite directly (no migrations, read-only transaction) and compares the profile-side tables.

### High-Level Technical Design

*Directional; the units hold the contract.*

```text
catalog/animated-films.json ──► catalog:add (chunks, resumable) ──► facts, plot, text, embed, zero-shot (new ids) ──► derive
setup: ingest ─► extra ─► alt-titles ─► genres ─► plot ─► text ─► embed ─► axes (zero-shot) ─► tags (file) ─► derive ─► series
catalogue B copy ─► tags:export ─► 330 batches ─► worker: next → tag → save (checker) ─► assemble ─► catalog/film-tags.jsonl
                                     │ anchors (layer 2)                 ▲
                                     └─ sample 300 ─► second tagger ─────┘ layer 3 ─► GO / NO-GO
arms: A (main) ─► B (+films) ─► C (+tags) ─► D (+rules) ─► pool + 60 controls ─► blind judge ─► append labels ─► score all arms ─► gate
```

### Commit order and arms

| # | Commit | Unit | Snapshot files | Arm frozen after it |
|---|---|---|---|---|
| 1 | This plan | orchestrator | — | — |
| 2 | Evaluation harness | U1 | unchanged | **A** on a copy of `data/pglite-full` |
| 3 | Tag plumbing, old values | U2 | byte-identical | |
| 4 | eval:text labels for 7 titles (X2 red on the old catalogue until W1) | U3a | unchanged | |
| 5 | Id list, add path, classes | U3b | unchanged | |
| 5a | Arm guards (decision D) | U1 | unchanged | **A** frozen again in the new format, picks identical |
| 5b | Recorded answers kept out of the cache (decision E) | — | unchanged | |
| 6 | Switch: animation flag | U4a | zero-shot files if rows change, rows listed | |
| 7 | Switch: studio canons | U4b | zero-shot files if rows change | |
| 8 | Alternate-title column | U5 | unchanged | |
| 9 | Kids fallback rule | U6 | unchanged (kids rows by property) | |
| 10 | Rubric and tagging tools | U7 | unchanged | |
| 11 | Validation and reports | U8 | unchanged | **B** on catalogue B (W1) |
| 12 | Seed neighbours | T1, orchestrator | — | |
| 13 | **Checkpoint.** Tag file and report | T5, orchestrator | — | **C** on catalogue C |
| 14 | Tagged fixture | U9 | new tagged files | |
| 15 | Kids rule | U10 | kids rows by property | |
| 16 | Switch: stated era quota | U11a | both sets if rows change | |
| 17 | Switch: quality inside a band (if KTD11) | U11b | both sets | |
| 18 | Switch: era spread (if KTD11) | U11c | both sets | |
| 19 | Switch: seed similarity | U12 | both sets | |
| 20 | eval:text labels for 6 alternate titles | U13a | — | |
| 21 | Alternate titles in search and resolver | U13b | — | |
| 22 | Equal titles, swap check | U14 | — | **D** on catalogue D (W2) |
| 23 | Arm files, pool key, pooled labels | E3, orchestrator | — | — |
| 24 | Specs; README and CHANGELOG | E4, E5 | — | — |

NO-GO: commits 13-14 and 16-19 do not exist; commit 15 keeps only the fill; arm D is frozen on catalogue B after commit 22.

### Run order

This replaces a single linear run where the two differ.

- One pull request, as planned. The tagging run (T2) is background time: it starts as soon as U7 and the catalogue copy with the new films (W1, `data/plan-b/cat-b`) exist on the branch. Nothing is merged or rolled out for it.
- While the run goes on, the screens pull request is built in another work folder and merged; this branch is then rebased onto `main`.
- Rebase guard: `npm run eval:arms -- --guard B --dir data/plan-b/cat-b` on the rebased commit: the picks section must equal `eval/arms/B.json` byte for byte, and the top-20 file is compared too. If it differs, the screens work changed the ranking, and the comparison of arms is void until the difference is explained.
- The 48 fixture ids go into the first two tagging batches (KTD7), so the units after the checkpoint can be written while the run continues.
- The acceptance of the card genre label and of the rating packs belongs to the final test of this pull request (E6), not to the screens pull request.
- Run length: `tags:next` claims a batch atomically, so two worker sessions can run on disjoint batches. One trial of two parallel sessions decides whether that is used. If it is not possible: a session takes 6 batches only after the first 10 sessions meet the anchor thresholds (KTD8 layer 2 on their anchors) and show no shift in axis means between batch 1 and batch 3 of a session (for every axis, the mean over those sessions of the batch-3 mean minus the batch-1 mean lies within ±0.2 levels; `tags:validate --sessions` prints both). The whole catalogue is tagged; a mix of tagged and quintile axes in one ranking is not allowed.

### Data rollout (B11)

`LIVE` is the live checkout (the one serving port 4310); its data folder is `data/pglite` unless its `DATABASE_URL` says otherwise. `BUILD` is a checkout at the merged main that is not the live one. Run nothing here while an evaluation or a gate holds the same folder.

1. Preconditions: E3 prints every gate line OK; the PR is merged; `git -C "$LIVE" status --short` prints nothing.
2. Consistent copy while the server runs: Admin → Backups → "Create backup"; wait for the job to finish. Note the name `BK` (folder `$LIVE/data/pglite-backups/$BK`).
3. In `BUILD`: `cp -R "$LIVE/data/pglite-backups/$BK" data/pglite-next && cp -R "$LIVE/data/cache" data/cache`.
4. Build (network for the new films only; about 20-30 minutes): `export DATABASE_URL=pglite:data/pglite-next`, then `npm run catalog:add`, `npm run setup -- --only alt-titles`, `npm run setup -- --only genres`, `npm run setup -- --only tags`, `npm run setup -- --only derive`, `npm run catalog:report`. Expect: films 12,528; tag rows applied 12,528; the 40 named titles present; kids pool per mood as in arm D's report.
5. Stop the server on port 4310 (stop the process that runs `npm run start`); `lsof -nP -iTCP:4310 -sTCP:LISTEN` prints nothing.
6. `npm run swap:check -- --live "$LIVE/data/pglite" --next data/pglite-next` prints `SWAP OK` (profile, reaction, profile_taste, tv_series_watch, admin and override tables: equal row counts and equal latest timestamps). On a difference: `rm -rf data/pglite-next && cp -R "$LIVE/data/pglite" data/pglite-next` (the server is stopped, so the copy is consistent) and repeat step 4 (cached, a few minutes).
7. Swap: `STAMP=$(date +%Y%m%d) && mv "$LIVE/data/pglite" "$LIVE/data/pglite-before-catalogue-$STAMP" && mv data/pglite-next "$LIVE/data/pglite"`.
8. Code: `cd "$LIVE" && git fetch && git merge --ff-only origin/main && npm ci && npm run build`.
9. Start as before (`npm run start`, port 4310).
10. Read back: `curl -s 'http://localhost:4310/api/v1/films/search?q=toy%20story'` → the first film is Toy Story (1995); `curl -s -X POST http://localhost:4310/api/v1/recommend -H 'content-type: application/json' -d '{"moodId":"cozy","company":"kids"}'` → 5 items, none rated above PG; the Admin overview shows 12,528 films and the profile count of step 6.
- **Rollback:** stop the server; `mv "$LIVE/data/pglite" "$LIVE/data/pglite-failed-$STAMP" && mv "$LIVE/data/pglite-before-catalogue-$STAMP" "$LIVE/data/pglite"`; `git -C "$LIVE" checkout --detach <main before the merge>`; `npm ci && npm run build && npm run start`. Profile writes made after the swap stay in the failed folder; `swap:check` lists them.

### Decision-to-unit map

| Decision | Units |
|---|---|
| B1 | U3, U4, U6, W1 (40 named titles), rollout |
| B2 | U2, U7, T2, T5, U8 (before and after report), E5 |
| B3 | U7 (layer 1), U8 (layers 2-3), T2, T3, T4 |
| B4 | U1, W1, T5, W2 (arm freezes), E1, E2, E3 |
| B5 | U2, U9; switch commits U4, U11, U12 |
| B6 | U6 (fallback), U10, E5 |
| B7 | U8 (measure), U11 |
| B8 | T1, U12 |
| B9 | U5, U13 |
| B10 | T4 checkpoint, U7 (`.gitattributes`), commit order, NO-GO path |
| B11 | U14 (`swap:check`), rollout |
| B12 | U14 |

---

## Implementation Units

Every code unit: `bash scripts/gate.sh` prints `PASS` (on a busy machine `search.test.ts > queryIndex speed` may be the only failure; run once more), then one commit. Evaluation commands run on a copy of a catalogue folder under `data/plan-b/`, never on `data/pglite-full` itself and never on a folder a server holds. Never start a server on port 4310. No Artifact tool.

### Part A (code agent; context: this plan's Planning Contract, `data/scout.md`, the files named)

#### U1. Evaluation harness and arm A
- **Done by:** code agent.
- **Goal:** KTD9 as a runner; freeze arm A first.
- **Files:** `src/eval/arms.ts` (new: `--freeze`, `--pool`, `--ingest`, `--score`, `--kids-ages`), `src/eval/prng.ts` (new: mulberry32, shuffle), `src/eval/label-cli.ts` (reuse its pool and apply helpers), `src/eval/__tests__/arms.test.ts`, `eval/arms/A.json` (new), `package.json` (`eval:arms`).
- **Tests:** the shuffle is stable for a seed; the pool never holds a labelled pair and never names an arm; `--ingest` refuses a changed or duplicate row; P@5, coverage and the bootstrap on a hand-made two-arm example; the gate lines for pass, fail and void.
- **Acceptance:** `npx tsx src/eval/arms.ts --freeze A --dir data/plan-b/arm-a` (a fresh copy of `data/pglite-full`) writes `eval/arms/A.json`; `--score` on the old labels prints main 0.650, relevance 0.560, mood 0.433 for arm A; gate PASS.

#### U2. Tag plumbing, old values
- **Done by:** code agent.
- **Goal:** R7, KTD4, KTD5; B5 commit 1.
- **Files:** `drizzle/0006_film_tags.sql` and its meta, `src/db/schema.ts`, `src/data/axes/tagfile.ts` (new: row schema, read, apply), `src/data/setup.ts` (step `tags`, `--no-tags`), `src/data/axes/zero-shot.ts` (protect `tags` rows; `--overwrite-tags`), `src/data/axes/schema.ts` (method `tags`), `src/server/candidates.ts` (read `family`, `tag_min_age`, `known`), `src/engine/types.ts`, `src/server/admin/titles.ts` (show the method), tests in `src/data/axes/__tests__/tagfile.test.ts`.
- **Tests:** the row schema rejects a bad axis, an unknown mood, fit 0.55, age 19 and free text; apply writes only catalogue films and keeps zero-shot rows of films without a row; a zero-shot re-run keeps `tags` rows; no file → the build is unchanged.
- **Acceptance:** gate PASS; `git diff --stat origin/main -- src/engine/__tests__/fixtures/` empty; golden 0.650 / 0.560 / 0.433 on a copy of `data/pglite-full` after the migration.

#### U3. The id list, the add path and seven title labels
- **Done by:** code agent; the orchestrator commits the generated list.
- **Goal:** R1, R2, R5, KTD1, KTD3, Reading 2.
- **Commit U3a (labels only, before the films land):** `eval/text/titles.jsonl` lines for Toy Story, Shrek, Finding Nemo, Spirited Away, Coco, Moana, Inside Out change from `{"expect":{"none":true}}` to a film label written from catalogue facts, not from resolver output: the title with the film id and year of Appendix B (Moana is the 2016 film). The file then holds 16 no-title phrases and 35 film titles; the X2 bounds stay (false seeds ≤ 1, misses ≤ 3), and the hard-coded "/23" in the X2 line of `src/eval/text.ts` becomes the count of no-title rows. The commit message says that `eval:text` X2 is red on the old catalogue from this commit until the films land (W1), and that `eval:text` is not run on the old catalogue after it.
- **Commit U3b files:** `src/data/wikidata/queries.ts` (classes, `listQuery`), `src/data/wikidata/one-title.ts` (`classify`), `src/data/wikidata/extra.ts` (new), `src/data/setup.ts` (step `extra`), `src/server/admin/add-title.ts` (refusal text), `catalog/animated-films.json` (new, generated), `package.json` (`catalog:list`, `catalog:add`), `src/data/wikidata/__tests__/extra.test.ts`, `one-title.test.ts`, recorded HTTP fixtures next to the existing ones.
- **Tests:** `classify` returns `film` for Q202866 and Q20650540; `addFilms` with recorded responses writes 3 films, resumes after a stop at chunk 2 without re-writing chunk 1, and leaves another film's row byte-identical; the list builder keeps 20 sitelinks and drops a 59-minute film. `catalog:add` prints each added film with no English label (Reading 8), for the read before the rollout.
- **Acceptance:** `npm run catalog:list` writes 528 ids (or the count of the day, with the difference listed in the commit); gate PASS.

#### U4. Animation as a format flag; studio canons
- **Done by:** code agent.
- **Goal:** R4, KTD2; switch commits.
- **Commit U4a files:** `src/data/wikidata/genres.ts` (`primaryGenreFor`, the hybrid genre), `src/data/wikidata/ingest.ts` and `extra.ts` (class flag), `src/data/wikidata/recompute.ts` (new step `genres`, scope and saved genre tree of decision A), `src/data/setup.ts`, `fixtures/catalog/films.jsonl` (only the `primary_genre` field of the 4 animated fixture films, decision B), `src/db/__tests__/schema.test.ts` (the fixture rule of decision B), the two zero-shot snapshot files if rows change, tests in `src/data/wikidata/__tests__/genres.test.ts` and the engine test of decision B.
- **Commit U4a assertion (Reading 10):** every snapshot row that changes contains one of the 4 films (My Neighbor Totoro, Kiki's Delivery Service, Grave of the Fireflies, Coco) in its picks before or after; a changed row without one is a leak and blocks the commit.
- **Commit U4b (Reading 1):** `NOT_A_SERIES` in `queries.ts`, `parseRelations`, the `genres` step clears canon `series_qid` and keeps a real series id; snapshot files if rows change.
- **Tests:** a film with genres {live-action/animated, action, adventure} has no `animation` bucket and primary `action`; a film typed animated film with genres {comedy} has buckets {animation, comedy} and primary `comedy`; only {animation}, or the class alone, → primary `animation`; the step leaves a film without the `animation` bucket unchanged; three animated films with different primary genres are not capped as one genre (decision B); a canon id never becomes `series_qid`, and a film with a canon id and a real series id keeps the real one (Frozen keeps the Frozen series) (U4b).
- **Acceptance:** gate PASS; each commit message lists the snapshot rows that changed and the assertion result; on a copy of `data/pglite-full` with the clean cache, `npm run setup -- --only genres` changes the primary genre of at most the 66 films with primary `animation`, changes no film outside the scope of decision A, and the next `embed` step re-embeds zero films.

#### U5. Alternate-title column
- **Done by:** code agent.
- **Goal:** R20, KTD13 data part.
- **Files:** `drizzle/0007_alt_titles.sql`, `src/db/schema.ts`, `src/data/wikidata/queries.ts` (`altTitlesQuery`), `src/data/wikidata/alt-titles.ts` (new step), `src/data/wikidata/one-title.ts`, `src/data/setup.ts`, tests.
- **Tests:** "Le Salaire de la peur" folds to the key stored on The Wages of Fear; a key equal to the primary key is not stored; resume by chunk.
- **Acceptance:** gate PASS; search and the resolver unchanged (`git diff --stat` shows no file under `src/server/`).

#### U6. Kids fallback rule
- **Done by:** code agent.
- **Goal:** R24 (the rule for untagged films and for NO-GO).
- **Files:** `src/engine/filters.ts` (`familyFilm`: `animation` admits only with a `family` bucket or G or PG; a G rating alone still admits, Reading 7; the tone and intensity cut stays), `src/server/candidates.ts` (SQL mirror), `src/engine/__tests__/invariants.test.ts`, `score.test.ts`, `src/server/__tests__/candidates.test.ts`, header comments in `src/eval/about.ts` and `src/eval/age.ts`.
- **Tests:** an unrated animated film with no family bucket fails; animated PG passes; animated R fails; a G film with no family or animation bucket passes; the SQL set equals the TypeScript set on the fixture.
- **Acceptance:** on a copy of `data/pglite-full`: eval:about A1-A6, A9-A16 OK; eval:age P1, P3, P4 OK; golden main, relevance, mood printed in the commit (the rule removes 9 films from the kids pool, so a small change is possible; any changed query is listed).

#### U7. Rubric and tagging tools
- **Done by:** code agent.
- **Goal:** R8, KTD6, KTD7, layer 1 of KTD8.
- **Files:** `src/data/axes/rubric.txt` (Appendix A verbatim), `src/data/axes/tagfile/export.ts`, `next.ts`, `save.ts`, `check.ts`, `assemble.ts` (new), `src/eval/prng.ts` (shared with U1), `.gitattributes` (tag file line), `package.json` (`tags:export`, `tags:next`, `tags:save`, `tags:assemble`), tests in `src/data/axes/tagfile/__tests__/`.
- **Tests:** the rubric has an anchor film for every level of every axis and no smoke-alarm title; export refuses an existing folder and never prints a rating; the 48 fixture ids fill batch 1 and the start of batch 2; each checker rule R1-R5 rejects a crafted batch and passes a good one; flags appear, the `family` 1, age ≤ 8, intensity ≥ 4 flag among them; two claims at once get different batches; a stale claim is taken over and its batch redone; assemble is deterministic and refuses a missing fixture id; the compact-line parser rejects `Q1 3243 1 0 19`.
- **Acceptance:** a dry run with three synthetic batches on a 300-film copy writes the journal, resumes after a deleted output, gives two concurrent claims two different batches, and assembles; gate PASS.

#### U8. Validation and catalogue reports
- **Done by:** code agent.
- **Goal:** layers 2-3 of KTD8; R9; the seed tools for KTD12.
- **Files:** `src/data/axes/tagfile/validate.ts` (anchors, `--second-export`, agreement, the one-sided age share of Reading 5, `--sessions` for the run-length rule of "Run order", GO/NO-GO line, `catalog/film-tags-report.txt`), `src/data/catalog-report.ts` (new: every row of "B2, F4", B7 and B6 in Measured facts, plus films, tagged share, the 40 named titles, and on a tagged catalogue the family-tagged films that the horror or war veto removes, Reading 6), `src/eval/seeds.ts` (new: `--resolve` neighbours to ids, `--score` hits@5 for a share), `package.json` (`tags:validate`, `catalog:report`, `eval:seeds`), tests.
- **Tests:** κw of identical ratings is 1 and of a known 5×5 table matches a hand computation; Cohen's κ on a known 2×2 table; the second sample has 150 + 150 and the decade allocation sums to 150; the verdict is NO-GO when one threshold fails.
- **Acceptance:** `npm run catalog:report -- --dir <copy of data/pglite-full>` reproduces the Measured facts (2,400 per level, Gentle 40.0%, `familyFilm` 381, the centroid counts, median 1986, the kids pool per mood); gate PASS.

#### W1. Catalogue B, arm B and the part-A record
- **Done by:** offline worker; the orchestrator commits `eval/arms/B.json` and the plan section.
- **Steps:** follow "Part A as built" for the exact commands; every network step reads the clean cache `data/plan-b/cache-live` (decision E). `cp -R data/pglite-full data/plan-b/cat-b`; with `DATABASE_URL=pglite:data/plan-b/cat-b`: `npm run catalog:add` (its log lists the films with no English label, Reading 8), `npm run setup -- --only alt-titles`, `npm run setup -- --only genres`, `npm run setup -- --only derive`; `npm run catalog:report` (the 40 named titles present); `npx tsx src/eval/arms.ts --freeze B --dir data/plan-b/cat-b`; golden main, relevance, mood (old labels), eval:about, eval:age, eval:text. Append "Catalogue as built (part A)" to this plan: counts, the report, the eval lines, X2.
- **Acceptance:** films 12,528; 40 of 40 named titles; eval:about and eval:age OK; X2 OK on the U3a labels.

### Part A as built

Runbook for W1 and the tag run, with the commands as the code takes them. Every command runs in the repository folder, on a copy under `data/plan-b/`, one process per data folder; `data/pglite-full` is only ever copied. Every step that can reach the network reads the clean cache: `export CINEMATCH_CACHE_ROOT=data/plan-b/cache-live`. A build refuses a genre tree of fewer than 200 genres and any cache entry that holds an id of the recorded test range (decision E).

**What part A built, and where it differs from the units above**

- `genres` step (U4a, U4b): scope as decision A; it saves the genre tree with the run date in its step record and prints the genres moved since the last saved tree. It also replaces a studio-canon series on every stored film by the film's real series, or clears it (one relations query for those films). On a copy of the full data with the clean cache: 83 films in scope, 78 changed; the primary genre changed for 65 films, all from `animation` (fantasy 28, science fiction 7, comedy 7, music 7, adventure 7, mystery 3, war 2, family 2, documentary 1, none 1); 13 films changed buckets only (9 lose `animation`, which they had only through live-action/animated; 4 gain it from the class); 0 films changed outside the scope; `text` then `embed` re-embedded 0 of 12,000 films. The film with no primary genre is Arthur 3: The War of the Two Worlds: its only genre is live-action/animated and it is not typed an animated film, so it has no bucket (362 films had none before). 5 stored films had a canon series; all 5 are cleared and none has a real film series. Frozen (2013) carries only the Disney canon among film-series values, so the canon test uses Lady and the Tramp (the canon and its own series).
- Genre-tree drift, re-counted on clean trees: the old rule on the tree of the clean cache (438 genres) gives the stored values of all 12,000 films (0 differ); on a tree fetched on 2026-12-03 (441 genres, 5 genres moved) 25 primary genres and 25 more bucket lists would differ. Those films are outside the step's scope.
- New films (decision C): of the 528 new films, 13 have `animation` as their only bucket and get it as the primary genre.
- `alt-titles` (U5): nullable column (KTD13 above). The admin add of one title stores the same keys.
- Kids fallback (U6): `familyFilm` admits 372 films on the full data (9 fewer); against arm A only the With-kids picks of mind_bending change.
- Tag run tools (U7): `tags:export` also writes `check-facts.json` (hidden rating ages and genre buckets for the checker; the worker never reads it), takes `--model <tagger model id>` (written into every row), and refuses an anchor count that the run's batches cannot hold (2 anchors per batch; 40 anchors need 20 batches). `--batch-size` and `--anchors` exist for dry runs only. `tags:next` needs `--session <id>` (C.1 above), prints `WAIT` when every open batch is claimed and `SESSION FULL` after `--max` batches (default 3). The plot-only retry export of KTD8 (`--full-plot --only-unknown`) is not built; the retry needs it only after a NO-GO of that kind.
- Validation (U8): `tags:validate -- --dir <catalogue> [--second <folder>] [--report <file>]`, `--second-export <folder>`, `--sessions`. `eval:seeds -- --input` writes the judge's seed file; `--score` measures the share the code has (0.2 until U12 adds the others).

**W1: catalogue B and arm B**

```text
export CINEMATCH_CACHE_ROOT=data/plan-b/cache-live
rm -rf data/plan-b/cat-b && cp -R data/pglite-full data/plan-b/cat-b
export DATABASE_URL=pglite:data/plan-b/cat-b
npm run catalog:add                      # 528 films; prints each film with no English label (about 119)
npm run setup -- --only alt-titles       # about 42 requests, all films
npm run setup -- --only genres           # scope: animation bucket and the 532 listed films; canon series
npm run setup -- --only derive
npm run catalog:report -- --dir data/plan-b/cat-b       # films 12,528; named titles 40 of 40
npm run eval:arms -- --freeze B --dir data/plan-b/cat-b # eval/arms/B.json and B.top20.json
for s in main relevance mood; do npx tsx src/eval/run.ts --dir data/plan-b/cat-b --set $s; done
npm run eval:about -- --dir data/plan-b/cat-b
npm run eval:age -- --dir data/plan-b/cat-b
npm run eval:text -- --dir data/plan-b/cat-b            # X2 green on the U3a labels
```

A stopped `catalog:add` resumes at its next chunk when run again. The genres step prints `genre tree saved` on its first run; a later run prints the genres moved since. The rebase guard is `npm run eval:arms -- --guard B --dir data/plan-b/cat-b` (exit 1 when the picks or the top 20 differ).

**The tag run (T1-T5)**

```text
npm run tags:export -- --dir data/plan-b/cat-b --out data/plan-b/tagging --model <tagger model id>
# one worker session, message file C.1 with a new session id each time (s001, s002, ...):
npm run --silent tags:next -- --session s001     # BATCH N and 40 JSON lines | DONE | WAIT | SESSION FULL
#   the worker writes data/plan-b/tagging/batches/N.out.txt
npm run --silent tags:save -- N                  # PASS batch N | REJECT batch N + format reasons | REJECT statistics (exit 1 on a reject)
npm run --silent tags:save -- --recheck          # the current checker over every accepted batch; a recheck line each
npm run --silent tags:reopen -- N [N ...] --reason <text>   # hand batches out again; old files to discarded/
npm run tags:validate -- --sessions              # the run-length rule after the first 10 sessions
npm run tags:validate -- --second-export data/plan-b/second    # T3 input: part-1..3.txt, sample.json
npm run tags:validate -- --dir data/plan-b/cat-b --second data/plan-b/second --report catalog/film-tags-report.txt
npm run tags:assemble                            # catalog/film-tags.jsonl; refuses while a film has no row
npm run eval:seeds -- --input --dir data/plan-b/cat-b           # data/plan-b/seeds/input.txt for T1
npm run eval:seeds -- --resolve --dir data/plan-b/cat-b         # eval/seeds/neighbours.jsonl
```

Resume: a stopped session leaves its claim; the next `tags:next` of the same session gets the batch back, and after 30 minutes any session takes it over and redoes it. A lost accepted output is handed out again. Batches 1-10 get their drift check together once all ten are in; a batch that drifts is reopened and listed in the journal. Run folder: `films.jsonl`, `plan.json`, `anchors.json`, `rubric.sha`, `check-facts.json`, `claims/`, `batches/<n>.out.txt` and `<n>.tags.jsonl`, `journal.jsonl`, `pooled-check.json`, `discarded/`.

### Amendment 2026-12-03: checker version 2

**Found.** After 40 batches of the tag run, the journal showed that a rejection which named a hidden rating ("rated PG and tagged age 16") made the session lower the age on its retry, toward the rating. Seven batches had such a rejection: in five the accepted retry lowered the age by 2 or 3 years toward the rating, in one the retry lowered it from 18 to 16 and was rejected again, and one had no retry before the pause. Old G and PG ratings are permissive for many films, so a tagger that is stricter than the rating is the safe direction. A checker must not steer the safety field; it must not steer any tag's content.

**What changed (checker version 2, from this date):**

- The checker rejects only on structure (R1 schema, R2 coverage; their messages name the line and the format, as before) and on rating-free batch statistics (R3 drift, R4 laziness).
- R5 rejects nothing. A G film at 13+, a PG film at 16+ and three or more films more than 4 years below their rating age are flags in the journal. The comparison of tagged ages with ratings is a report only (layer 1, and the only estimate of the age error on unrated films).
- `tags:save` prints `PASS batch N`; on a structure reject `REJECT batch N` and the format reasons (the session tags the batch again once); on a statistics reject only the line `REJECT statistics`. A batch rejected on statistics is released (journal event `release`, its output moved to `discarded/`) and goes to another session: `tags:next` never hands a session a batch it started before. Flags and the detail of a statistics reject stay in the journal.
- Moods written out of fit order are put best first (by fit, ties in the order of the mood list) and flagged; an unknown mood, a fit out of range or more than three moods still reject. Ten of the first 40 batches had been rejected and wholly tagged again for the mood order alone; it was the only R1 reason in the run.
- Every journal line carries the checker version (`checker`: 1 on the lines written before this change, 2 after); `tags:validate` counts lines and accepted batches per version.
- New commands: `tags:reopen` (output, rows and claim of a batch move to `discarded/`, journal event `reopen` with the reason) and `tags:save -- --recheck`.

**Batches reopened (28), the run paused while it was done:**

- 14 batches of the seven sessions that had seen a rating rejection: every batch such a session saved after it, the retried batch included, and the two batches such sessions still held (16, 19, 20, 22, 27, 29, 31, 32, 34, 35, 36, 38, 43, 44).
- 14 accepted batches whose session had seen a rejection of another kind (in this run always the mood order) before the save, because their output was not a first blind pass (2, 4, 6, 8, 10, 12, 13, 14, 15, 17, 18, 28, 33, 40).
- 28 outputs discarded and kept under `discarded/` (with 26 accepted row files and 2 claims). Accepted batches went from 41 to 15 of 329. The 15 that stay were saved by sessions that had seen no rejection; all 15 pass the version-2 checker (`--recheck`) with the same flags.
- Anchor references are the first accepted occurrence by batch number, computed when a report runs. With the reopened batches out, 28 anchor references moved: 12 to a later accepted batch, 16 have none until a batch that holds them is accepted again.
- No threshold of validation layers 2 and 3 moved; the rubric and its hash are unchanged (its age rule already says "an estimate, not a rating").

### Plot-only retry as built (2026-12-03)

T4 on the first run: `validation: NO-GO (layer 3 i two or more)` (intensity two or more 6.3%, threshold 5%) and `layer 3 strata: known 1 passes, known 0 fails; plot-only retry applies`. The first report is kept at `data/plan-b/film-tags-report-run1.txt`. This section is the KTD8 retry as the code takes it; "Retry rules fixed before any retry tagging" below states its rules. Both were committed before any retry tagging. No threshold, checker rule or rubric line changed; the checker stays version 2. A first build of the retry (batches sized by words, a 1,200-word plot cap, only the films whose input changed) was replaced before any tagging used it.

**Folders.** The first run stays as it is: `data/plan-b/tagging` and `data/plan-b/second`. The retry run is `data/plan-b/tagging-retry`; the second tagger's retry files are `data/plan-b/second-retry`.

**Export** (`tags:export --full-plot --only-unknown`, on `data/plan-b/cat-b`):

- Films: every film whose first accepted row in the first run has `known` 0: 4,089 films, all of them catalogue films (the 4,268 accepted rows with `known` 0 include anchor repeats). Every one is tagged again.
- Input: the first run's fields, and the text built by the same function as the stored text, with the whole plot section of the English article (plot cache under `CINEMATCH_CACHE_ROOT=data/plan-b/cache-live`) in place of its first 250 words. No word cap. Input code `pfull`: 3,126 films.
- Same input as the first run: 963 films, 116 without a plot section and 847 with a plot of 250 words or fewer (whole in the stored text already). Their retry input is their first-run input byte for byte, input code `p250` included: the stored text is what they see. They are tagged again like every other retry film.
- Batches: as in the first run, 38 films and 2 anchors, shuffled inside the batch; the films shuffled with seed 42 (the batch-order seed of KTD8), recorded in `plan.json` as `retry: { of, seed }`. 107 batches; the last holds 21 films. Batch input (title, directors, genres and text of its 40 films): median 19,553 words, largest 23,418.
- Anchors: the retry draws its own 40 with seed 41, 8 per sitelinks quintile of the retry films, never a fixture, rubric-anchor, smoke-alarm or second-sample film; 2 per batch in the same cycle (period 20 batches). Layer 2 of the retry is a report line; the binding layer 2 stays the first run's anchors.
- Fetch: the Wikipedia client and its plot cache, serial, a 250 ms pause after a request that misses the cache, a progress line every 200 films; a stopped export resumes from the cache. The real export made 0 requests (4,089 cached). The tagger input has no rating; `check-facts.json` holds the checker's ratings and genres for the retry films. The tagger model id and the rubric hash (`8e66758d3aaf`) are the first run's; the export refuses an existing folder and a rubric that changed since the first run.

**Second tagger.** All 150 plot-only films of the first run's sample, in sample order, with exactly the input the retry run gives them, in the first run's part format, 50 to a part: `part-1.txt` (23,868 words with the rubric), `part-2.txt` (25,816) and `part-3.txt` (27,509); the output is `part-1.out.txt` to `part-3.out.txt` in the same line format. 31 of the 150 have the same input as in the first run. `tags:validate --check-inputs` compares, per film, the SHA-256 of the retry run's input (written as the second tagger's block) with that of the block in the part files and exits 1 on a difference: `retry inputs: 150 of 150 identical OK` on the real export.

**Validation.** `tags:validate --retry` needs `--second` and `--second-retry`. It refuses to score while a retry batch has no accepted output, or while a second-tagger retry line is missing or out of place (all 150, in sample order). The report then starts with `retry freeze:` lines: the SHA-256 of the retry rows (each retry film's first accepted retry row, one JSON line each in numeric id order) and of each `part-N.out.txt`. For every retry film the retry row replaces the first-run row, and for every plot-only sample film the second tagger's retry line replaces its first-run line. A film's stratum stays its first-run `known`. The threshold constants and the scoring code are the same; with the retry the two-or-more lines also print the count (for example `6.3% (19 of 300)`). Layer 1 checks the retry folder by the same rule and adds `layer 1 retry statistics rejects` (R3 and R4 rejects of the retry run; a pooled-drift reopen counts as R3). The first run's layer 3 is listed with the prefix `first run`, for the record; the verdict comes from the merged rows. `layer 3 sensitivity (report only, ...)` gives layer 3 with the 31 same-input sample films on their first-run rows and second-tagger lines. A failing merged layer 3 prints `plot-only retry already used (one retry)`, never "applies". `tags:assemble --retry` writes the retry row for every retry film and refuses while a retry film has no accepted retry row.

**Statistics rejects at export (a simulation, not a check).** Scored with the first-run tags of the same films in batch order, checker version 2 would reject 2 of the 107 retry batches on R4 (pace in batch 76 and complexity in batch 83, one level for 30 of 40 films) and none on R3, the pooled check of batches 1-10 included.

```text
export CINEMATCH_CACHE_ROOT=data/plan-b/cache-live
npm run --silent tags:export -- --full-plot --only-unknown --dir data/plan-b/cat-b --second data/plan-b/second
#   defaults: --run data/plan-b/tagging, --out data/plan-b/tagging-retry, --model the first run's model
npm run --silent tags:validate -- --retry data/plan-b/tagging-retry --second data/plan-b/second --second-export data/plan-b/second-retry
npm run --silent tags:validate -- --retry data/plan-b/tagging-retry --second data/plan-b/second --second-retry data/plan-b/second-retry --check-inputs
# one worker session, message file C.1 with the retry folder (session ids r001, r002, ...):
npm run --silent tags:next -- --run data/plan-b/tagging-retry --session r001
#   the worker writes data/plan-b/tagging-retry/batches/N.out.txt
npm run --silent tags:save -- N --run data/plan-b/tagging-retry
npm run --silent tags:save -- --recheck --run data/plan-b/tagging-retry
npm run --silent tags:reopen -- N [N ...] --reason <text> --run data/plan-b/tagging-retry
npm run tags:validate -- --run data/plan-b/tagging-retry --sessions
# second tagger: data/plan-b/second-retry/part-1.txt ... part-3.txt -> part-1.out.txt ... part-3.out.txt
npm run tags:validate -- --dir data/plan-b/cat-b --second data/plan-b/second --retry data/plan-b/tagging-retry --second-retry data/plan-b/second-retry --report catalog/film-tags-report.txt
npm run tags:assemble -- --retry data/plan-b/tagging-retry
```

### Retry rules fixed before any retry tagging (2026-12-03)

Fixed after an independent methodology check and committed before any retry tagging; the section above is the code that follows them.

- **Batches.** As in the first run: 38 films and 2 hidden anchors, formed by a shuffle of the retry films with seed 42. No batches sized by words. The checker is version 2 and unchanged byte for byte, its R3 and R4 constants included (R3: an axis mean at most 0.6 from the reference mean, batches 1-10 against their pooled mean; R4: one level on at most 70% of a batch and at least 3 levels per axis).
- **Scope.** By the letter of KTD8, as the first paragraph below states. The 963 films whose retry input is their first-run input keep the stored text and get the input code that is true for what they see, `p250`.
- **No word cap.** The whole plot section.
- **Frozen from the first run:** the 300 sample ids; the `known` flag (a retry `known` value never moves a film between strata); the thresholds and the scoring code path; the rubric file (same hash); the tagger model id; the second tagger's part-file format.
- **Layer 2.** The first run's anchor measurement stays the binding line. The retry's own blind anchors (seed 41, none from the 300 sample films) give a report-only line.
- **Verdict.** One run of `tags:validate` on the merged 300, every layer 3 line checked again, not only intensity. A new failure on any line is NO-GO. Only the full-300 result binds; the strata are report lines. After the retry a NO-GO never prints "retry applies".
- **Sensitivity.** Report only, never binding: the layer 3 result with the 31 same-input sample films held on their first-run rows, main tags and second tagger both.

Retry scope, fixed before any retry tagging: T1 re-tags every catalogue film with known 0 in run 1 (4,089) and T2 re-tags all 150 plot-only sample films, including the 963 (31 in the sample) whose retry input is byte-identical to run 1 because the article has no plot section or a plot of 250 words or fewer. Retry rows replace run-1 rows for all of them. The verdict with those 31 held on run-1 rows is reported as a non-binding sensitivity line.

One retry means one accepted row per film. A crashed session, or a batch rejected by the checker, is re-run under the run-1 rule and is not a second retry. An accepted batch is final and is never re-tagged.

T2 sees no T1 tags of either run, none of its own run-1 rows and no list of disagreements. T1 sessions cannot tell sample films from other films: sample films sit in ordinary batches. T1 and T2 may run in any order. The scoring command runs once, after both outputs are complete and their hashes are in the report; there is no interim look.

A second NO-GO, by any margin, means the tags do not ship (the NO-GO path of B10). The 300 sample films are not scored a third time.

**The run-1 rule for a statistics reject, as the code has it.** On an R3 or R4 reject, `tags:save` prints only `REJECT statistics`, keeps the detail in the journal, releases the batch (journal event `release`; its output and claim move to `discarded/`) and exits 1. The batch is open again. `tags:next` gives a session the lowest-numbered open batch that has no live claim and that this session never started, so a released batch goes to another session, never back to the one that started it. Once batches 1-10 are all accepted, each is compared with their pooled mean, and one that drifts is reopened the same way (event `pooled`). The code has no cap on how often one batch is rejected on statistics; the driver's stop rule applies instead: three sessions in a row without a PASS stop the run. A structure reject (R1, R2) keeps the claim, and the same session tags the batch again.

### Retry delivery amendment (2026-12-03), before any scoring

Deviation (dated, before any scoring): the T1 retry message differs from run 1 in the delivery paragraph only. The batch is delivered in parts by a command that logs every part it prints; the worker reads every part and returns no rows for the batch if any film's text was not read to its end. Reason: a session reported cut command output on a batch of about 20,000 words; the measured limit of one command's output is about 10,000 tokens. Tagging instructions, scales and output format are byte-identical.

Amended rule: an accepted batch is final unless void by a rating-free delivery criterion declared before scoring. The criterion: the journal holds a read line for every part of the batch, by the session that saved it, before the save. Every batch accepted without that record is void and is re-tagged; every retry row in the verdict comes from a batch with the record. Void rows are kept in `discarded/` with their hashes and are never scored before the binding verdict.

Limitation: run-1 rows were delivered as one command output of about 10,000 words per batch. Whether every film's text arrived whole is not verified for run 1, and run 1 is not reopened: that would be a new intervention outside the retry clause. After the retry every film tagged from its text alone (`known` 0 in run 1) has a row with proven delivery; run-1 rows remain for films the tagger marked as known.

T2 read its part files from disk; they are complete, hashed and unchanged.

```text
# mark the retry folder: adds "delivery": "parts" to plan.json; batches, claims and journal unchanged
npm run --silent tags:part -- --mark --run data/plan-b/tagging-retry
# accepted batches without a complete read record (void), then reopen them
npm run --silent tags:validate -- --run data/plan-b/tagging-retry --delivery
npm run --silent tags:reopen -- N [N ...] --reason <text> --run data/plan-b/tagging-retry
# one worker session (session ids r001, r002, ...):
npm run --silent tags:next -- --run data/plan-b/tagging-retry --session r001
#   BATCH N, films 40, parts K, and the command that prints a part
npm run --silent tags:part -- N K --run data/plan-b/tagging-retry --session r001
#   part K of batch N, at most 14,000 characters; the last line is END PART K of <parts>; journal line "read"
npm run --silent tags:save -- N --run data/plan-b/tagging-retry
#   REJECT batch N unread: parts <list> of <parts> while a part has no read line by the saving session
npm run tags:validate -- --dir data/plan-b/cat-b --second data/plan-b/second --retry data/plan-b/tagging-retry --second-retry data/plan-b/second-retry --report catalog/film-tags-report.txt
#   layer 1 retry delivery: X of Y accepted batches have a complete read record; refuses to score while one is void
```

### Tagging and validation

#### T1. Seed neighbours
- **Done by:** blind judge (small agent), from `data/plan-b/seeds/input.txt` (Appendix C.4: about 2,000 words in, 20 × 12 titles out). The offline worker writes the input file and runs `npm run eval:seeds -- --resolve` on catalogue B; the orchestrator commits `eval/seeds/neighbours.jsonl` before U12.
- **Acceptance:** at least 6 resolved neighbours for every seed; unresolved titles listed.

#### T2. The tag run
- **Done by:** offline worker, through the message file in Appendix C.1, one session at a time; the orchestrator relaunches sessions until `tags:next` prints `DONE`.
- **When:** background time; it starts as soon as U7 and `data/plan-b/cat-b` (W1) exist on the branch ("Run order"). Nothing is merged or rolled out for it.
- **Setup (once):** `npm run tags:export -- --dir data/plan-b/cat-b --out data/plan-b/tagging`. Batches 1 and 2 hold the 48 fixture films.
- **Sessions:** first one trial of two sessions in parallel (atomic claims); if it works, the run uses two. Else a session takes 3 batches, and 6 only after the first 10 sessions pass the anchor thresholds and show no shift between batch 1 and batch 3 (`npm run tags:validate -- --sessions`). The whole catalogue is tagged.
- **Acceptance:** about 330 accepted batches; the journal shows no batch rejected twice; about 10 hours of worker time.

#### T3. Second tagging of 300
- **Done by:** second tagger (small agent), three files of 100 films (Appendix C.2: about 35,000 words in and 100 lines out per file). The offline worker writes them with `npm run tags:validate -- --second-export` after T2.
- **Input:** the same rubric and the same input as the main run, with no MPA rating (Reading 5). The same tagger also tags the kids ages file of E1 (Reading 3).
- **Acceptance:** three output files with 100 valid lines each (the compact-line parser).

#### T4. Validation report and checkpoint
- **Done by:** offline worker (`npm run tags:validate`); the orchestrator records the verdict in this plan.
- **CHECKPOINT (go/no-go):** `validation: GO` → T5. `validation: NO-GO (<checks>)` with the plot-only condition of KTD8 → the retry, then T4 again once. Any other NO-GO → skip T5, U9, U11, U12; U10 keeps the fill only; README states that tags failed validation and zero-shot stays.

#### T5. Tag file, catalogue C, arm C
- **Done by:** offline worker; the orchestrator commits `catalog/film-tags.jsonl` and `catalog/film-tags-report.txt` (one commit), then `eval/arms/C.json`.
- **Steps:** `npm run tags:assemble`; `cp -R data/plan-b/cat-b data/plan-b/cat-c`; `npm run setup -- --only tags` and `--only derive` on `cat-c`; `npm run catalog:report` (the "after" numbers of B2 and B7, the kids pool); `--freeze C`. Append "Tags as built" to this plan: validation numbers, pass rates before and after, centroid sizes, era, kids pool.
- **Acceptance:** 12,528 rows applied; all 48 fixture ids present.

### Tags as built

`npm run tags:assemble -- --retry data/plan-b/tagging-retry` wrote 12,528 rows (all 48 fixture ids); the 4,089 films with `known` 0 in run 1 carry their retry row. `setup --only tags` on `data/plan-b/cat-c`: 12,528 rows applied, 0 films without a row, 0 rows for films not in the catalogue. Arm C frozen on `cat-c` (catalogue checksum `c8375e77…`).

**Validation** (`catalog/film-tags-report.txt`, SHA-256 `fee5fb0e…`): `validation: GO` after the one plot-only retry. Layer 1: 329 of 329 run-1 batches and 107 of 107 retry batches accepted, every retry batch with a complete read record; rated films 4,009: tag age within 4 years of the rating age 90.7%, more than 4 years below 0.3%. Layer 2 anchors: within one 100.0% of 2,472 pairs, exact 90.8%. Layer 3 on 300 films (merged): tone κw 0.853 (within one 100.0%, two or more 0.0%), pace 0.754 (99.3%), intensity 0.672 (95.0%, two or more 5.0%, 15 of 300), complexity 0.525 (95.3%); family κ 0.959; main family 1 at second age 13+: 0.0% of 164. Report only: exact t 68.7%, p 66.0%, i 41.3%, c 37.0%; `min_age` mean absolute difference 1.32; mood overlap 0.76.

**`catalog:report`, catalogue B (zero-shot) → catalogue C (tags):**

| Line | B | C |
|---|---|---|
| ceiling gentle (intensity ≤ 2) | 41.4% | 22.8% |
| ceiling some tension (intensity ≤ 4) | 80.7% | 93.2% |
| family axis cut | 50.0% | 54.1% |
| `familyFilm`, whole rule | 716 | 774 |
| teen rule, unrated at 13 | 60.4% | 61.6% |
| text bounds slow / fast / not dark | 59.6 / 60.6 / 61.4% | 77.2 / 67.4 / 63.1% |
| stored `family_ok` | 1,115 | 1,030 |
| "Fits" share, cozy … calm_beautiful | 28.7 26.7 38.6 38.3 24.6 41.0 21.1 31.1 26.7 33.8 36.7 31.9 | 17.4 16.9 42.8 69.3 45.2 76.3 34.9 58.7 66.6 62.5 75.2 44.8 |
| films per centroid: adrenaline, calm_beautiful, cozy, dark_gritty, epic, feel_good | 1,683 1,549 1,605 1,751 1,450 1,625 | 1,535 246 168 1,919 624 1,434 |
| films per centroid: funny, mind_bending, moving, romantic, scary, tense | 1,757 1,318 1,426 1,524 1,325 1,759 | 1,797 373 2,920 1,528 1,102 2,695 |
| bare moods top 5: median year | 1987.5 | 1994 |
| bands to 1969 / 1970-89 / 1990-2009 / 2010 on | 0.27 0.25 0.37 0.12 | 0.22 0.17 0.38 0.23 |
| moods with 3+ of 5 before 1970 | 1 | 2 (cozy, romantic) |
| moods with 3+ of 5 in one band | 4 | 10 |
| kids pool; G alone; animated PG without family bucket | 716; 43; 83 | 774; 54; 91 |
| kids pool per mood (fit ≥ 0.5), cozy … calm_beautiful | 690 405 655 57 111 47 0 93 170 38 524 171 | 740 423 701 60 129 55 0 107 201 46 569 201 |

Levels on C: tone 958 / 2,834 / 4,116 / 4,292 / 328; pace 323 / 3,765 / 5,579 / 2,792 / 69; intensity 203 / 2,654 / 4,783 / 4,042 / 846; complexity 183 / 4,404 / 5,822 / 1,882 / 237. The horror or war veto removes 30 family-tagged films (listed by `catalog:report`; among them Castle in the Sky, Coraline, Howl's Moving Castle, Hocus Pocus, Hotel Transylvania, Nausicaä of the Valley of the Wind).

KTD11 on C: the median year of the 60 bare-mood top-5 picks is 1994, before 1996, so fix 1 (U11b) applies; fix 2 (U11c) is decided on the state after fix 1 (10 bare moods have 3+ of 5 in one band on C).

### Part B (code agent; context: this plan, the "as built" sections, the files named)

#### U9. Tagged fixture
- **Done by:** code agent.
- **Goal:** R13; B5 commit 2.
- **Files:** `src/engine/__tests__/fixture-source.ts` (`fixtureTaggedCandidates`), `no-about-identity.test.ts`, `no-viewer-identity.test.ts` (a second case each over the tagged candidates), `src/engine/__tests__/fixtures/no-about-snapshot-tagged.json`, `no-viewer-snapshot-tagged.json` (new), `src/db/fixture-catalog.ts` (apply the 48 rows).
- **Tests:** the zero-shot cases still equal the old files; the tagged cases equal the new files.
- **Acceptance:** gate PASS; the commit lists the fixture films whose axes moved by 2 or more levels.

#### U10. Kids rule
- **Done by:** code agent.
- **Goal:** R14-R17, KTD10.
- **Files:** `src/engine/age.ts` (`minorRule`, `Suitability`), `src/engine/filters.ts` (`familyFilm`, `childOk`, second signal), `src/engine/score.ts` (`kidsFamily` reads `family`), `src/engine/recommend.ts` and `src/engine/mmr.ts` (fill), `src/engine/reasons.ts` (`close_mood`), `src/server/candidates.ts` (SQL), `src/server/recommend-service.ts` (`understood.kidsFill`), `src/components/PickList.tsx`, `src/components/UnderstoodChips.tsx`, `src/i18n/en.ts`, `src/eval/age.ts` (P1 per KTD10), `src/eval/about.ts` (A9, A14 on the new rule), tests.
- **Rule conditions (Reading 6):** tagged films lose the tone or intensity level-4 cut but keep a veto on intensity 5; the horror or war veto acts at every child age; the known-age rule applies under 13 only; the teen rule is unchanged.
- **Tests:** a truth table per branch (tagged family age 6 known → in; tagged family age 6 known, intensity 4 → in; tagged family age 6 known, intensity 5 → out; tagged family age 6 plot-only, unrated, no family genre → out; tagged non-family G → out; tagged family with an R rating → out; untagged animated unrated → out; child 11, tagged non-family age 10 → in; child 7, the same film → out; child 11, tagged war film age 10 → out); SQL equals TypeScript for chip, age 7 and age 11; scary with kids on the fixture gives the fitting films first and a labelled fill.
- **Acceptance:** on catalogue C: eval:age P1, P3, P4 OK; eval:about OK; the commit lists the With-kids top 5 of the 12 moods and the fixture family films for E4.

#### U11. Era
- **Done by:** code agent.
- **Goal:** R18, KTD11.
- **Files:** `src/engine/mmr.ts` (quota; `maxPerEra`), `src/engine/weights.ts`, `src/engine/recommend.ts`, `src/engine/about.ts`, `src/data/derive.ts` (fix 1), `src/eval/about.ts` (A17), the snapshot files of both sets in their switch commits, tests.
- **Tests:** a "2010 on" profile gets 3 of 5 when the well-fitting set has 3; the spread never takes a third film of one band; it is off when the request names an era and when the answers name 1 or 2 bands; with 3 or 4 bands named it stays on among those bands (Reading 11); band-percentile quality on a hand-made set.
- **Acceptance:** U11a always; U11b and U11c only when KTD11's criteria hold on catalogue C (the numbers in each commit message); `catalog:report` era lines after each; gate PASS.

#### U12. Seed similarity
- **Done by:** code agent.
- **Goal:** R19, KTD12.
- **Files:** `src/engine/score.ts` (`SEED_AXIS_SHARE`, audience term), `src/engine/recommend.ts` (shared mood order), `src/engine/mmr.ts` (seed series cap 1), `src/engine/weights.ts`, the snapshot files of both sets, tests.
- **Tests:** "like Paddington 2" on the fixture puts no film more than 4 years older in audience above a family film of equal score; the seed's series appears at most once; a candidate with no shared mood ranks after one with a shared mood.
- **Acceptance:** `npm run eval:seeds -- --score --dir <catalogue C copy>` table for 0.2 (arm-C state), 0.35, 0.4 in the commit; KTD12's rule applied; gate PASS.

#### U13. Alternate titles in search and the resolver
- **Done by:** code agent.
- **Goal:** R21, KTD13.
- **Commit U13a (labels only):** `eval/text/titles.jsonl` adds the 6 probes (Le Salaire de la peur → The Wages of Fear; Les Quatre Cents Coups → The 400 Blows; Ladri di biciclette → Bicycle Thieves; Der Himmel über Berlin → Wings of Desire; El laberinto del fauno → Pan's Labyrinth; Cidade de Deus → City of God).
- **Commit U13b files:** `src/server/search.ts` (tiers, index keys), `src/server/text-names.ts`, `src/server/api.ts` if the hit shape grows, `src/eval/text.ts` (X2 prints with and without alternate keys), tests.
- **Tests:** "salaire de la peur" finds The Wages of Fear as `alt-prefix`; "the professional" ranks The Professional 1981 (primary) before Léon (alternate); no fuzzy alternate hit; `closest` false for an alternate hit.
- **Acceptance:** KTD13's X2 rule on catalogue C; on failure the resolver part is reverted in this unit and the message says so; gate PASS.

#### U14. Equal titles and the swap check
- **Done by:** code agent.
- **Goal:** R25, R26, KTD14, KTD16.
- **Files:** `src/server/__tests__/search.test.ts`, `src/server/__tests__/text-names.test.ts` (or the existing parse tests), `scripts/swap-check.ts` (new), `package.json` (`swap:check`), tests for the script on two tiny folders.
- **Reading 9:** no ranking change; the unit prints the 8 homonym pairs where the older catalogue film stays first (on catalogue C) for a read. If two or more are plainly wrong, the search and the resolver offer the other film as a one-tap chip; the ranking does not change.
- **Acceptance:** the KTD14 tests pass; the 8 pairs are in the commit message; `swap:check` prints `SWAP OK` for two copies of one folder and names the table when one profile row is added; gate PASS.

#### W2. Catalogue D, arm D and the part-B record
- **Done by:** offline worker; the orchestrator commits `eval/arms/D.json`.
- **Steps:** `cp -R data/plan-b/cat-c data/plan-b/cat-d`; `npm run setup -- --only derive` if U11b exists; `--freeze D`; golden (old labels), eval:about, eval:age, eval:text, `catalog:report`; append "Rules as built (part B)" to this plan.
- **Acceptance:** every blocking line of eval:about, eval:age and eval:text OK.

### Part B as built

Commits after the rebase (guard B identical): T5 tag file and report, arm C, X6 label, then U9, U10, U11a, U11b, U11c, U12, U13a, U13b, U14 and one fix of U11c ("the era cap holds per five picks"). Catalogue D is `cat-c` copied, `setup --only derive` re-run (U11b): 12,528 films, all tagged; checksum `1ca42eb7…`. Every number below is on D unless it names C.

**Deviations from the units as written**
- U9: `loadFixtureCatalog(db, { tags })` applies the tag file by default; the admin job-kinds test passes `tags: false`, because tag rows are protected from zero-shot tagging.
- U10: the close-mood reason line is exempt from the per-page line limit; under 13 the API shows suitability `child` ("Child-safe"). The invariant test accepts a short list when the fill rule acts. On the tagged fixture, Scary with kids has no film at all, so the fill test runs Funny on the tagged fixture and Scary on the zero-shot one.
- U11b: films with no year form their own group; popularity stays a catalogue-wide percentile.
- U11c: the spread is also off for "newer than the seed" (a year bound that leaves 1 or 2 bands) and for a person's films (like the genre cap); the 1-2-band rule acts only on an implicit request, because A2 failed when it acted on explicit ones. Fix: the cap holds per 5 picks (`maxPerEra` × ceil(n / 5) while the n-th film is picked); with a flat cap of 2 the With-kids top 10 came back with 5 to 8 picks.
- U12: all four rules act only for a tagged seed. The shared-mood order runs inside each seed neighbourhood; a mood counts for `topMoods` only with a fit above 0. A candidate's audience age is the higher of tag age and rating age (0 when neither is known). Measured on D, so the 0.2 run carries U10-U11 too.
- U13: `alt-prefix` also matches the alternate key without a leading English, French, Spanish, Italian, German or Portuguese article ("salaire de la peur"); `alt-exact` is the key itself. U13a also updates the label-count test.
- U14: the pickers share `titleAndYear`; the Similar row is the exported `SuggestionText`, so a unit test reads the year. `swap:check` compares profile, reaction, profile_taste, tv_series_watch, title_override, admin_title and admin_job.

**Numbers**
- KTD11 (`catalog:report`, bare moods top 5), C → after U11b → after U11c: median year 1994 → 2002 → 1993.5; bands 0.22/0.17/0.38/0.23 → 0.12/0.17/0.47/0.25 → 0.13/0.27/0.33/0.27; moods with 3+ of 5 in one band 10 → 8 → 0; 3+ before 1970 2 → 1 → 0.
- KTD12 (`eval:seeds --score`, hits in the top 5 over 20 seeds): share 0.2 without (a)-(c) 25; 0.35 with (a)-(c) 30; 0.4 with (a)-(c) 30 → 0.35 ships with (a)-(d). Primary genres of the 100 picks at 0.35: crime 15, science_fiction 12, horror 9, drama 9, comedy 9, romance 9, fantasy 9, thriller 8, war 4, sport 3, none 3, biography 2, music 2, family 2, history 1, adventure 1, mystery 1.
- KTD13 (`eval:text` X2): with alternate titles right 46/49, wrong 0, series as film 0, false seeds 0/16, misses 3; without 40/49, misses 9. The resolver ships.
- KTD14: 8 of 37 homonym pairs keep the catalogue film first: Ghost in the Shell 2017 > 1995; Ballerina 2025 > 2016; The Cat in the Hat 2003 > 2026; The Addams Family 1991 > 2019; The Smurfs 2011 > Smurfs 2025; The Illusionist 2006 > 2010; Gulliver's Travels 2010 > 1939; Metropolis 1927 > 2001.
- Arm D frozen (`eval/arms/D.json`, guard D identical). Short lists: engine q27, q32, r19, m14 with 4 picks (C: q32, r19); With-kids top 10: 10 picks in 11 moods, 9 for epic.
- Golden on D, old labels (P@5 / coverage): main engine 0.583 / 0.660, popular 0.058, genre 0.408; relevance 0.540 / 0.545, popular 0.060, genre 0.240; mood 0.475 / 0.479, popular 0.042, genre 0.400.
- eval:about A1-A6, A9-A17 OK; eval:age P1, P3, P4 OK; eval:text X1-X7 OK; `eval:gate` stops at `label more: engine top-5 coverage 0.660 < 0.9` (old labels, before E1-E3).
- `catalog:report` on D: `familyFilm` 929 (7.4%), G alone 15, animated PG without a family bucket 102; kids pool per mood (fit ≥ 0.5), cozy … calm_beautiful: 842 539 811 62 162 67 0 147 208 55 663 209.

**With-kids top 5 on D (for E4)**
- cozy: Winnie the Pooh (2011); Miracle on 34th Street (1947); Babe (1995); Cars (2006); Paddington 2 (2017)
- funny: Wallace & Gromit: The Curse of the Were-Rabbit (2005); Home Alone (1990); The Princess Bride (1987); Rio (2011); Despicable Me (2010)
- feel_good: Mary Poppins (1964); Cars (2006); Enchanted (2007); Paddington 2 (2017); The Muppets (2011)
- romantic: The Princess Bride (1987); Little Women (1994); The King and I (1956); Corpse Bride (2005); The Sound of Music (1965)
- adrenaline: Mulan (1998); Big Hero 6 (2014); Star Wars: Episode V – The Empire Strikes Back (1980); The Jungle Book (2016); Kung Fu Panda (2008)
- tense: Hugo (2011); Coco (2017); One Hundred and One Dalmatians (1961); Over the Hedge (2006); Spy Kids (2001)
- scary (no kids film fits; all five are the fill, "Close to ‘Dark and gritty’"): Coco (2017); Zootopia (2016); Over the Hedge (2006); One Hundred and One Dalmatians (1961); The Great Mouse Detective (1986)
- mind_bending: Hugo (2011); The Wild Robot (2024); E.T. the Extra-Terrestrial (1982); WALL-E (2008); Over the Hedge (2006)
- moving: Inside Out (2015); Little Women (1933); Hugo (2011); Children of Heaven (1997); The King and I (1956)
- dark_gritty: Coco (2017); Zootopia (2016); One Hundred and One Dalmatians (1961); Over the Hedge (2006); National Treasure (2004)
- epic: Raya and the Last Dragon (2021); Star Wars: Episode V – The Empire Strikes Back (1980); Hugo (2011); Tarzan (1999); The Chronicles of Narnia: The Lion, the Witch and the Wardrobe (2005)
- calm_beautiful: Hugo (2011); Children of Heaven (1997); Spirited Away (2001); Coco (2017); Little Women (1933)

**Fixture family films (tagged fixture, for E4)**
- With kids: Paddington 2, My Neighbor Totoro, Kiki's Delivery Service, Coco.
- Child of 7: My Neighbor Totoro, Kiki's Delivery Service.
- Child of 11: those two and Paddington 2, Coco, Groundhog Day, Pride & Prejudice, Perfect Days, The Straight Story, Still Walking.
- With kids + Scary on the tagged fixture has no picks; With kids + Funny shows the fill: Paddington 2 fits, then My Neighbor Totoro as "Close to ‘Cozy’".

**Test ids and tests**
- UI: `kids-fill` (the note above page 1 when the fill acts); the close-mood reason leads each fill card's reason line.
- Unit: `src/engine/__tests__/kids-rule.test.ts`, `era.test.ts` (quota, spread, 2 of every 5), `seed-rules.test.ts`, the tagged cases of `no-about-identity.test.ts` and `no-viewer-identity.test.ts`, the tagged SQL-vs-engine case in `src/server/__tests__/candidates.test.ts`, the alternate-title and equal-title cases in `search.test.ts` and `text-names.test.ts`, `src/components/__tests__/search-honesty.test.ts` (years in the pickers), `scripts/__tests__/swap-check.test.ts`.

### Evaluation and finish

#### E1. Pool
- **Done by:** offline worker: `npx tsx src/eval/arms.ts --pool` (engine and main-set baseline picks of every arm, Reading 4) and `--kids-ages` into `data/plan-b/judge/`. The ages file holds the unique With-kids picks of arm D (at most 120 films) mixed with about 60 other catalogue films drawn with seed 48, in a shuffled order, with no hint of where a film comes from (Reading 3).
- **Acceptance:** two judge files of about equal size (expected 300-450 rows plus the 60 controls; about 90 words a row) and one ages file (at most 180 films).

#### E2. Blind judging
- **Done by:** blind judge (small agent), one file per dispatch (Appendix C.3), and the second tagger for the ages file (Appendix C.2 with the ages-only line `<id> <family> <min_age>`).
- **Acceptance:** every input row has one output row.

#### E3. Scores and the gate
- **Done by:** offline worker (`--ingest`, `--score`); the orchestrator commits the arm files, `eval/arms/pool-key.json` and the label rows, and applies KTD9's failure rules without changing a threshold.
- **Acceptance:** the gate lines print; the table and the bootstrap go into "Evaluation as built" in this plan.

#### Kids property, first score (2026-12-04)
- E3 on the pooled labels: every blocking line is OK except `kids: 2 With-kids picks of arm D above the limits (adrenaline Q636043: second-tagger age 10; epic Q275432: second-tagger age 10): FAIL`.
- The films: The Goonies (1985) in adrenaline and Rango (2011) in epic. Both carry tag `family` 1, `min_age` 8 and intensity 3; the second tagger gave both age 10.
- The rule (KTD9, "On failure"): "Kids property fails → list the films; the fix makes the rule stricter; no threshold or label changes."
- The fix: "With kids" with the viewer's age unknown (R14) admits a tagged film at `min_age` ≤ 7 instead of ≤ 8. Reason: the age is an estimate; its mean absolute difference against the second tagger is about one year (1.1 to 1.3), so the cut keeps a one-year margin below the property's limit (a second-tagger age above 9 fails). No KTD9 threshold, existing label or second-tagger age changes; the child rule keeps the viewer's real age.
- After the fix: arm D is frozen again; the new With-kids picks without a second-tagger age go to a second ages file, and the new unjudged pairs to a second judging round; the final score reads both ages files (the first file wins for a film in both). The round-1 control line stays the binding agreement number.
- Tagged fixture: With kids is now Paddington 2, My Neighbor Totoro and Kiki's Delivery Service (Coco, tag age 8, leaves); the child lists do not change.
- **Note 2026-12-04, before round 2: the era cap left lists short.** Defect: the era cap (U11c, 2 of every 5 picks per band) returned fewer picks than the candidates could give (With-kids funny 4 of 10, adrenaline 9 of 10; engine q27, q32, r19 and m14 4 of 5), and the widening sets kept the last set's result even when a narrower set gave more. Fix: when the caps leave fewer than k picks, the best remaining films that keep the series and genre caps fill the list past the era cap (the pool the picks came from first, then the widest; in the kids fill the films that fit the mood, then the close moods); the widening keeps the fullest list, the wider on a tie. Proof, arm D before → after: the 88 engine queries with 5 picks and the 10 With-kids moods with 10 keep the same picks in the same order, the baselines do not change; only q27, q32, r19, m14 (4 → 5), funny (4 → 10) and adrenaline (9 → 10) change, each keeping its earlier picks first. The unjudged second ages file and round 2 were written again for this arm D.

### Evaluation as built

The first score failed only the kids line:

```text
kids: 2 With-kids picks of arm D above the limits (adrenaline Q636043: second-tagger age 10; epic Q275432: second-tagger age 10): FAIL
gate: FAIL
```

After the rule change, The Goonies (1985) and Rango (2011) left the With-kids picks.
The first judging round covered 637 pairs and 60 controls. The second covered 13 pairs and the same 60 controls.
Control agreement was 53 of 60 in round 1 (binding) and 51 of 60 in round 2 (report-only).
The first ages file covered 122 films; the second covered 59 films. A film is never aged twice.
The final score follows, with old labels marked report-only.

```text
pooled labels
arm  set        engine P@5  coverage  popular  genre
A    main       0.663       1.000     0.204    0.546
A    relevance  0.710       1.000       -        -
A    mood       0.783       1.000       -        -
B    main       0.696       1.000     0.188    0.567
B    relevance  0.700       1.000       -        -
B    mood       0.800       1.000       -        -
C    main       0.858       1.000     0.171    0.542
C    relevance  0.760       1.000       -        -
C    mood       0.933       1.000       -        -
D    main       0.854       1.000     0.188    0.600
D    relevance  0.740       1.000       -        -
D    mood       0.933       1.000       -        -

old labels (report only)
arm  set        engine P@5  coverage  popular  genre
A    main       0.650       0.966     0.204    0.525
A    relevance  0.560       0.571       -        -
A    mood       0.433       0.433       -        -
B    main       0.592       0.870     0.063    0.367
B    relevance  0.550       0.556       -        -
B    mood       0.375       0.375       -        -
C    main       0.563       0.640     0.058    0.354
C    relevance  0.590       0.596       -        -
C    mood       0.450       0.450       -        -
D    main       0.575       0.646     0.058    0.400
D    relevance  0.540       0.540       -        -
D    mood       0.475       0.475       -        -
bootstrap main: D - A 0.192 [0.133, 0.250]
bootstrap relevance: D - A 0.030 [-0.050, 0.110]
bootstrap mood: D - A 0.150 [0.075, 0.233]

coverage >= 0.95 in every arm and set: OK
controls 53/60 agree (>= 0.8): OK
main P@5 D 0.854 >= A 0.663 - 0.02: OK
main P@5 D 0.854 above popular 0.188 and genre 0.600: OK
mood P@5 D - A +0.150 >= +0.05, improved 12 > worsened 1: OK
relevance P@5 D 0.740 >= A 0.710 - 0.03: OK
kids: 0 With-kids picks of arm D above the limits: OK
gate: PASS
```

#### E4. Playwright specs
- **Done by:** offline worker.
- **File:** `e2e/catalogue.spec.ts` (new); `e2e/trust.spec.ts` (its five family titles become the U10 list).
- **Tests:** search "toy story" shows Toy Story (1995) first; "frozen" shows Frozen (2013) before Frozen (2010) with years; "Le Salaire de la peur" finds The Wages of Fear; With kids + Scary shows `kids-fill` with "Only N films fit this mood with kids. Close ones follow." and no card without the family signal; a "2010 on" About-you profile with Cozy shows at least 3 cards from 2010 on (only with U11a).
- **Acceptance:** type check and lint (gate PASS). No run here.

#### E5. README and CHANGELOG
- **Done by:** offline worker; text in plain English, numbers from the "as built" sections only.
- **README:** "How the algorithm works": the Mood fit row names the tag file and the zero-shot fallback; a paragraph on the kids rule (KTD10, with "This is not a parental control"); era and "like X" one line each. Provenance: "Mood axes, moods, a family flag and a minimum age come from one offline language-model pass that used its own knowledge and the stored Wikipedia excerpt. No human reviewed them. <share> of films were tagged from the excerpt only. The minimum age is an estimate, not a rating. A second independent tagger agreed on 300 films: <κw per axis>, family κ <value>." "Quality": the pooled numbers, with old-label numbers marked report-only, and the bootstrap intervals. "Data and licences": rows for `catalog/animated-films.json` (Wikidata ids, CC0 1.0, in this repository) and `catalog/film-tags.jsonl` (numbers and ids from the offline pass, in this repository; licence as decided at E5, proposed CC0 1.0); the Wikidata row no longer says "fixture only". "Limitations": remove "Few animated films" and "Alternate titles are not read yet"; add "Tags are one model's estimates", the romanised-title gap, and "The animated films use the Wikidata genre tree of their add; the other films keep the tree of their build" (decision A).
- **CHANGELOG.md** under `## [Unreleased]`: animated and anime films; committed tags; kids rule and fill; era; "like X"; alternate titles.
- **Acceptance:** gate PASS (the scans cover the new text).

#### E6. One full test run
- **Done by:** offline worker, when nothing else runs: `DATABASE_URL=pglite:data/plan-b/cat-d PW_PORT=4317 bash scripts/gate.sh --full`, once. The eval step reads `cat-d` (after E3, so the pooled labels exist); the e2e step builds its own fixture catalogue.
- **Also accepted here ("Run order"):** the card genre label and the rating packs from the screens pull request, on the rebased branch.
- **Report:** PASS, or each failed step with `grep -nE "✘|Error|expected" <log> | head -40`; each failed spec re-run alone once; pass / flake / real. Real failures go to the code agent as a fix brief naming the test.

After E6: one review with fixes (code agent), the pull request, the merge and the rollout (orchestrator).

### Full run findings (2026-12-04)

- **F1, an original title typed alone.** "Le Salaire de la peur" on Tonight was read by meaning only and gave five unrelated films; "like Le Salaire de la peur" already worked. Changed: a text that is exactly a film's original or alternate title reads as the film's own title, as a typed English title does (by meaning, the film first); the title rule takes a whole alternate title before the start of another film's title. Labels first, in `eval/text/whole-titles.jsonl` (5 titles, 2 title beginnings). `eval:text` on D: X2 right 46/49, wrong 0, false seeds 0/16, misses 3, before and after; typed alone right 4/5, wrong 0, false titles 0/2, one miss: "Sen to Chihiro no Kamikakushi", because D stores only the Japanese original title of Spirited Away.
- **F1 follow-up, everyday words.** Some alternate keys are everyday words ("system" is Child 44, "victory" Escape to Victory, "grave" Raw). Decided: a one-word text never reads as a film by an alternate key, and a longer one does only when the rules read no mood, genre, era, person, company, length or negation from it; "like X" and the optional LLM parse are unchanged. Labels first: "system", "victory", "grave" and "Piccoli gangsters" (Bugsy Malone; the rules read crime) as no title. Refined: one word with a letter outside the Latin script and at least two characters still reads as the film ("千と千尋の神隠し"). `eval:text` on D: typed alone right 4/5, wrong 0, false titles 0/6; miss "Sen to Chihiro no Kamikakushi". "Merry Christmas" still reads as Joyeux Noël (a README limit).
- **F2, the card genre.** The card label followed the primary genre (The Lion King = Music, Over the Hedge = Crime). Changed: a film with the animation flag shows Animation on pick cards and Taste tiles. Display only: the primary genre, rating packs, filters and ranking are unchanged.
- **Guard D** after both: picks identical, top 20 identical.

---

## Verification Contract

- Every code unit: `bash scripts/gate.sh` → `PASS`.
- B5: `git log --format=%h -- src/engine/__tests__/fixtures/no-about-snapshot.json src/engine/__tests__/fixtures/no-viewer-snapshot.json origin/main..` lists only switch commits (U4a, U4b, U11a-c, U12).
- B3: `npm run tags:validate` prints `validation: GO` (or the NO-GO path ran).
- B4: `npx tsx src/eval/arms.ts --score` prints every gate line OK.
- B1: `npm run catalog:report -- --dir data/plan-b/cat-d` lists 40 of 40 named titles and 12,528 films.
- E6: the full gate prints `PASS`.

## Definition of Done

- R1-R26 hold, each by a unit test, an eval property, a report line or a spec named above.
- This plan carries "Catalogue as built (part A)", "Tags as built", "Rules as built (part B)" and "Evaluation as built".
- The PR on `feat/catalogue-axes` is green and reviewed once with fixes; the rollout checklist ran with `SWAP OK` and the read-back.

## Risks

| Risk | Cheapest check |
|---|---|
| Absolute tags move every axis threshold (F4): Gentle may keep far fewer than 40%, centroids change size | `catalog:report` before and after (T5); a pass rate that halves or doubles is listed for a decision; no retune in this PR |
| The tagger drifts or gets lazy over 330 batches | Checker R3 and R4 on every batch; anchors over the whole run |
| The plot-only quarter is tagged poorly | Layer 3 per stratum; the one full-plot retry |
| One model's `min_age` carries the kids safety claim | The rating veto, the horror or war veto, the second-tagger age property on arm D; README keeps "not a parental control" |
| Disney, DreamWorks and Ghibli films still cluster through a shared franchise after U4b (Reading 1) | Count canon films in the With-kids top 10 of arm D |
| Franchise floods (Pokémon 15, Asterix 10, Detective Conan 10 at floor 20) | Cap key per franchise; arm B lists the cap keys in kids top 10 |
| Homonyms seed the wrong film (8 pairs keep the existing film first) | The seed chip shows the year (today); X2 |
| Main coverage on catalogues B-D falls under 0.9 before pooling, so `eval:gate` fails | Expected until E3; the unit acceptance prints coverage; the full gate runs after E3 |
| Mixed scales: a film added later through the admin gets zero-shot quintile axes next to absolute tags | Admin list shows the method; a follow-up decides |
| The 24 mood queries give an interval of about ±0.1; +0.05 can be noise | The bootstrap is reported; the gate is a regression alarm |
| The judge says "fit" too often | 30 of the 60 controls are known misses; void below 48 of 60 |
| Era fixes add classics (spread) or push them out (band quality) | Median and band shares after each switch; A17 |
| Axis share 0.35-0.4 returns generic light comedies for "like X" | The primary-genre mix of the 100 seed picks in U12 |
| A Wikidata change between the list and the build shifts counts | The list is committed; `catalog:add` uses the list, not a new query |
| The live data changes during the build | `swap:check` before the swap |
| `data/plan-b/` copies fill the disk (about 440 MB each) | Delete `arm-a`, `cat-b` after E3; keep `cat-d` until the rollout |

## Scope Boundaries

- Not in this PR: compact cards, the first-screen layout, sticky bars and other layout work; packs and card genre labels from tagged genres; "Not this" in place; stats contradictions; reason-sentence variety; slow picks with a profile; the rating-effect line; repeated films across moods.
- No change to the teen rule (13-17), the About-you privacy rules, the never-genre rule, the age weights or `tasteWeight`.
- No retune of axis thresholds (ceilings, `MOOD_MATCH_MIN`, text bounds) to the absolute scale; they are measured only.
- No television films, no subclass walk beyond the two classes, no `--limit` change, no `--prune`.
- No fuzzy alternate titles; no romanisation of non-Latin titles.
- No language-model call at run time or in `npm run setup`.

---

## Appendix A. Rubric (copy verbatim into `src/data/axes/rubric.txt`)

```text
CineMatch film tags, rubric 1

You tag one film at a time for a mood-based film recommender. Judge the film as a viewer feels it, not by its genre label. Use the facts and the text given and what you know about the film. Do not look anything up.

Line format, one line per film, in the input order:
<id> <tone><pace><intensity><complexity> <known> <family> <min_age> [<mood>:<fit> ...]
Format example: Q1 3243 1 0 16 dark_gritty:0.90 tense:0.80

- tone, pace, intensity, complexity: one digit each, 1 to 5, by the scales below. The levels are absolute: do not spread a batch across the scale, and do not rank films against each other.
- known: 1 when you know the film well enough to judge it from memory beyond the text; 0 when you judge from the given text only.
- family: 1 or 0, by the intended-audience rule.
- min_age: a whole number from 0 to 18, by the age rule.
- moods: zero to three mood ids from the list, best first, each with a fit from 0.60 to 1.00 with two decimals. Leave out a mood that fits below 0.60. No mood at all is allowed.

TONE: how dark the film's world and outlook feel.
1 Light. Cheerful or comic; problems are small or played for laughs; a warm ending.
2 Mostly light. Real trouble (danger, sadness, conflict) that stays contained; hope wins.
3 Mixed. Serious stakes and lighter moments in balance; the ending is bittersweet or hard-won.
4 Dark. Crime, cruelty, loss or moral decay dominate; little relief; hope is thin or costly.
5 Bleak. Despair, atrocity or nihilism; no relief; the film leaves the viewer low.

PACE: how fast events and cutting move.
1 Very slow. Long takes and little incident; the film asks for patience.
2 Unhurried. Driven by dialogue and character; scenes linger.
3 Steady. A clear plot that moves, with quieter stretches.
4 Brisk. Frequent events, chases or reversals; little downtime.
5 Relentless. Near-continuous action or momentum from start to end.

INTENSITY: how hard the film is to sit through: fear, violence, suspense, grief.
1 Easy. Low stakes; nothing frightening, violent or upsetting.
2 Mild. Some peril, sadness or conflict, kept gentle and brief.
3 Moderate. Real danger, death or emotional weight; a few strong scenes.
4 Strong. Sustained suspense, fear, violence or grief; several hard scenes.
5 Harrowing. Graphic violence, terror or devastating loss; draining to watch.

COMPLEXITY: how much attention the story asks for.
1 Simple. One clear line; nothing to work out.
2 Straightforward. A few threads, easy to follow.
3 Layered. Several characters or threads, some subtext or ambiguity.
4 Intricate. Twists, unreliable points of view, non-linear time or dense themes that ask for focus.
5 Puzzle. The structure or the meaning must be worked out; many viewers need a second viewing.

ANCHOR FILMS (tone pace intensity complexity, family, min_age):
Singin' in the Rain (1952)        1 3 1 1  family 0  age 6
Toy Story (1995)                  1 4 2 2  family 1  age 5
Notting Hill (1999)               2 2 1 1  family 0  age 12
Back to the Future (1985)         2 4 2 2  family 0  age 10
Spirited Away (2001)              2 3 3 3  family 1  age 8
2001: A Space Odyssey (1968)      3 1 3 5  family 0  age 8
Tokyo Story (1953)                3 1 3 2  family 0  age 10
Casablanca (1942)                 3 3 3 2  family 0  age 11
Inception (2010)                  3 4 3 5  family 0  age 13
Run Lola Run (1998)               3 5 3 3  family 0  age 13
John Wick (2014)                  3 5 4 1  family 0  age 17
Persepolis (2007)                 4 3 3 3  family 0  age 13
Chinatown (1974)                  4 2 3 4  family 0  age 16
The Usual Suspects (1995)         4 3 3 4  family 0  age 16
The Silence of the Lambs (1991)   4 3 4 3  family 0  age 17
Mulholland Drive (2001)           4 2 4 5  family 0  age 17
Alien (1979)                      4 3 5 2  family 0  age 16
Requiem for a Dream (2000)        5 4 5 3  family 0  age 18
Come and See (1985)               5 2 5 2  family 0  age 16

MOODS (id: what it means):
cozy: a warm, gentle film to curl up with; small kind moments.
funny: a comedy that makes you laugh out loud.
feel_good: uplifting; it leaves you smiling; a happy ending.
romantic: a love story at its centre.
adrenaline: action, fights, chases and stunts.
tense: suspense that keeps you on the edge of your seat.
scary: horror, dread and frights.
mind_bending: a puzzle about time, memory, identity or reality; it makes you think.
moving: an emotional story that may make you cry.
dark_gritty: crime, violence and corruption in a grim world.
epic: a grand adventure or saga on a large canvas.
calm_beautiful: quiet, slow and beautiful; meditative.

INTENDED AUDIENCE (family):
1 when the film was made for children, or for parents and children to watch together: children's films and family films, including most animated features made for young audiences.
0 when the film was made for teenagers or adults, even if children enjoy it: most PG-13 action and fantasy films, adult and teen animation, comedies and dramas for adults, horror, war films.
Ask: did the makers count children under 10 among the core audience? If unsure, 0.

MINIMUM AGE (min_age): the youngest age at which a typical child can watch without distress and without content that parents commonly avoid (violence, fear, sexual content, drug use, strong language, disturbing themes). It is an estimate, not a rating. Judge the content, not a rating you remember.
0      nothing frightening or upsetting.
5-6    mild peril or slapstick.
8      brief scary scenes, cartoon violence, mild language: a typical family film.
10     sustained peril, deaths on screen, some innuendo.
12-13  action violence, frightening sequences, some strong language, sexual references.
15-16  strong violence, sex, drug use, intense horror.
17-18  graphic violence or sex, extreme horror or cruelty.
```

## Appendix B. Lists

**40 named titles (B1; QIDs as measured):** Pixar: Toy Story (1995) Q171048, Toy Story 3 (2010) Q187278, Finding Nemo (2003) Q132863, Monsters, Inc. (2001) Q187726, The Incredibles (2004) Q213326, Ratatouille (2007) Q170035, WALL-E (2008) Q104905, Up (2009) Q174811, Inside Out (2015) Q6144664, Coco (2017) Q5815826. Disney: Snow White and the Seven Dwarfs (1937) Q134430, Pinocchio (1940) Q4341553, Bambi (1942) Q43051, Cinderella (1950) Q191753, The Little Mermaid (1989) Q190135, Beauty and the Beast (1991) Q179673, Aladdin (1992) Q215518, The Lion King (1994) Q36479, Frozen (2013) Q246283, Moana (2016) Q18647981. Ghibli: Spirited Away (2001) Q155653, My Neighbor Totoro (1988) Q39571, Princess Mononoke (1997) Q186572, Howl's Moving Castle (2004) Q29011, Kiki's Delivery Service (1989) Q196602, Grave of the Fireflies (1988) Q274520, Castle in the Sky (1986) Q498577, Ponyo (2008) Q236728. DreamWorks: Shrek (2001) Q483815, Shrek 2 (2004) Q485983, How to Train Your Dragon (2010) Q373096, Kung Fu Panda (2008) Q129193, Madagascar (2005) Q174555. Others: Akira (1988) Q1905968, Perfect Blue (1997) Q1205051, Your Name (2016) Q21697406, Spider-Man: Into the Spider-Verse (2018) Q29588607, The Iron Giant (1999) Q867283 (already in the catalogue), Persepolis (2007) Q477965, Watership Down (1978) Q2165639.

**Smoke-alarm films (never in the rubric or a prompt; their tags are printed in the validation report):** Oldboy (2003), Sense and Sensibility (1995), Romancing the Stone (1984), Match Point (2005), Dog Day Afternoon (1975), The Substance (2024), Eyes Wide Shut (1999), Rain Man (1988), Belle de Jour (1967), American Graffiti (1973), The King of Comedy (1982), Germany Year Zero (1948), Melancholia (2011), Trainspotting (1996), Cries and Whispers (1972), Titanic (1997), Elf (2003), Paddington 2 (2017), The Princess Bride (1987), Mary Poppins (1964), It's a Wonderful Life (1946), Lost in Translation (2003), Se7en (1995), The Shining (1980), Amélie (2001), Mad Max: Fury Road (2015), Schindler's List (1993), Airplane! (1980), The Godfather (1972), My Neighbor Totoro (1988), City Lights (1931), Gigi (1958), The Odd Couple (1968), Poltergeist (1982), In the Bedroom (2001), Jaws (1975), Vertigo (1958), Badlands (1973), Dr. No (1962), The Sting (1973), Akira (1988), Perfect Blue (1997), Watership Down (1978), The Man from Earth (2007), Next Gen (2018), Sisters (1972), The Sixth Sense (1999), Halloween (1978), The Wicker Man (2006), Blue Velvet (1986), Avatar (2009), Song of the South (1946), South Park: Bigger, Longer & Uncut (1999), Borat (2006).

**20 seeds (B8):** Arrival (2016), Alien (1979), The Godfather (1972), Notting Hill (1999), Casablanca (1942), The Shining (1980), Heat (1995), Die Hard (1988), When Harry Met Sally... (1989), The Silence of the Lambs (1991), Inception (2010), Jurassic Park (1993), The Grand Budapest Hotel (2014), Paddington 2 (2017), E.T. the Extra-Terrestrial (1982), Toy Story (1995), Spirited Away (2001), Home Alone (1990), Fargo (1996), In the Mood for Love (2000). Five are family seeds for the audience term.

## Appendix C. Message and input files

**C.1 Offline worker, one tagging session (message file text):**

```text
Task: tag films for CineMatch. One session = at most 3 batches. Work only in this repository folder.
Do not change any tracked file. Do not open data/pglite-full or any data folder. No network.
1. Read src/data/axes/rubric.txt in full. Follow it exactly for every film.
2. Run: npm run --silent tags:next -- --session <session id>
   It prints "BATCH N" and 40 films as JSON lines. If it prints DONE, stop and answer "DONE".
   If it prints WAIT or SESSION FULL, stop and answer with that line.
3. Write data/plan-b/tagging/batches/N.out.txt: one line per film, in the input order, in the rubric's line format.
   Judge each film on its own. Do not read earlier batches, other files or the network.
4. Run: npm run --silent tags:save -- N
   PASS batch N: go to step 2 (at most 3 batches in this session).
   REJECT batch N: read the reasons, delete N.out.txt, tag the batch again once, run tags:save again.
   REJECT statistics: the batch went to another session; do not tag it again; go to step 2.
   A second REJECT batch N: stop and answer with the reasons.
5. Answer with one line per batch: N, PASS or REJECT, seconds.
```

**C.2 Second tagger (small agent).** Input `data/plan-b/second/part-<n>.txt`: the rubric of Appendix A, then 100 blocks:

```text
=== Q123456
Title: <title> (<year>), <runtime> min
Directors: <names>
Genres: <buckets>
Text: <film_text.text_en as stored>
```

Instruction at the top: "Tag every film by the rubric. Write data/plan-b/second/part-<n>.out.txt with one line per film in the input order. Read no other file." Size: about 35,000 words in, 100 lines out per file; three files. The ages file of E2 uses the same blocks with the lead and 100 plot words only, and the line `<id> <family> <min_age>`.

**C.3 Blind judge (small agent).** Input `data/plan-b/judge/part-<n>.jsonl`, one row per line: `{"k":"j0412","request":"Cozy, at most 100 minutes, a couple","film":{"title":"...","year":1999,"runtime":124,"genres":["comedy","romance"],"directors":["..."],"about":"<Wikidata description>. <first 60 words of the Wikipedia lead>"}}`. Output `part-<n>.out.jsonl`: `{"k":"j0412","label":"fit"}` or `"miss"`, one per input row, same order. Instructions (top of the input folder's `README.txt`): "For each row, decide whether the film is a good answer to the request, as the person who typed it would see it. fit: you would be glad to see it among five picks. miss: it ignores or contradicts the request: wrong mood, wrong length when a length is named, wrong era when an era is named, not for children when the request is with kids, or not what 'like <film>' asks for. Use the card and what you know about the film. Do not judge popularity or quality alone. Answer every row. Read no other file." Size: about 230 rows and 21,000 words per file; two files.

**C.4 Seed neighbours (small agent).** Input `data/plan-b/seeds/input.txt`: the 20 seeds with year, directors and one line of description. Instruction: "For each seed, list 12 feature films that a person who asks for 'something like <seed>' would be glad to get: similar feel, audience and kind of story, not only the same topic. Do not list the seed or its own sequels. Write data/plan-b/seeds/neighbours.txt, one line per seed: `<seed title> (<year>): <title> (<year>); ...`. Read no other file." Size: about 2,000 words in and out.
