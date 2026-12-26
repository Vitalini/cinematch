---
title: Usability Fixes - Plan
type: fix
date: 2026-12-25
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Usability Fixes - Plan

## Goal Capsule

- **Objective:** a person who types a condition gets only films that meet it, or is told how few there are. A person who knows the famous films can ask for less widely known ones. "Films like X" prefers films that share the genres of X. A rating is never lost by saving a film. A person can see where a film streams in their country.
- **Means:** two open-data columns and one list of hard conditions (KTD1), a fame ceiling that the person turns on (KTD2), two separate marks per film (KTD3), genre overlap first for seeds (KTD6), and provider names inside the optional TMDB layer (KTD10).
- **Authority:** the owner decisions below, then the project's hard rules, then this plan.
- **Shape:** 9 units in 3 pull requests, in order. PR A (U1 to U3): defects and small words. PR B (U4 to U7): the algorithm. PR C (U8, U9): where to watch.
- **Start:** U1 can start now.
- **Stop conditions:** the ranking guard of PR A differs; a frozen file would have to be written twice; a table, a query list or a bound of KTD9 would have to change after a run; provider data would have to enter `src/engine/`, `src/eval/` or `src/server/public/`. Stop and report. Do not work around it.

---

## Product Contract

### Problem frame

A usability test found 20 problems, and one defect was known before. Twenty of these 21 are confirmed in the code. One is by design. The largest group is the algorithm: typed conditions are dropped, every list leans to famous films, and a "like X" list loses the genre of X. The most frequent single wish is to know where a film can be watched.

### Owner decisions, already taken

- The algorithm is the main thing.
- The look stays. A change that needs a new layout needs a design first and gets no unit here.
- No dark patterns.
- The year of birth and the "About you" answers stay on the machine. One profile per browser, started at the first save.
- TMDB data is display-only.
- The repository will be public. Every tracked file is publishable.
- Fewer and bigger pull requests.

### Requirements

**Marks and words (PR A)**

- R1. A film can be rated and on the list at the same time. Saving a film changes no rating, no taste weight and no exclusion that the rating gives.
- R2. Undo removes only what the undone action wrote.
- R3. A person can mark a film as seen without an opinion. It then leaves the picks and does not shape the taste.
- R4. History names the release year of each film.
- R5. A title typed with its year finds the film and is not called missing.
- R6. An empty or one-letter Find says what to do.
- R7. "Show my picks" shows picks.
- R8. The page compares a list with an earlier one only when the person saw the earlier one.
- R9. Taste says, before Continue, that eras and intensity can be set too.

**The algorithm (PR B)**

- R10. A typed country, language, left-out genre or time limit is met by every pick, by the facts listed for the film. Only the person takes it away, with a tap.
- R11. With fewer than five passing films the page shows those films, says how many it shows, and offers to take away one condition at a time.
- R12. "Under N" excludes a listed runtime of N. "Up to N" and "at most N" include it. An approximate time ("about 2 hours") sets no limit and is named.
- R13. A word the app cannot use as a limit is named above the cards.
- R14. A person can ask for less widely known films with one tap, with or without typed words. The app never turns this on by itself.
- R15. "Films like X" prefers films that share genres of X. It does not promise the same combination of genres.
- R16. On a request with no topic, at least four of five picks are from the chosen eras when enough films fit, and so is the lead. KTD7 names the order when both this and R17 cannot hold.
- R17. On the same requests, with "some tension" the lead is not an intense film when a calmer one is among the 90 films of KTD7. The words of the choice say what it holds.

**Where to watch (PR C)**

- R19. With the TMDB layer on, a film's panel names the services that stream, rent or sell it in the person's region, with the credit the source requires and the day of the check.
- R20. The region is chosen by the person, kept in the browser, and never guessed.
- R21. Without a TMDB token nothing about providers shows, and nothing else changes.
- R22. New releases can be limited to films that can be seen at home.

**For all**

- R23. The age rule holds on every new path.
- R24. Provider data never enters ranking, embeddings, reasons, evaluation or the public API.

### Acceptance examples

- AE1 (R1). A person rates The Guilty (2021) "Not for me", then adds it to the list. After a reload, History shows the rating, Saved shows the film, and the picks still leave it out.
- AE2 (R2). A loved film is added to the list, then the save is undone. "Loved it" is still there.
- AE3 (R3). A person taps "Seen it" and closes the ratings. The film is in History as "Seen" and does not lead the next list.
- AE4 (R10, R11, R12). "Like The Conversation (1974), but not American. Under 100 minutes." No pick has the United States among its listed countries. No pick has a listed runtime of 100 minutes or more. Both hold for "Show five more" too.
- AE5 (R11, R13). "A quiet Japanese thriller with no dialogue, under 90 minutes. No horror." Every pick is a Japanese thriller of 89 minutes or less that is not horror. If two films pass, two show, with the line about it. "No dialogue" is named as not used, above the cards.
- AE6 (R14). "Make me think", Solo, up to 100 minutes, "Less widely known", for a person who rated or saw 32 films that this list would otherwise show. On the first and the second five, no pick is over the ceiling of KTD2, and none is one of the 32.
- AE7 (R7). A person rates three films in Taste and taps "Show my picks". Five films show.
- AE8 (R19, R21). With a token and the region Canada, the panel of a film lists its Canadian services. Without a token the panel is as today.

### Scope out

- **Needs a design first:** the small poster art, titles and years of the alternatives on phones (problem 12), and a review of "Your data" (problem 13). They are inputs for the next design round.
- **A sentence on what the film is about** (problem 6). In a sample of 20 article leads, 16 have one, but only 6 of them inside the two stored sentences. It needs a longer source text and a check by reading, so it is later work. Problem 6 stays open.
- **Reasons that differ more.** Today no two cards of a page share a reason or their first four words (`src/server/reason-line.ts`). More variety needs new content in the reasons, and it goes with the sentence above.
- **A judged comparison of designs.** This plan fixes one design per behaviour and checks that it obeys the person. It does not claim that the lists fit better.
- **"For your taste" compares only films of the catalogue** (problem 19). This is a recorded rule of the plan "New releases": a film without tags cannot be compared, and the page says how many were.
- **A filter by streaming service**, on picks and on New releases. See KTD11.
- **Import of a viewing history** from another service. It needs a file format per service and a matching step. KTD2 works without it.
- **"No dialogue"** as a limit. No open source states it. R13 names it.
- **Places in a story** ("set in Japan"). The rule for typed countries reads production, not setting.
- **Two genres at once** ("sci-fi thriller" as both), and **"action" and "animation" as a limit.** Today either genre passes, and these two words only rank. A change would move many frozen lists and needs its own evaluation.
- **"Mostly" or "only" one country or language, and subtitles.** The open facts list participation, not shares.
- **Which films are new to this person.** The app knows only the films a person marked. A percentile of fame cannot answer it. It needs a test with viewers.
- **A question typed in Search** ("where can I watch ..."). Search finds titles. After PR C the panel of the title answers it.

---

## Planning Contract

### Evidence

| What | Number | Use |
|---|---|---|
| Films on Wikidata with 15 or more language editions that state a country of production (P495) | 14,090 of 14,092 | KTD1: a hard limit is possible |
| The same films with an original language (P364) | 13,975 of 14,092 | KTD1 |
| Language editions of the ten "Make me think" films that a person who took part already knew | 37 to 70 | KTD2 |
| Language editions of the one film that was new to that person (The Butcher, 1970) | 23 | KTD2 |
| Two other films the same person knew (Deep Red, The Guilty) | 29 each | KTD2: fame is a proxy |
| Golden queries that PR B touches: "under N" (q28), a lesser-known film (q35), a seed (17) | 19 of 92 | KTD9, 1a |
| New releases whose only stated channels are streaming, TV or video | 11 of 100; 33 state no channel | U9 |

The cause of each problem, in the code of `main` at `2d7dd80`:

| Problem | Cause | Unit |
|---|---|---|
| 2, and Undo in Search | `src/server/reactions.ts` keeps one latest reaction per film; `removeFromList` deletes every seen, love and dislike row | U1 |
| 5, 16 | `src/components/FilmCard.tsx` saves nothing on "Seen it"; `src/components/ProfileLists.tsx` passes only the rating day | U2 |
| 7, 11, 17, 18, 20 | `Onboarding.tsx`, `SearchResults.tsx`, `FilmSearch.tsx`, `AboutYou.tsx`, `Tonight.tsx` in `src/components/`; `src/server/search.ts`; `src/server/parse-text.ts` | U3 |
| 3, 10 | `src/server/parse-text.ts` reads no country, reads only the first time limit, and `under N` sets the inclusive limit N | U4, U5 |
| 4 | `src/engine/weights.ts` rewards fame on every request; `recommendBody` has no field against it | U5 |
| 8 | `keepStatedEras` in `src/engine/mmr.ts` keeps three of five, from the narrowest set, and ignores the lead | U6 |
| 15 | the ceiling of "some tension" is .75 by rule, and the scale calls all over .6 "intense" | U6 |
| 9 | `src/engine/score.ts` never compares the genres of a seed | U6 |
| 1, 14 | no provider data; `ReleaseList.tsx` filters only by cinema | U8, U9 |

### Decisions that shape pull request B

1. No judged evaluation. Every new behaviour is "obey what the person said", and that is checked exactly (KTD9).
2. One list of hard conditions and one mechanism, for the app and the public API (KTD1, KTD2).
3. No number on a removal control. A profile can change between the page and the tap, so such a number cannot be promised.
4. A typed text never loosens a choice of the form that protects someone (KTD1).
5. Eras, the lead and seeds each ship as one fixed design, with no contest (KTD6, KTD7).
6. The sentence on what the film is about is later work ("Scope out").
7. Every way a film enters the catalogue fills its country and language (KTD1).
8. At most four units and one review.

### Key decisions

#### KTD1 (check first). One list of hard conditions, read by a closed grammar or the form, never relaxed

**The conditions.** Each is one item with its own id and its own removal control. Several items of one kind all hold.

| Item | From | A film passes when | A film with no stated fact |
|---|---|---|---|
| country in | text | one of its codes matches | fails |
| country out | text | none of its codes matches | fails |
| language in | text | one of its codes matches | fails |
| language out | text | none of its codes matches | fails |
| genre out | text | neither its ranking genres nor its wider kinds have the genre (see Deviations, unit D2) | passes, as today |
| time limit | text, form | its runtime is at or under the limit | fails, as today |
| less widely known | text, form | its `pop_pct` is at or under .75 (KTD2) | fails |

A film with no stated country fails "not American" too: the app cannot say that the condition is met. "A or B" is one item. "No westerns, no musicals" is two items, and so is "Nordic, no American films". With two time limits the lower one holds, and the next one holds after its removal. The limits of today (the genre asked for, era, release, person, feel words, documentaries) keep their parts and their rules. "No horror" keeps its present item, "Not scary".

**Data.** Two columns on `film`: `country_codes` (every P495 value) and `language_codes` (every P364 value). Null means not asked. An empty array means that the source has no value. A value without a code is kept as its Wikidata id, so no co-producer is lost. A table in the code maps every place and language that the grammar can name, with the former states.

Every import passes `detailRows` and `upsertFilms` in `src/data/wikidata/ingest.ts`: the setup, `catalog:add`, the fresh lane, the film added in Admin and the refresh of facts. `detailRows` fills both columns there, in the same transaction as the film. The fixture has them too. One setup step, `origin`, fills the films stored before this change.

**Reading.** One closed grammar in `src/server/parse-text.ts`, no language model:

- **The scope of a negation.** It goes from the negation word to the end of its clause: a comma, a semicolon, a full stop, "but" or the end of the text. "And" and "or" stay inside, and a comma does when its list goes on to an "or". Inside it no rule reads a wish. Only a refusal the grammar consumes whole applies; every other word is named under R13. One file defines it, `src/server/negation-scope.ts`, and a form that refuses less than its clause ("not too scary Japanese thriller") stands in a list there with a row of T. A property test proves it on 28,756 generated texts.
- **Order.** Titles are protected first. Then negated spans, language spans included, are read and taken out. Then the positive words are read. So "no American films" is never also "American films", and "not French-language" is never also "French-language".
- **Country in:** a nationality adjective directly before a film noun ("film", "movie", "cinema", "gem") or a genre word. Only words that another rule reads may stand between ("quiet Japanese thriller", "new French comedy"). Also "from Japan" directly after a film noun or a genre word, and an adjective that is alone in its clause ("British but not too slow", "something Korean"). "A or B" gives either.
- **A negated noun phrase is one span.** "No films from Japan" and "no Japanese films" are read whole and taken out before any positive word is looked for.
- **A subject is no condition.** The words after "about" name what the film is about: "about American music" asks for no American production, and "about an obscure family of painters" asks neither for a film with kids nor for a less widely known one.
- **Country out:** a negation ("not", "no", "non-", "nothing", "but not") before the adjective, when a film noun, a genre word, a comma, a full stop or the end follows. Also "not from the US".
- **Language in and out:** "in French" directly after a film noun or a genre word, and "French-language"; "not in English" and "not French-language".
- **Genre out:** a negated genre always wins. "A funny film, not a comedy" leaves comedies out, and "funny" only ranks. "Not a romantic comedy" leaves out romance only, by the rule of today.
- **Minutes:** every limit in the text is read, in exact arithmetic on the typed digits (2.05 hours are 123 minutes). "Under", "less than", "shorter than" and "below" are strict: the limit rounded up, less 1. "At most", "no more than", "up to", "within" and "max" are inclusive: the limit rounded down. "Short" with no number stays at most 100.
- **Not a condition:** every other use. "A drama about a French teacher", "French New Wave films" and a title stay text that ranks by meaning. A nationality or language word outside a title that sets no condition is always named under R13. So is "English thriller", which can mean a country or a language, and "Hollywood".
- **Groups:** "Scandinavian" is DK, NO, SE. "Nordic" adds FI and IS. "Soviet" is the Soviet Union. "Russian" is Russia or the Soviet Union, because people call both Russian films; its chip says "Russia or the Soviet Union". "German" holds both former German states. "Czech" holds Czechoslovakia. "European", "Asian", "African", "Latin American" and "foreign" are named as not used.

**One reader.** The shared core reads every item from the original text, for the app and the public API. An optional parser that the app may have switched on cannot add, change or drop an item, nor "with kids", nor a genre asked for, nor a release window: the grammar's values replace its values on both paths. Both answers give the words that were not used.

**Choices that protect.** "With kids" wins from either source, the form or the text, before any film is chosen, in the app and in the public API. "A Japanese film for date night" with the form at "With kids" stays a request with kids. Today the app would take "date night" and the public API would keep the kids. The text never touches the age rule. The stricter time limit of the form and the text holds, as today. For the other companies each route keeps its rule of today. The company that "About you" presets is no choice of the form: a typed company replaces it, by the recorded rule of that plan.

**Enforcing.** The rule exists twice, in `passesFilters` and `filterSql`, and one parity test holds them together with rows that miss a value. The words say what the fact is: "British" is a listed UK production, and "not American" is no listed US production.

**Removal.** The core reads the text again for every request, and then the ids in `drop` leave. So a removal holds for "Show five more" too. An item of the form is taken away in the form itself: the control clears the field, so the tap always has an effect. Taking away a company typed in the text brings back the company of the form. The control "without", which removes all left-out genres at once, goes. An old stored value of it is ignored.

**Fewer than five.** The list is short only when fewer than five films pass. The genre, era and series caps give way, in this order, until there are five picks or no film is left. The page says "Only 2 films here meet all your limits.", with the number of films in this same answer, and shows each condition as a one-tap removal without a number. On a later page the line says "2 more films meet all your limits." An empty list has the same offers, and its counts of today go (`src/server/limit-counts.ts`).

**Before the data is there.** Until the step `origin` has finished on this catalogue, a request with a country or a language shows no picks. The page says "Country and language data is not ready yet." and offers to take that condition away. This holds as long as one such condition is left. The public API gives no items and names the condition.

**Public API.** `understood` gains optional fields for the new conditions, for the words not used and for a condition that is not ready. The document, its frozen copy and the change note say so.

**What would prove it wrong.** A row of the parse table that is read otherwise. A pick that breaks an item. Films with at least one mapped code under 95% of the catalogue, for either column. U4 also reports how many films hold US and one more country, and how many of those have a non-English original language: these are the films that "not American" refuses and some people call foreign.

**Rejected.**
- *A language model reads the request.* Not allowed at request time, and its errors are not repeatable.
- *Fill up to five with films that break one limit, marked as such.* The person said no to them.
- *Only the first country.* The order of values on Wikidata has no meaning.
- *Language in place of nationality.* A French-language film can be Belgian or Canadian, and "not American" would refuse British films.

#### KTD2 (check first). "Less widely known" is a ceiling on public fame, chosen by the person

**Decision.** The measure is the stored `pop_pct`: the percentile of a film in this catalogue by the number of its links on Wikidata to Wikipedia and its sister projects (CC0). "Less widely known" is one item of KTD1: it admits films with `pop_pct` at or under .75. It also swaps the fame and novelty weights, as the typed words "hidden gem" do today. Typed words and the button take one path.

- The control is in "Change limits": "Any film" or "Less widely known". It is a new field `familiarity` of the app's request.
- The bound never moves by itself. A short list follows KTD1, and one of the removals is "Include better-known films".
- A profile with 20 or more rated films gets a text button under the list: "Know these already? Show less widely known films." It changes nothing until it is tapped.
- A film the person rated or marked as seen is left out by that mark, as today. The mark is the direct evidence; the percentile is not.
- A film of the fresh lane fails the bound, always. Its count of links is still growing, so a low value does not mean unknown.

**Claim.** No pick is over the stored value .75. That is about the best-known quarter, not exactly: ties share one rank, and a film added later does not move the stored ranks of the others. The label does not claim that a film is new to a person. The value was chosen after the ten known films of the test were seen, so they are its reason and no proof of it.

**What would prove it wrong.** U4 reports, from the stored values and before any pick: the share of films over .75, the size of the largest tie at .75, the number of links at the bound, and the `pop_pct` of The Butcher, Deep Red and The Guilty. The links at the bound must be under 37, the fewest language editions among the ten known films. If they are not, the ceiling does not serve the case it was made for: stop and report.

**Rejected.**
- *The weight swap alone.* It moves a score by at most .15 and leaves famous films in the list.
- *A bound from the person's own rated films, or a shift that grows with their number.* The first would hardly bind; nobody can see the second.
- *A second, wider bound when few films pass.* It lets the best-known films back in without the person's tap.
- *TMDB popularity, page views.* The first is display-only by licence. Only fresh films have the second.

#### KTD3. The list mark and the rating are two marks

The latest row decides, with one change: when it is a `watchlist` row, the latest row under it that is not `watchlist` still counts if it is a rating or the kind `watched` of KTD4. The film is then on the list and keeps that mark. The rating gives the taste weight and the exclusion. A rating made after a list mark still ends the list mark, as today: the person has watched the film. A film saved after "Hide" is only on the list, as today.

"Seen it" on a film that already has a rating or the mark `watched`, by the helper below, writes nothing: it opens the ratings with the present one selected. The server holds this rule in the write itself, so no `watched` row can ever cover a rating or a list mark of a rated film. Closing the ratings writes nothing.

One helper gives both marks, and every reader uses it: `titleStates`, `profileLists`, `buildProfile`, `src/server/stats.ts`, `src/server/profile.ts`, `src/server/themes.ts`, `src/server/admin/profiles.ts`. A save answers with the id of its row, and Undo deletes that row of that profile, not all rows of a kind. Taking a film out of History keeps its meaning and deletes all its ratings.

Rejected: a separate watchlist table. It needs a data migration, and the log already holds both facts.

#### KTD4. "Seen" without an opinion is its own kind

A new reaction kind `watched`. It is in History, it excludes the film, its taste weight is 0, and it is not a rating, so it does not count in "films rated". The stored kind `seen` cannot be used: it already means "It was OK". "Seen it" on a film with no rating and no such mark saves `watched` at once and then offers the three opinions (KTD3 has the other case). A rating replaces it, and the undo of that rating returns to it. "Not seen" shows for a film marked this way too, and deletes the mark together with any rating. The check constraint of `reaction` changes in one migration.

Rejected: a flag on `seen`. Every reader that treats `seen` as "OK" would be wrong until found.

#### KTD5. "Show my picks" asks for picks by taste

A new kind of request in the session, `taste`, with no mood, text or seed. The server already answers it. The title of the list says that the five come from the answers and ratings. With an earlier request in this visit, the button asks for the taste list too, so its result is always the same kind. With no rating and no answer it opens Tonight as today.

#### KTD6. A seed prefers films that share half of its genres

Let S be the genres of the seed without `drama`, unless drama is its only genre, and C the genres of a film. `keep = |S ∩ C| / |S|`. Drama is left out because it is on most films and separates nothing.

1. The places go first to films with `keep` of .5 or more: from the closest hundredth of the catalogue (p99) and, when that is not enough, from the closest tenth (p90). The selection among them is the one of today.
2. Only when these films leave places empty under the caps, the other neighbours fill them, in the neighbourhoods of today, by score.

A pick with `keep` under .5 stands after all picks with .5 or more, and shows only when these cannot fill the list. Only this preference widens. A hard condition, the age rule and the films already shown never do. A modifier such as "lighter" is a filter of today and applies to both groups. A seed with no genre has the list of today.

The overlap can lose a genre that makes the film what it is: a film can share half of the genres of a comic mystery and be neither comic nor a mystery. So the promise is only R15.

Rejected: a genre term in the score (no exact promise can be checked); all genres must match (Knives Out has five, and few films share them); a new embedding (much larger, and it changes every frozen list).

#### KTD7. The lead is chosen first, then four of five from the eras

It acts where the eras and the intensity act today: a request with a mood or nothing, and no topic. It runs only for a person with chosen eras or with "some tension". The set is the 90 best films with their ties: by the fit to the mood, as the second set of `moodFitSets` forms it; without a mood, by score. "Calm" is an intensity of .5 or less, and it counts only with "some tension". "Best" is the highest score.

1. **Lead.** The best film of the first group that has one:
   1. calm and in a chosen era;
   2. calm;
   3. in a chosen era;
   4. any, which is the lead of today.

   A person without chosen eras has only groups 2 and 4. A person without "some tension" has only groups 3 and 4.
2. **Eras.** The other places are filled so that at least four of the five are in a chosen era, under the caps. The lead counts among the four when it is in one. A choice that gets stuck under the caps goes back a step, so four are found whenever the set holds four beside this lead. If it holds fewer, all of them are used, and the selection of today fills the rest.

The ceiling of "some tension" stays .75, by the recorded rule of the plan "About you". Its words change to "Some tension, nothing extreme", so the choice says what it holds.

A film that was shown and not answered may come back for the same mood. It was not refused, and "Show five more" gives others.

Rejected: a higher era weight. It fades with the number of ratings, and a weight gives no promise that can be checked.

#### KTD9. Registered checks

This section is the registration. It is written before any run of PR B. No row, list or bound changes after a run. A part that fails leaves the pull request, from the engine to the button and the texts; it is not tuned. All runs use a restored copy of a catalogue backup, never the live folder.

**1a. Guard: nothing else moves.** A request is *touched* when at least one of these holds:

- its text sets an item of KTD1, except one time limit with an inclusive word or the word "short", or one left-out genre that no other word of the text asks for;
- it leaves out a genre (see Deviations, unit D2);
- its form asks for "Less widely known", or says "With kids" while the text names another company;
- it has a seed with at least one genre;
- it has a mood or nothing and no topic, and its profile has chosen eras or "some tension";
- fewer than five films pass its limits.

Every other request gives byte-identical picks. By this rule the touched golden queries are q28 ("under"), q35 (less widely known) and the 17 with a seed: q37 to q42, r04, r05, r06, r08 to r15. The other 73 lists of the frozen arm E, their top 20 with scores, and the 12 moods with kids stay identical. The guard takes the list of the 19 from a committed file and fails on any other difference.

The frozen arm asks for 10 and 20 films, and the app and the public API ask for five. So U4 records the same 92 queries and the 12 moods with kids once more at k = 5, in order and with scores, from the engine before U5, on the catalogue of arm E (`eval/usability/k5.json`). The guard compares these lists too, by the same rule.

**1b. The existing gate.** `npx tsx src/eval/gate.ts` passes with its thresholds, its checks and its labels as they are now; A17 stays at three of five. One expected value changes by rule: q28, "under 100 minutes", reads 99 instead of 100 (R12). The frozen parse stays as it is; `X7_ALLOWED` names q28 with this one field, and a test of its own asserts 100 to 99. No label is written, so a new pick of the 8 touched main queries can be unlabelled. The gate then counts it as a miss and allows 24 of 240. If that fails the gate, the part that causes it is removed.

**1c. Registered tables.** The parse table T, the negative list N and the scenario rows below. U4 copies them into `eval/usability/`, one row per line.

T holds every expected field of the reading: items, genres asked for (either one passes), release window, seed, company, pace and the words not used. The genre "action" ranks and limits nothing.

| T | Text | Read as |
|---|---|---|
| c01 | Like The Conversation (1974), but not American. Under 100 minutes. | seed; not US; at most 99 |
| c02 | A quiet Japanese thriller with no dialogue, under 90 minutes. No horror. | JP; thriller; at most 89; no horror; slow pace; "no dialogue" not used |
| c03 | recent sci-fi thriller on Netflix (form: couple, up to 120 minutes) | no country; science fiction or thriller; recent; at most 120; couple; Netflix not used |
| c04 | a new French comedy | FR; comedy; recent |
| c05 | recent Korean thriller | KR; thriller; recent |
| c06 | films from Japan | JP |
| c07 | Italian horror from the 1970s | IT; horror; 1970 to 1979 |
| c08 | a British crime film, less than 120 minutes | GB; crime; at most 119 |
| c09 | a Scandinavian drama | DK, NO or SE; drama |
| c10 | Nordic thriller, no American films | DK, FI, IS, NO or SE; thriller; not US |
| c11 | non-American action movie | not US; action ranks only |
| c12 | a comedy not from the US | not US; comedy |
| c13 | a film in Spanish | language es |
| c14 | French-language drama | language fr; drama |
| c15 | a romance, not in English | romance; not language en |
| c16 | a Soviet science fiction film | Soviet Union; science fiction |
| c17 | German thriller under 100 minutes, not a war film | DE and former states; thriller; at most 99; no war |
| c18 | an Indian musical | IN; musical |
| c19 | a Danish or Swedish comedy | DK or SE; comedy |
| c20 | a hidden gem from Iran | IR; less widely known |
| c21 | Polish drama up to 90 minutes | PL; drama; at most 90 |
| c22 | a Mexican horror movie, at most 100 minutes | MX; horror; at most 100 |
| c23 | Australian adventure under 80 minutes | AU; adventure; at most 79 |
| c24 | Icelandic comedy under 80 minutes, no drama | IS; comedy; at most 79; no drama |
| c25 | British but not too slow | GB; "not too slow" not used |
| c26 | a funny film, not a comedy | no comedy; no genre asked |
| c27 | something like Parasite (2019) but not Korean | seed; not KR |
| c28 | a Danish film under 1.67 hours | DK; at most 100 |
| c29 | a comedy, under 120 minutes, under 90 minutes | comedy; two limits, 119 and 89 |
| c30 | a drama, at most 2.05 hours | drama; at most 123 |
| c31 | a thriller, not French-language | thriller; language not fr |
| c32 | an adventure, no westerns, no musicals | adventure; two items, no western and no musical |
| c33 | a Japanese film for date night (form: with kids) | JP; with kids |
| c34 | a hidden gem, not American | less widely known; not US |
| c35 | like Arrival but newer, under two hours | seed, newer; at most 119 |
| c36 | A drama, no films from Japan. | not JP; drama |
| c37 | A film about American music, not American. | not US, and no country asked for; the genre music as today; the first "American" not used |
| c38 | A film about an obscure family of painters for date night. (form: couple) | couple, not with kids; no bound on fame |
| c39 | A film in French, not Italian. | language_in fr; country_out IT |
| c40 | No westerns, musicals or horror. | no horror; no music; no western |
| c41 | A not too scary Japanese thriller. | country_in JP; no horror; asks for thriller |
| c42 | A drama, no shorter than two hours. | asks for drama; "no shorter than two hours" is named as not used |
| c43 | A comedy, nothing under 90 minutes. | asks for comedy; "nothing under 90 minutes" is named as not used |
| c44 | A drama, not short. | asks for drama; "not short" is named as not used |
| c45 | A comedy, nothing over 1h 30m. | max 90 min; asks for comedy |
| c46 | A thriller, 100 minutes or less. | max 100 min; asks for thriller |
| c47 | A comedy, minimum 90 minutes. | asks for comedy; "minimum 90 minutes" is named as not used |
| c48 | No American films or British films. | country_out GB/US |
| c49 | French films or Italian films. | country_in FR/IT |
| c50 | A film from Japan or a Korean film. | country_in JP/KR |
| c51 | I don't want a western or a musical. | no music; no western |
| c52 | Anything but horror. | no horror |
| c53 | Neither a western nor a war film. | no war; no western |
| c54 | No horror, a comedy. | no horror; asks for comedy |
| c55 | Avoid obscure films. | "Avoid obscure" is named as not used |
| c56 | A drama, not for kids. | asks for drama; "not for kids" is named as not used |
| c57 | A drama, not from the 1970s. | asks for drama; "not from the 1970s" is named as not used |
| c58 | No American horror or westerns. | country_out US; no western |
| c59 | A US comedy. | country_in US; asks for comedy |
| c60 | Short, max 3 hours. | max 180 min; max 100 min |
| c61 | A comedy, nothing like Parasite (2019). | asks for comedy; "nothing like Parasite (2019)" is named as not used; no seed |
| c62 | A newer comedy. | asks for comedy; "newer" sets nothing (d4) |
| c63 | A comedy for the kids. Form: with kids. | asks for comedy; with kids, as two items (h12) |
| c64 | Something not scary from Japan. | country_in JP; no horror |
| c65 | A drama, nothing that's under two hours. | asks for drama; "nothing that's under two hours" is named as not used |
| c66 | No horror or psychological thrillers. | no horror; "psychological thrillers" is named as not used |
| c67 | I'm not in the mood for horror. | no horror |
| c68 | A thriller, but not by Alfred Hitchcock. | asks for thriller; "not by Alfred Hitchcock" is named as not used; no person |
| c69 | Like Arrival but shorter. | seed Arrival, shorter (h13) |
| c70 | Something not scary under 90 minutes. | no horror; max 89 min |
| c71 | A comedy no longer than 90 minutes from Japan. | country_in JP; asks for comedy; max 90 min |
| c72 | No non-American films. | "No non-American films" is named as not used |
| c73 | I don't want a film without horror. | "don't want a film without horror" is named as not used |
| c74 | No horror and a comedy. | no horror; "a comedy" is named as not used |
| c75 | A thriller from Japan, not animated, under 90 minutes | JP; thriller; no animation; at most 89 |
| c76 | No romance, just a comedy | comedy; no romance |
| c77 | A comedy, no horror | comedy; no horror |
| c78 | A drama, no comedy | drama; no comedy |
| c79 | A drama, no romance, under 100 minutes | drama; no romance; at most 99 |
| c80 | A science fiction film, not animated | science fiction; no animation |
| c81 | A superhero film, not animated | no animation |
| c82 | A comedy about vampires, no horror | comedy; no horror |

Set N, each with no country and no language as a limit. Outside a title the word is named as not used: "a drama about a French teacher"; "French New Wave films"; "Spanish Civil War drama"; "Russian spy thriller"; "The Italian Job"; "An American Werewolf in London"; "like The French Connection"; "a film about the American Dream"; "American football comedy"; "a thriller set in Japan"; "The English Patient"; "a road movie across America"; "Greek mythology adventure"; "Dutch angle noir"; "an Irish immigrant story"; "Chinese food comedy"; "a comedy about a man who dreams in French"; "English thriller".

Scenario rows. "Pass" means: meets every item, the age rule and the limits of today, and was not shown or marked before.

| Row | Setting | Exact property |
|---|---|---|
| h1 | 0, 1, 4 and 6 films pass; the 6 are of one series | 0, 1, 4 and 5 cards; the line gives the number of cards when it is under five |
| h2 | c10; take away "no American films" | the Nordic item still holds, on the next page too; a thriller of a Nordic country and the US that shows on neither page before shows on one of them after |
| h3 | c32 on nine ordinary adventures, one western adventure and one musical adventure; take away "no westerns" | pages of five and five; the western is on one of them, the musical on none |
| h4 | c29; take away 89, then 119 | the limit is 119, then none |
| h5 | form 90 minutes, no text; take the limit away | the form field is empty and the request has no limit |
| h6 | form 120 minutes and "under 100 minutes"; take away the typed limit, then the other | 99, then 120, then none |
| h7 | c33 in the app and in the public API | with kids in both; every pick is allowed with kids |
| h8 | the optional parser misses "hidden gem", or adds it, a country or a company; or it answers c02 without the genre, and c07 without the dates | the items, "with kids", the genre asked for and the release window are those of the grammar, as in the public API; a Japanese comedy of 80 minutes never passes c02 |
| h9 | the step `origin` is not done; c10; take away one item, then the other | no picks, no picks, then picks |
| h10 | a film with US and FR | passes "French", fails "not American" |
| h11 | a film with no country, no language, no runtime or no `pop_pct` | fails the item, in and out, in both filters |
| h12 | c63, and the same with the form at no company | the typed "for the kids" and the form's "With kids" are two items; taking the typed one away leaves the form's, taking the form's away leaves the typed one, and no single tap clears both |
| h13 | c69; a limit of the form above and below the limit of the seed | the closed row of limits says the smaller of the two, never "Any length" |
| f1 | the bound, at `pop_pct` .75 and .7501, and a fresh film | in, out, out; the button and the typed words give the same list |
| f2 | "Make me think", Solo, up to 100 minutes, less widely known. The first 32 films that this request gives, page after page, are then marked: rated and seen in turn | none of the 32 is on the first two pages; every pick is at or under .75 |
| f3 | 19 and 20 rated films | no button under the list, then the button; no change before the tap |
| e1 | the set has a calm film in an era | it leads; at least four of five in the eras |
| e2 | calm films only outside the eras, four others in them | the best calm film leads; the other four are in the eras |
| e3 | no calm film; five films in the eras at .75 and a better one outside at .75 | the best film in the eras leads |
| e4 | no calm film and none in the eras | the list of today |
| e5 | only eras are answered; only "some tension" is answered | groups 3 and 4; groups 2 and 4 |
| e6 | 0 to 3 films in the eras that keep the caps beside the lead | all of them are used, the list has five |
| e7 | 200 invented sets with caps | the lead and the number in the eras equal those of a full search that does not use the engine code |
| g1 | five or more films with `keep` of .5 fit under the caps | every pick has `keep` of .5 or more |
| g2 | three such films | they stand first; the other two come from the other neighbours |
| g3 | a seed with drama only, with no genre, with five genres that are not drama | S is drama; the list of today; three shared genres are enough, two are not |
| g4 | "hidden gems like X, not American" with fewer than five such films | the list widens in genre only: every pick is at or under .75, not US, and none repeats on the second page |
| g5 | five films from the closest hundredth with `keep` of 1 fit under the caps, and a film with a higher score and `keep` of 1 is only in the closest tenth; then the same with four near films | the five near films, without the other; then the four near films and the other |
| g6 | a seed with drama, crime, mystery, thriller and romance, and a film that shares only crime and mystery | S has four genres, `keep` is .5, and the film is in the first group |
| d1 | a film with two original languages, recorded in both orders | the stored set holds both, whichever comes first, in the data step and in every import; "not in English" refuses it when one is English |
| d2 | c27 for a viewer of 12; the named film is rated 17 and no other film passes | no cards, the text counts as not read, and neither the title nor the id of that film is anywhere in the answer |
| d3 | c61 for a viewer of 12, with a dated, a lower-case and a capitalised title in the refusal | cards as for "a comedy"; neither the title nor the id of a film the age rule refuses is anywhere in the answer; an adult reads the phrase as typed |
| d4 | c62; and every fixed text of the interface | no hint, example or placeholder names a film |
| d5 | check 1d on an answer path that does not pass the viewer on | the check fails |
| d6 | a film without the genre animation, romance, horror or comedy, whose class, compound genre or article names it; a request, or "About you", leaves that genre out | the film is in no list, in both filters; a request that asks for the genre does not get it for that; ranking genres, text and hash are those of before |
| h14 | c76 with "on Netflix" and with a phrase that was left out; fewer than five films pass; then no more films | the line does not say "all your limits"; it names only the limits that were applied. With every word used the line is the one of before |

**1d. No pick breaks a condition.** The request set Q, for the first and the second five:

- every row of T;
- every country and every language that the grammar can name, once in ("a Danish film", "a film in Danish") and once out;
- the 12 moods with "Less widely known", alone and with 100 minutes;
- the 17 golden seeds with the text "a hidden gem, not American";
- the rows of T again with the form at "With kids", and again for a viewer of 12.

The requests go through `answerRequest`, the path of the app, with a test profile that carries the age, so a viewer who is not passed on fails the check (d5). A separate query on the stored facts, which does not use the filter code, checks each pick against every item. A genre left out is checked against the ranking genres and the wider kinds. The result is 0 broken items and 0 films that the age rule refuses. The number of cards is the smaller of five and the films that pass, by the same query. The file of the run lists the number of requests and the number of short lists.

When the age rule refuses the film a text or a form names as a seed, the whole request is refused. The check then asserts three things: no cards, a reading marked as not read, and an answer in which neither the title nor the id of that film stands (d2). The stored facts themselves are checked by d1, because a query on facts that lost a value agrees with a pick that is wrong.

When a text only rules such a film out ("nothing like X"), the request is answered, and the check asserts that neither its title nor its id stands in the answer (d3).

**Which rows need which part.** Three parts of PR B can be removed under 1b. This table is fixed now, so that a removal changes no row by judgement.

| Part | Removed with it | Rows that leave | Rows that stay, and what they still check |
|---|---|---|---|
| fame (KTD2) | the field, the button, the ceiling | f1 to f3; the 24 form cases of 1d | c20, c34, g4, h8 and the 17 seeds of 1d: every item except the bound, so c20 still checks Iran. q35 is no longer touched and equals arm E |
| eras (KTD7) | the lead and the four of five | e1 to e7 | all others |
| seeds (KTD6) | the genre overlap | g1 to g6 | the 17 seeds and c01, c27, c35 of 1d: every item. The 17 golden seeds are no longer touched and equal arm E |

The hard conditions (KTD1) cannot be removed: without them there is no PR B. The result file keeps the failed verdict of a removed part, with its numbers, beside the run of what is left.

#### KTD10. Provider data is part of the TMDB display layer

TMDB offers watch providers with data from JustWatch. Its terms require the credit "JustWatch"; without it access can be revoked. It gives no direct link to a service, only a TMDB page per country.

- **Fetched by the enrich job**, in the same request per film as the poster. Never when a person opens a film: that would tell TMDB what this person looks at.
- **Stored** in the display-only table family, per film: for each country the names under stream, rent and buy, the TMDB page link and the day. No service logos, because they are trademarks and pictures.
- **Renewed** by the same job, started from Admin, as the poster data is today. The Admin page says when the watch data was last fetched and when it stops showing.
- **Shown** only when the day is at most 30 days ago. Services change each month, so an older answer is a wrong answer. The panel says "Checked on 3 January".
- **Region:** a choice at the place itself. It is kept in the browser's local storage, not in the profile. It goes only to the person's own server. The app does not guess it from the language or the address.
- **Credit:** "Watch data by JustWatch, through TMDB", with the link to the TMDB page of that film and country.
- **Off** without a token, with the display switch off, and in the public API, always.

Rejected: a live request per view (privacy, and a wait); a link to a search page of each service (a guess that looks like a fact); data from the open catalogue (no source states current availability).

#### KTD11. A filter by service breaks the ban, so there is none

A filter by service chooses which films are shown. That is ranking by provider data, which the project's rule and the plan "New releases" forbid, and an answer would be wrong for each film whose data is old. This holds for picks and for New releases. The filter "At home" on New releases is different: it uses the release channels that the app already stores from Wikidata and Wikipedia.

When a person types a service name, the line above the cards says that it is not used as a limit. With the layer on it adds that each film's panel shows where it streams.

### Order

- PR A waits for nothing.
- PR B waits for the merge of PR A, because both change the cards and the schema.
- PR C waits for the merge of PR B: the line above the cards comes from U5, and both change the schema.
- Migrations are numbered in this order. One pull request at a time changes the schema.

---

## Implementation Units

| Unit | Title | PR | Waits on |
|---|---|---|---|
| U1 | Two marks per film, and an Undo that takes back one row | A | none |
| U2 | Seen without an opinion, and the year in History | A | U1 |
| U3 | Small words and dead ends | A | U2 |
| U4 | Country and language in the catalogue, and the check tool | B | PR A merged |
| U5 | Hard conditions and the honest short list, in two dispatches (U5a, U5b) | B | U4 |
| U6 | Eras, the lead and seeds | B | U5 |
| U7 | Run the registered checks and close PR B | B | U6 |
| U8 | Watch providers in the TMDB layer | C | PR B merged |
| U9 | The place, the region and "At home" | C | U8 |

Every unit ends with a commit and `PASS` from `bash scripts/gate.sh`.

### Pull request A. Defects and small words

### U1. Two marks per film, and an Undo that takes back one row

- **Goal:** saving a film never hides or deletes a rating.
- **Requirements:** R1, R2. AE1, AE2.
- **Files:** `src/server/reactions.ts`, `src/server/build-profile.ts`, `src/server/profile.ts`, `src/server/stats.ts`, `src/server/themes.ts`, `src/server/admin/profiles.ts`, `src/server/api.ts`, `src/components/SearchResults.tsx`, `src/components/ProfileLists.tsx`, `src/components/useRatings.ts`, `src/components/useRowChanges.tsx`, `src/components/feedback-client.ts`, `src/components/PickList.tsx`, `src/components/ReleaseRow.tsx`; tests beside them; `e2e/search.spec.ts`, `e2e/lists.spec.ts`. The first commit adds this plan to `.docs/plans/`.
- **Approach:** KTD3. Write the helper first and move each reader to it. The SQL readers get one shared fragment. Remove the client workaround `hideRating`. Every change of a mark carries the id of its tap. An Undo names that tap, and the server takes back exactly the rows the tap wrote and deleted, for the same profile only. Every Undo of a mark uses it: rating, save, "Seen it", "Not this" and "Hide".
- **Test scenarios:**
  - Love then save: on the list, rated, taste weight 1.
  - Dislike then save: still left out of the picks.
  - Save then rate: off the list, rated.
  - Rate, save, undo the save: rated, not on the list.
  - Save, rate, undo the rating: on the list, with the older rating under it.
  - Rate, save, reload, open the ratings of the saved film and close them: both marks, the weight and the exclusion stay, and the present rating is selected.
  - Undo with the row id of another profile: nothing is deleted.
  - Stats, Admin and History give the same number of rated films for a profile with all these cases.
- **Verification:** the guard for arm E with `--checksum-apart` reports identical ranked items. AE1 passes in the browser after a reload.
- **Acceptance:** all scenarios pass; 0 changed ranked items.
- **For the next unit:** the name of the helper and of the SQL fragment, in the commit message.

### U2. Seen without an opinion, and the year in History

- **Goal:** "Seen it" is a complete action, and two films with one title can be told apart.
- **Requirements:** R3, R4. AE3.
- **Files:** `src/db/schema.ts`, a new migration in `drizzle/`, `src/server/reactions.ts`, `src/server/build-profile.ts`, `src/server/rating.ts`, `src/server/recommend-service.ts` (`changedBody`), `src/server/stats.ts`, `src/components/feedback-client.ts`, `src/components/PickList.tsx`, `src/components/FilmCard.tsx`, `src/components/RatingChoice.tsx`, `src/components/ProfileLists.tsx`, `src/components/SearchResults.tsx`, `src/i18n/en.ts`; `e2e/seen.spec.ts`.
- **Approach:** KTD4. Use `titleAndYear` in History. The undo of "Seen it" is the one of U1. The announcement for screen readers says "Marked as seen. Rate it if you like."
- **Test scenarios:** "Seen it" and close: in History as "Seen", out of the picks, "films rated" unchanged. Then "Loved it": weight 1. Undo of the rating returns to "Seen". "Not seen" on a film with the mark only, and on a rated film: out of History, and in the picks again. "Seen it", then save: on the list, and still out of the picks. "Seen it" and close on a film that is rated and saved, and on one marked `watched` and saved: no row is written, also when the request is sent to the server directly. The migration runs on a folder with old rows and changes none. A restored older backup opens. Two films called The Guilty show 2018 and 2021.
- **Verification:** the guard as in U1.
- **Acceptance:** AE3 passes; 0 changed ranked items; the target size of the buttons stays as `e2e/tap-targets.spec.ts` asks.
- **For the next unit:** nothing.

### U3. Small words and dead ends

- **Goal:** no action of the first visit ends without an answer.
- **Requirements:** R5 to R9. AE7.
- **Files:** `src/components/Onboarding.tsx`, `Tonight.tsx`, `tonight-session.ts`, `PickList.tsx`, `SearchResults.tsx`, `FilmSearch.tsx`, `AboutYou.tsx` in `src/components/`; `src/server/search.ts`, `src/server/parse-text.ts` (the seed title only), `src/i18n/en.ts`; `e2e/onboarding.spec.ts`, `e2e/search.spec.ts`.
- **Approach:**
  - KTD5 for "Show my picks".
  - A title query that ends in a year of four digits, with or without brackets, is compared as title plus year. A title that itself ends in a number ("Blade Runner 2049", "1917") is tried whole first. The rule lives in one function for Search, Taste and the seed.
  - A short query shows "Type a title or a name, at least two letters." and keeps the focus in the field.
  - The comparison line shows only for a request that was on the screen in this visit and changed by one film or more.
  - The closed row in Taste reads "More questions: eras, intensity, films you love" and stands above Continue.
- **Test scenarios:** "The Conversation (1974)" gives an exact match with no denial, in Search and in Taste. "Blade Runner 2049", "1917" and "2001: A Space Odyssey" are still found first. Year with no film of that title: the closest titles, as today. Find with nothing, one letter, and spaces. "Show my picks" after one rating, after answers only, and after nothing. The comparison line after a first request, a repeated one with no change, and one with two changes.
- **Verification:** the guard as in U1. The frozen parses of check X7 are unchanged. Layout shift stays 0 on the pages the specs measure.
- **Acceptance:** AE7 passes; every scenario passes; 0 changed parses; 0 changed ranked items. `bash scripts/gate.sh --full` prints `PASS` once for the pull request.
- **For the next unit:** PR A is reviewed and open.

### Pull request B. The algorithm

### U4. Country and language in the catalogue, and the check tool

- **Goal:** the facts exist for every film, and the checks exist before the behaviour does.
- **Requirements:** R10, R14 (the data for them).
- **Files:** `src/db/schema.ts` and a migration; `src/data/wikidata/ingest.ts` (`detailRows`, `upsertFilms`), new `origin.ts` beside it with tests; `src/data/setup.ts`; `src/data/releases/places.ts` (reuse its country names); `src/db/load-fixture.ts`, `fixtures/catalog/films.jsonl`; `src/data/catalog-report.ts`; new `src/eval/usability.ts` with tests; new `eval/usability/` (T, N, the scenario rows, the 19 touched queries, the lists at k = 5); `package.json` (one script).
- **Approach:** KTD1, Data. The model of the step is `src/data/wikidata/alt-titles.ts`: null means to do, groups of 300, one transaction per group, resumable; it runs last in `npm run setup` and alone with `--only origin`. The tool `src/eval/usability.ts` has two commands. The guard compares with arm E and permits a difference only for the 19 queries of the committed file, the top 20 per query included. The check runs set Q (1d) through the shared core. The lists at k = 5 are recorded before U5 starts. Each row names the part it needs, and `--without <part>` applies the table of KTD9. Rehearse both on invented data (lesson `rehearse-a-single-run-on-invented-data`).
- **Test scenarios:** a film with three countries; a former country; a value with no code is kept and counted; a film with no value gets an empty array and is not asked again; a stopped run goes on. Each import path (setup, `catalog:add`, fresh, Admin, refresh) stores both columns. The guard fails on a changed list outside the 19 and on a changed top 20. The check finds one broken pick, one list that is too short and one answer that names a refused seed (d2) in invented data. Both orders of a pair of languages (d1), in the data step and in the import.
- **Verification:** run the step on the restored copy, then the guard: 0 differences, the 19 included.
- **Acceptance:** at least 95% of the films have a mapped code, each for country and language; no film is null after the step; the links at .75 are under 37; text hashes and embeddings are unchanged. The report prints the numbers that KTD1 and KTD2 name, the films with no value, and each unmapped value.
- **For the next unit:** the coverage numbers, and how to restore the evaluation catalogue.

### U5. Hard conditions and the honest short list

- **Goal:** no pick breaks a condition that the person set.
- **Requirements:** R10 to R14, R23. AE4, AE5, AE6.
- **Files:** `src/server/parse-text.ts`, `request-parts.ts`, `recommend-core.ts`, `recommend-service.ts`, `candidates.ts`, `limit-counts.ts` (removed) in `src/server/`; `src/engine/filters.ts`, `types.ts`, `recommend.ts` and `mmr.ts` (the caps); `UnderstoodChips.tsx`, `NothingFits.tsx`, `PickList.tsx`, `Tonight.tsx`, `TonightFilters.tsx`, `tonight-session.ts` in `src/components/`; `src/i18n/en.ts`; `src/server/public/schemas.ts`, `src/server/public/recommend.ts`, `docs/openapi/public-v1.json` and its frozen copy `src/server/public/__tests__/public-v1.frozen.json`; `src/eval/text.ts` (`X7_ALLOWED`); README where the text request is described.
- **Approach:** KTD1 and KTD2. One function reads the items; `parseText` uses it, and the core uses it again over the answer of the optional parser. Two dispatches:
  - **U5a:** the grammar, the shared core for the app and the public API, both filters with the bound for the typed words, T, N, h7 to h11, f1 without the button, and 1d without the 24 form cases and without the number of cards.
  - **U5b:** the short list, one removal per condition without a number, the "Less widely known" control, h1 to h6, f1 to f3, the browser specs, and all of 1d.

  The guard runs in both. The bound is in both filters, because the SQL one acts before the first 200 films are taken. The line of words not used moves from below the cards to above them, in its present style.
- **Test scenarios:** T and N, every field; h1 to h11; f1 to f3. The assertions of today that read a strict limit as inclusive change with the rule: "under two hours" in `request-parts.test.ts` and "under 2 hours" in `api.test.ts` become 119, "under 90" and "under 100" become 89 and 99. The inclusive ones stay ("up to 90", "at most 100"). The rows of `eval/text/phrases.jsonl` stay true. "About 2 hours" and "not Hollywood" are named.
- **Verification:** the guard; the check of set Q; `npx tsx src/eval/gate.ts` on the restored copy.
- **Acceptance:** 38 of 38 rows of T and 18 of 18 of N; every h and f row holds; 0 broken items in Q; only q28 and q35 differ from arm E; the one changed frozen parse is q28.
- **For the next unit:** the commit where only the hard conditions are in.

### U6. Eras, the lead and seeds

- **Goal:** the eras, the intensity and the seed have an effect that can be checked.
- **Requirements:** R15 to R17, R23.
- **Files:** `src/engine/mmr.ts`, `recommend.ts`, `about.ts` with tests; `src/server/recommend-service.ts` if the eras reach the engine there; `src/i18n/en.ts` (the words of "some tension").
- **Approach:** KTD7, then KTD6, one commit each, so that a part that fails the gate can be taken out alone. The rule of KTD7 replaces `keepStatedEras`. The taste pick keeps its place but never replaces the lead or breaks the four. The public "similar" answer uses the same seed rule.
- **Test scenarios:** e1 to e7; g1 to g6. "Less widely known" together with a stated profile: the bound, the lead and the eras all hold. With kids, a list that is filled from close moods keeps its order of today. The second five follows the same rules and shares no film.
- **Verification:** after each commit the guard and `npx tsx src/eval/gate.ts` on the restored copy.
- **Acceptance:** every e and g row holds; only the 19 registered queries differ from arm E; the gate passes, or the failing part is reverted and named.
- **For the next unit:** which of the two parts stayed.

### U7. Run the registered checks and close PR B

- **Goal:** one run of all checks on the final code, with a record.
- **Requirements:** R10 to R17, by KTD9.
- **Files:** `eval/usability/result.json`; `src/engine/weights.ts` (the engine version); `README.md`, `docs/`; this plan (a section "Result").
- **Approach:** set the new engine version. Run 1a to 1d once, from one commit on one catalogue, and write the numbers, the commit and the hash of the catalogue into the result file. For the 19 touched queries it lists how many picks changed and how many have no label; these numbers decide nothing. A part that fails is removed by the table of KTD9, its verdict and numbers stay in the file, and all checks run again on what is left.
- **Test scenarios:** the app, the public API and the command line give the same picks for the same request, with the same k, day and age band, for the fields that all three have.
- **Verification:** 1a, 1b, 1c and 1d. `bash scripts/gate.sh --full` once.
- **Acceptance:** 1a: 0 differences outside the 19. 1b: passes. 1c: every row holds. 1d: 0 broken items. AE4 to AE6 pass in the browser.
- **For the next unit:** which parts shipped, and the new engine version.

### Pull request C. Where to watch

### U8. Watch providers in the TMDB layer

- **Goal:** the data is there, apart from everything that ranks.
- **Requirements:** R19, R21, R24.
- **Files:** `src/data/tmdb/client.ts`, `enrich.ts`, `purge.ts`; `src/db/schema.ts` and a migration (`tmdb_watch`, a display-only table); `src/server/admin/` (the day of the last fetch); new `src/server/watch.ts`; new route `src/app/api/v1/films/[id]/watch/route.ts`; `src/server/lookup-rule.ts` (use, not change); `eslint.config.mjs` (`TMDB_BAN`); the source checks in `src/data/tmdb/__tests__/enrich.test.ts`.
- **Approach:** KTD10. Use `append_to_response=watch/providers`, so one request per film stays one. At the client's 20 requests a second, a full run of 12,586 films takes about 11 minutes. A film is due when it has no row in `tmdb_watch` or a row over 25 days old. A film with no provider gets an empty row. A changed TMDB id or an age over 30 days deletes the row, as for the poster data. The poster keeps its own age rule. The purge removes this table too. The route takes a region, checks the age rule first, and answers with no-store. It logs neither the film nor the region. The lint scope and the source checks change in one commit (lesson `tmdb-display-only-licence`).
- **Test scenarios:** a film with stream, rent and buy; with none in this region; with an unknown region code (refused); data 30 and 31 days old; no token; the display switch off; a film the age rule refuses answers as an unknown film; an import of the watch module from `src/engine/`, `src/eval/` or `src/server/public/` fails lint; a full purge leaves no row.
- **Verification:** all tests use recorded answers. No test calls TMDB.
- **Acceptance:** without a token the job skips as today, and every answer of the app and the public API is byte-identical.
- **For the next unit:** the form of the answer.

### U9. The place, the region and "At home"

- **Goal:** a person decides without leaving to check three services.
- **Requirements:** R19 to R23. AE8.
- **Files:** `src/components/FilmDetail.tsx`, new `src/components/WhereToWatch.tsx`, `ReleaseList.tsx`, `UnderstoodChips.tsx`, `src/i18n/en.ts`, the About page texts, `README.md`, `NOTICE`; `e2e/new-releases.spec.ts` and a new spec with recorded answers.
- **Approach:** a section "Where to watch" in the panel, beside the TMDB rating, in the present type and spacing. First use: a labelled list of regions, no preselection. Later: the services, and "Change region". When the data is fresh and has no service for the region: "No service known in Canada. Checked on 3 January." For a film that was never fetched, or with data that is too old, the section does not show. On New releases, "At home" beside "In cinemas" keeps films with a stated streaming, TV or video channel, and says how many films state no channel.
- **Test scenarios:** first use, a stored region, blocked local storage (the choice holds for the page), region changed on one card and read by another. Keyboard and screen reader. The credit is there whenever a service name is. "At home" with 0 films, with both filters, and in the link. Layout shift 0 when the answer arrives.
- **Verification:** `bash scripts/gate.sh --full` once.
- **Acceptance:** AE8 passes; the credit line is in every state that shows a name; without a token no new text shows, except the filter "At home".
- **For the next unit:** none.

---

## Verification Contract

| Check | When | Proves |
|---|---|---|
| `bash scripts/gate.sh` prints `PASS` | end of each unit | types, lint, unit tests, secrets, personal data |
| `npx tsx src/eval/arms.ts --guard E --checksum-apart --dir <evaluation catalogue>` | U1, U2, U3 | PR A leaves the ranking byte-identical |
| the guard of `src/eval/usability.ts` | U4 to U7 | PR B changes only the 19 registered queries (1a) |
| `npx tsx src/eval/gate.ts` | U5, U6, U7 | the existing thresholds hold (1b) |
| the tests of the registered tables | U5, U6, U7 | each behaviour has its exact property (1c) |
| the check of `src/eval/usability.ts` | U5, U7 | no pick breaks a condition (1d) |
| `bash scripts/gate.sh --full` prints `PASS` | once per pull request | the browser specs too |

A failed check runs once more alone. After that it is reported.

## Definition of Done

- R1 to R17 and R19 to R24 hold, or the section "Result" names the part that failed its check and was removed.
- AE1 to AE8 pass in the full gate, except one whose part was removed. AE8 uses recorded answers.
- 1a to 1d have a number and a verdict in a committed file.
- Three pull requests are green and reviewed. Merging is the owner's step.
- No option or helper that does not ship is left in `src/engine/` or `src/server/`.
- README, NOTICE, the About page and the public API document say what the code does.
- No tracked file holds a secret, a personal name, a local path or a source of the usability test.
- The lessons that a unit corrected are in `.docs/solutions/`.

## Rollout and Rollback

One rollout per merged pull request.

1. Record the health answer and the engine version of the running server.
2. Stop the server with its own action. Copy the data folder, with its secret file, while the server is stopped.
3. Move the live folder to the new `main`. Run `npm ci` and `npm run build`.
4. PR B only: run the new data step `origin` on a second copy of the stopped folder, check the coverage of U4, then put that copy in place (lesson `rebuild-from-the-stopped-live-folder`).
5. Start the server. The migration runs at the start. Check the health answer, one mood request, one search and, for PR B, the request c01.
6. PR C with a token only: start the TMDB job from Admin.

**Rollback:** stop the server, return to the previous commit, put the copy of step 2 back, build, start. Marks made after the rollout are lost with it, so check step 5 at once. Without putting the copy back, the previous code still runs on the new folder: the new columns and the new table are not read. The exception is the kind `watched`, which the older code neither lists nor leaves out of the picks.

## Owner Steps

| Step | Needed for | Default without it |
|---|---|---|
| Merge each pull request | the next one | the next one waits |
| Put a TMDB token in the local environment file | provider names (R19) | the feature is off, and nothing else changes |
| With a token: start the TMDB job from Admin every four weeks (a row is due after 25 days and hidden after 30) | provider names that stay visible | the section stops showing 30 days after the last run |

## Risks and Decisions

| Risk or question | Decision |
|---|---|
| "Not American" refuses co-productions that people call foreign | Keep the strict rule. The person asked for a limit and can take it away. U4 reports the size. |
| The open facts can miss a co-producer or a second language | The promise is about the listed facts, and the texts say so. A film with no value fails. |
| The checks prove obedience, not better taste | The plan claims no better fit, and the section "Result" says so. |
| A closed grammar misses a phrase | A miss is named or ranks by meaning, as today. A false limit is worse, so the grammar prefers the miss. |
| Short lists look like a defect | The line and the removals stand where the missing cards would be. |
| New picks of the touched golden queries have no label, and the gate can fail | 1b states the allowance. The part is removed, and no label is added. |
| Provider data is wrong or old | 30 days, the day of the check, and the link to the source page. |
| TMDB or JustWatch terms change | The layer can be turned off with one switch, and the purge removes the data. U8 reads the terms again before it starts. |
| U5 is the largest unit | Two dispatches with a fixed split. A dispatch that ends early leaves a finished commit, and the next one goes on from it. |
| Does the public API get "less widely known" as a field? | No. Its typed words use the new bound. A field can follow when somebody asks. |

## Recheck of 2026-12-25

A first review gave 20 findings, each checked against the plan and the code before any result. All were confirmed, four of them in part (6, 11, 14, 15). Findings 1, 2, 3, 7, 8, 12 and 18 were about the judged evaluation or a second fame bound, which are cut. 4, 5, 13 and 16 are in KTD1, 6 and 15 in KTD1 and table T, 9 in KTD7, 10 and 11 in KTD2, 14 in KTD1 and U4, 17 in KTD6, 19 in KTD3 and KTD4, and 20 in KTD9 (1b).

## Second recheck of 2026-12-25

A second review found 11 of the 20 only partly closed (P, with the number above) and 21 new points (N). "Moot": the mechanism is cut.

| # | Finding | Verdict | Where |
|---|---|---|---|
| P3, P8, P12, P18 | Losing arms, tolerances, the changed A17, the sentence check | moot | KTD9, 1b; Scope out |
| P5 | Grouped limits; a change between page and tap | confirmed | KTD1, items; no counts |
| P6 | T omits the company of c03 and the pace of c02 | confirmed | T |
| P10 | .75 is not an exact quarter | confirmed | KTD2, Claim; U4 |
| P11 | The rated profile cannot find a failed exclusion | confirmed | f2, AE6 |
| P13 | The optional parser can change the fame bound | confirmed | KTD1, One reader; h8 |
| P14 | A lost second code is not counted | confirmed | KTD1, Data; U4 |
| P15 | "Not French-language" has no pattern; "Russian" includes Soviet | confirmed | KTD1, Reading; c31. The Russian group stays, and its chip says it |
| N1 | One tap removes two conditions | confirmed | KTD1, items; h2, h3 |
| N2 | A second time limit is lost; 2.05 hours reads 122 | confirmed | KTD1, Minutes; c29, c30, h4 |
| N3 | A typed company replaces "With kids" in the app | confirmed | KTD1, Choices that protect; h7 |
| N4 | A count can change before the tap | moot | no counts; the readiness rule stays (h9) |
| N5 | The optional parser can bypass the fame bound | confirmed | KTD1, One reader; h8 |
| N6, N7 | A cut arm or sentence is still checked | moot | KTD9 |
| N8 | The lead with no calm film | confirmed | KTD7, group 3; e3 |
| N9, N10, N12, N13, N14 | Shares, the frozen A17, tolerances, missing labels, the floor of the sentence check | moot | KTD9 |
| N11 | Tests and the public snapshot still expect the inclusive reading | confirmed | U5 |
| N15 | All rated films were over the ceiling | confirmed | f2, AE6 |
| N16 | Seeds together with the bound are not checked | confirmed | KTD6; g4; Q |
| N17 | `catalog:add` bypasses the data step | confirmed | KTD1, Data; U4 |
| N18 | Parity compares unlike requests | confirmed | U7 |
| N19 | Appending labels breaks the write-once rule | moot | no label is written |
| N20 | Removing a form limit does nothing | confirmed | KTD1, Removal; h5, h6 |
| N21 | Seven units leave no room for the judge | confirmed | four units, no judge |

## Third recheck of 2026-12-25

An independent review of PR B gave 11 more findings, before any run. Each has its registered row or check here and the unit that owns it. U4 checked 2, 4, 8, 10 and 11 against the code, and all five are confirmed. The owner of another finding may reject it only with a proof in the code.

| # | Case | Registered as | Unit |
|---|---|---|---|
| 1 | The optional parser answers c02 without the genre, and a Japanese comedy passes | KTD1, One reader; h8 | U5a |
| 2 | A refused seed gives no cards, but the answer still names it to a child | 1d; d2 | U4 |
| 3 | "A drama, no films from Japan." is read as films from Japan | KTD1, Reading; c36 | U5a |
| 4 | The data step keeps only the first of two original languages, and the check agrees | 1d; d1 | U4 |
| 5 | "A film about American music, not American." asks for US and not US at once | KTD1, Reading; c37 | U5a |
| 6 | "An obscure family of painters" is read as with kids and less widely known | KTD1, Reading; c38 | U5a |
| 7 | A removal that does nothing passes, because the check looks only at the ban that stays | h2, h3 | U5b |
| 8 | A change of the five-card lists with kids is not seen: arm E asks for 10 and 20 | 1a, the lists at k = 5 | U4 |
| 9 | A seed that always starts from the closest tenth passes g1 to g4 | g5 | U6 |
| 10 | Drama counted among the genres of a seed passes the row with five genres | g3, g6 | U4 registers, U6 builds |
| 11 | With one part removed, the rows that need it cannot pass | 1d, the table of parts | U4 registers, U7 runs |

## Deviations

| Unit | Change | Reason |
| --- | --- | --- |
| U1 | An Undo names a tap, not a row: `DELETE /api/v1/reactions` with `{ undo: tapId }`. | A cleared rating has no row left, and one tap can write a row and delete others. The server keeps what each tap did, so the Undo restores the same rows with their dates. A repeated tap id writes nothing twice. |
| U1 | One queue in the browser serves every mark of a film (`src/components/film-taps.ts`). | A rating, a save and an Undo close together were sent side by side and could land in another order. The screen shows the marks that the server answers. |
| U1 | The browser test of a profile deletion between those two requests is gone. | An Undo is one request now. |
| U2 | `POST /api/v1/reactions` with `watched` on a film already marked as seen writes nothing and answers the present marks with `changed: false`. | The write rule lives on the server. A screen that did not know the mark shows it then, and offers no Undo for a change that did not happen. |
| U2 | Undo of a rating made after "Seen it" offers the Undo of "Seen it" again. | "Seen it" ends the list mark at once. Without a second Undo a film saved before could not go back to the list from its row. |
| U2 | A row of Saved stays open for the ratings after "Seen it", and moves to History when they close. | The mark is saved before the rating is asked for, so the row cannot leave at the save. |
| U2 | Search says "You have seen it" and has "Not seen yet"; History has "Remove from History" for a film without a rating. | A mark without a rating has no checked level to tap away. |
| U2 | `src/components/ResetProfile.tsx`, not named in the unit: its count of ratings leaves the new marks out. | They are not ratings. |
| U2 | `RatingChoice.tsx` does not change; the client logic is in `useRatings.ts`. | The three ratings are the same control. |
| U3 | The seed title with a year is read in `src/server/text-names.ts`, not in `parse-text.ts`. | That file finds the title of a seed; `parse-text.ts` only calls it. The rule itself is `datedTitles` in `src/server/search.ts`. |
| U3 | A title and its year go first only when no whole-title hit exists. | "Blade Runner 2049" and "1917" stay first without a list of exceptions. |
| U3 | Intensity and the loved films move from the open form into "More questions". | The row names them, so they must be behind it. The panel opens by itself for saved answers and after a failed save of the films. |
| U3 | The closed row stays over the Continue bar while the form scrolls, on screens of 700 px height or more. | At its place in the page it was below the first screen on a 390 x 844 phone, so nobody read it before Continue. |
| U3 | With 0 changed picks the comparison line is empty, but its held space stays. | The space is held before the count is known. Taking it back would move the cards. |
| U3 | "Show my picks" with no rating and no answer opens the moods. | There is no taste to pick by. |
| U3 | `FoldedRequest.tsx`, `screens.css` and seven more browser specs change; `PickList.tsx` does not. | The folded request names the taste list. The specs open the new row or the folded request first. |
| U5a | Kids words still set "with kids" inside the subject of a film when they name the viewers ("for the kids", "with my children"). | The rule that a subject sets nothing (c38) would otherwise turn off a request for children, which is the unsafe side. |
| U5a | The grammar also reads "something from Japan", "in French" alone in its clause, "no westerns or musicals" and "no longer than". | The same conditions in common words. All rows of N still set nothing. |
| U5a | Each left-out genre has its own chip, and a country or a language has a chip, on the present screen. | A condition with an id of its own needs a control of its own; the full screen is U5b. The bulk part `without` is still accepted and does nothing. |
| U5a | A year inside a known title sets no release window. | c01 and c27 need it. The rule is the one of the older branch for usability defects. |
| U5a | The rules' person, series and "did you mean" now also hold when the optional parser is on. | There is one reader for both paths. |
| U5a | The snapshot rows with "lesser known" are checked by property: every pick is at or under the bound. | The ask became a limit, so the frozen order of those rows has no meaning. The frozen file does not change. |
| U5a | The relaxed caps for fewer than five picks, the end of `limit-counts.ts` and the body field `familiarity` are left to U5b. | They belong to the short list and the form. |
| U5a | A whole text such as "a Serbian film", with the film word in lower case, asks for the country although a film has that title. "A Serbian Film" and "like A Serbian Film" still name the film. | Check 1d has the row "in Serbian". The first full run gave 8 broken picks there, because the title protected the word. |
| U5b | The caps give way in the order era, genre, series, not genre, era, series. | With the genre cap first, 15 requests outside the touched queries changed in check 1a. The era cap already gave way today, so with the era first a list that is full today stays as it is. |
| U5b | The genre and series caps give way for the first five films of a page only; a longer list (`k` over 5) keeps them. | The rule is about a page with fewer than five films. |
| U5b | On a short page that has films, the chips under the line are the removals; rows with the same limits stand only on a page without films. | Two controls for one limit, side by side, say the same thing twice. |
| U5b | "With kids" has a remove mark on its chip only while the page has fewer than five films. | On a full page the company changes in "Change limits", as today. |
| U5b | The count of rated films for the offer of less widely known films is in `recommend-service.ts` and comes with the answer (`understood.offerLessKnown`). | `ratedCount` of the profile leaves "It was OK" out and takes the list in. |
| U6 | For a text that only names a feel, the 90 films of the lead rule are chosen by the fit, as for a mood. | The engine already orders such a text by its fit. The score alone would let taste bring in films that miss the feel. |
| U6 | On a list longer than five, four of the first five are in the eras; the rest of the list is free. | The rule is about a page. A share of four in five over a long list would change its later pages. |
| U6 | With the weight of the era term at 0 the eras choose nothing. | The line "you like these years" comes from a second ranking without that term. While the rule still acted there, no film got the line. |
| U6 | The property test of well-fitting picks reads the 90 best films for a viewer with eras or "some tension", not the 30 best. | KTD7 chooses from the 90. |
| U6 | Films that keep half of the seed's genres come from beyond the closest tenth too, before any other neighbour. | KTD6 names p99 and p90, and also promises that a film without the genres shows only when the others cannot fill the list. The promise needs the wider look. |
| U6 | The seed rule checks the room under the caps before each of the first five picks. | A greedy choice could use up a cap and leave fewer than five such films, against g1. 200 invented sets are compared with a full search. |
| U6 | Films that share a mood with the seed stand first among those that keep its genres. | It is the order of today, kept inside the first group. |
| U6 | The rows with a seed in the frozen answers are checked by property: a full page, every filter, the films with the genres first. The files do not change. | Their order changed by design. U5a did the same for "lesser known". |
| U6 | The property test of the caps knows the close moods of a kids list. | It failed in some runs, also on the code before this unit: such a list takes films of close moods past a cap before any other film, as the code says. |
| U5, U7 | A refusal binds its whole list, through "or", "nor", "and" and commas, up to a new wish. Rows c39 to c60 are added to table T. | An independent review found texts whose second refused word was asked for: "no westerns, musicals or horror" gave horror films. The new rows make the registered table stricter; no row changed. |
| U5, U7 | A length that is not an upper limit ("no shorter than two hours", "not short", "minimum 90 minutes") is named as not used. | It was read as an upper limit, the contrary of the text. |
| U5, U7 | "Without anything frightening" and its synonyms set "not scary". "Crime family" and "saga" no longer mean "with kids". | Same review. |
| U5, U7 | Typed alone, "less widely known" gives no meaning to rank by. Beside a topic it stays in the embedded text. | The typed words must answer as the control does (f1). Cutting them out of every text changed the frozen reading of q35, and check 1b failed; that part was taken back. |
| U5b, U7 | A typed limit and the same limit of the form are two items with two remove marks. The part of the form is `familiarity`. | Taking one away also took the other away, against h6. |
| U5b, U7 | A typed "With kids" has a remove mark on a full page too. This replaces the row above on its chip. | Without it the typed company could not be taken back at all. |
| U5b, U7 | The line of a filled kids page says "Close ones follow" only when a film that follows fits a close mood, else "Other films for kids follow". | It promised close films when none fitted a close mood. |
| U6, U7 | When the first read of neighbours cannot fill five cards with films that keep the genres of the seed, the engine reads on, four times as far each time, through the closest tenth. | g1 and KTD6 promise such films first. A seed with many near films of other genres ended before them. |
| U6, U7 | The look at the room under the caps stops at a bound. | When the caps cannot be met, it looked at every combination of the pool. |
| U6, U7 | A kids page filled from close moods keeps the lead of the "About you" answers. | The fill dropped the lead rule on a page where the lead exists. |
| U7 | The set Q of 1d asks every name the grammar knows, not one name for each code. The written expectation of the age rule replaces the engine's own filter, a refused film may stand nowhere in an answer, and `--picks-only` fails on a page without a card. | The check used the code it checks. Stricter only. |
| U7 | f2 saves the marks as a tap does and reads them as a request does. | With an invented exclude list the row passed when marks were ignored. |
| U7 | `npm run recommend` asks through `answerRequest`, the path of the app. `scripts/__tests__/recommend-parity.test.ts` compares the three ways in. | The command line had a reading of its own: no unread text, no age rule for names, no day. |
| U5, U7 | No rule reads a wish inside the scope of a negation (KTD1, Reading). Rows c61 to c74 and h12, h13, d3 to d5 are added. No row of before changed. | A second independent review found refusals read as wishes: "nothing like Parasite" gave films like it, and "no horror or psychological thrillers" asked for thrillers. A rule for the scope replaces one more list of forms. |
| U5, U7 | "No horror and a comedy" leaves out horror and names "a comedy" as not used. "Anything but a French film" is named whole when the grammar does not know it. | It follows from the scope. A lost wish is said on the page; a refusal read as a wish is not. |
| U5, U7 | The optional parser and the test for unread text get the text outside its negations. | Both read a refused word as a wish: the parser as a seed or a feel, the test as a known word that makes random letters readable. |
| U5, U7 | An answer for a viewer under 18 shows "…" in place of a refused title inside a refusal. The fixed examples and hints of the pages name no film. | The typed phrase and the hint for "newer" repeated such a title. An adult still reads the words as typed. |
| U5b, U7 | A typed "for the kids" is the part `company`, the form's "With kids" is `form_company`, and `understood.typedKids` says that the text asks for it. | One tap took both away. The limit of length and the one of fame are two items already. |
| U5b, U7 | The closed line of limits shows the smallest length that holds, the seed's included. | It said "Any length" while "shorter" kept the films under the seed's length. |
| U7 | 1d asks through `answerRequest`. | It called the core itself and passed the age rule on its own, so it could not see a route that loses the viewer. |
| U8 | "Stream" holds the subscription services, the free ones and those with advertisements. | The plan names three groups. Without the free services the page would say "No service known" about a film that one of them streams. |
| U8 | An answer without the part `watch/providers` writes no row; only an answer with an empty list writes an empty row. | An empty row says "no service known". Nothing is known when the part is missing. |
| U8 | No link is stored. The credit links to the page of the film at TMDB, built from its id, and not to the page of that film and country (KTD10). | The page of a country names the region in its address, so a click would tell it to TMDB. |
| U8 | The regular clean-up deletes watch data past 30 days too, and "deleted" and "dropped" count the rows of both tables. | The clean-up already runs at the start of the server and with the layer off. |
| U8 | The Admin overview has one new line with the two days, only while the layer is on. | KTD10 asks for it, and no other unit names that page. |
| U8 | The import ban now also covers `conditions`, `text-words`, `releases` and `release-list`. | They choose films or read the text of a request, and the list did not have them. |
| U8 | The terms were not read again in this unit. It is a step before the first live fetch. | The unit was done without a request to TMDB. |
| U9 | Each film view that the server sends carries `watch: true` when its services can show now. The section and the sentence about a typed service depend on it. | A film that was never fetched, or whose data is too old, then has no section from the first paint, and no request is needed to find that out. |
| U9 | The browser asks for the services when the section comes on the screen, not when the page loads. | A page holds the closed details of many films. |
| U9 | A load that fails shows "Couldn't load the services." with Try again. | To remove the section would move the text under it. |
| U9 | A list longer than three lines is cut, with "Show all". | The place of the answer is reserved before it comes, so its height must be known. |
| U9 | "Cinema releases" keeps its name. "At home" stands beside it, and both together mean both kinds of release. | "In cinemas" would say that a film is there now, and no source holds showtimes. |
| U9 | Reset profile does not clear the region. | It is a setting of the browser, as the theme is, and not part of the profile. |
| U8 | The job renews services older than 15 days, not 25. | Rows of exactly 25 days were skipped by the run on day 25 and went out of date on day 30, before the next run. |
| U8 | Each row has the time of its own answer, not the start of the run. | "Checked on" names a day, and a run can pass midnight. |
| U8 | The job asks for nothing while `TMDB_DISPLAY=off`, also not for ratings and images. | One request fills both tables, and nothing of it may show. |
| U8 | The hourly clean-up of empty profiles now also deletes old TMDB rows, and runs on a read of a profile, not only when one starts. | A browser that keeps its profile never starts one, so old rows would stay until a restart. |
| U8 | The import ban also covers the order of genres, the age rules, the marks, the answers, the series and the release data. | They shape picks or lists, and the ban did not have them. |
| U9 | A film that the age rule refuses now has no `watch: true` in the lists and the rated films. | The section showed the choice of a region, then went away. |
| U9 | Details opened again ask again. | A page left open would keep an answer past its last day. |
| U9 | With the layer on, a typed service has its own sentence in place of "CineMatch does not know this about its films". | The details of the film name its services, so that sentence was wrong. |
| D2 | The touched rule has one more case: the request leaves out a genre. | A genre left out is now checked against wider kinds, so these lists change on purpose. No golden query leaves out a genre, so check 1a keeps its list of 19. |
| D2 | Two columns, `film.kind_buckets` and `film.lead_kinds`, and a setup step `kinds`. | The ranking genres shape scores, texts and hashes, so they stay as they are. The first column comes from the genre items and the class of the film, the second from the definition in the first sentence of its article; each has its own writer. Until the step is done, a genre left out is checked against the ranking genres alone. |
| D2 | The genres left out in the profile, the Taste grid and the theme packs follow the same rule. | They share one filter, and the promise is the same. |
| D2 | Genres set in Admin stand alone: the wider kinds of that film are not read. | An operator who corrects the genres must be able to correct this too. |
| D2 | The class of animated films is asked with the present query, without the rarer subclasses. | The definition in the article names those as animated. |
| D2 | Only "is a ... film" in the first sentence gives a kind, without the title, without what stands in brackets, and without what the definition says the film is not. | A looser reading took kinds from other nouns ("a horror film director") and from refusals ("non-musical"). Of 12,584 films, 3,389 have a kind that their ranking genres lack, 34 fewer than before. With the stored facts alone they are 1,518, and picks of c79, c80 and c82 are films whose article defines them as the genre left out, so the article stays a source (d6). |
| D2 | With words not used, a short list says "Only 3 films here meet the limits CineMatch used." The limits are named by the chips under "Understood as". | A list of limits in the sentence would repeat the chips. |
| D2 | The lists of new and coming releases follow the same rule for the films of the catalogue. A release outside it has only the genres of its feed. | The genres left out in the profile reach these lists, and one film must not be left out in one list and shown in another. |
| D2 | The result table below is from before this unit. With it: 1a 0 differences, 1b passes with Precision@5 0.838, 1d 923 requests, 1842 pages, 7,010 picks and 0 broken conditions. | Eight rows are new (c75 to c82). |
| D1 | The closed "More questions" row stands in the flow at every height. This replaces the U3 row above that keeps it over the Continue bar. | Over the form it covered the heading "Genres you love" and choices on a phone. |
| D1 | "Show my picks" with no rating and no answer keeps the last request of the visit, of any kind. Without one it still opens the moods. This replaces the U3 row above. | The chosen mood was lost although nothing had replaced it. |
| D1 | A place in the pages belongs to the exact request that the server gets. A request that differs in any field starts at page one. A list that loaded behind the open chooser counts as not shown, so the request that closes the chooser shows page one of it. | The same request again is the next page, so the tap on the mood skipped five films that nobody had looked at. |
| D1 | A company the person chose is always sent, also when the preset says the same. | It sets the answers' leans aside, so it is another request with other films, and it needs its own first page. |
| D1 | A list of countries or languages left out stays one condition with one id, `country_out:GB-US`; the page shows a chip for each code, and a removal such as `country_out:US` narrows the condition. | The registered rows, the public answers and the picks stay as they are. The rows of a page without films still take the whole list away. |
| D1 | A list of wanted countries or languages stays one chip. | Any of them will do, so "From Denmark" beside "From Sweden" would say that a film must have both. "Russian" keeps "From Russia or the Soviet Union". |
| D1 | The count of services after the cut stands in the button, "Show 12 more", which replaces "Show all". A service that is both to rent and to buy counts twice. | The list shows it twice, and the third line keeps its room for names. |

## Result

One run of all checks on commit `f8702ff`, engine `engine-5`, catalogue `wd-2026-12-23`. All numbers are in
`eval/usability/result.json`. No part was removed: fame, eras and seeds all ship.

| Check | Result |
| --- | --- |
| 1a. No change outside the 19 touched queries (top 20 and five picks) | 0 differences |
| 1b. The evaluation gate | passes; the 35 frozen readings are unchanged; Precision@5 0.838 |
| 1c. Every row of the tables and scenarios | 74 rows with conditions, 18 without, all scenario rows hold |
| 1d. No pick breaks a condition | 899 requests, 1794 pages, 6,805 picks: 0 broken conditions, 0 picks that the age rule refuses, 0 answers that name a refused film, 0 wrong numbers of cards |

Precision@5 went from 0.854 to 0.838 on the main set and from 0.740 to 0.730 on the relevance set; the mood set stays at 0.933. All of it comes from the queries whose rule changed on purpose. Their 95 picks have 25 films without a label, none before, and an unlabelled film counts as a miss. No label was added after the picks were seen.
