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
- **Means:** two open-data columns and a closed grammar for typed conditions (KTD1), a fame ceiling that the person turns on (KTD2), two separate marks per film (KTD3), a genre term for seeds (KTD6), and provider names inside the optional TMDB layer (KTD10).
- **Authority:** the owner decisions below, then the project's hard rules, then this plan.
- **Shape:** 12 units in 3 pull requests, in order. PR A (U1 to U3): defects and small words. PR B (U4 to U10): the algorithm. PR C (U11, U12): where to watch.
- **Start:** U1 can start now.
- **Stop conditions:** the ranking guard of PR A differs; a frozen file would have to be written twice; a threshold of KTD9 would have to move; provider data would have to enter `src/engine/`, `src/eval/` or `src/server/public/`. Stop and report. Do not work around it.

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
- R11. With fewer than five passing films the page shows those films, says how many there are, and offers to take away one limit at a time. The count beside each offer is the count of the request that the tap sends.
- R12. "Under N" excludes a listed runtime of N. "Up to N" and "at most N" include it. An approximate time ("about 2 hours") sets no limit and is named.
- R13. A word the app cannot use as a limit is named above the cards.
- R14. A person can ask for less widely known films with one tap, with or without typed words. The app never turns this on by itself.
- R15. "Films like X" prefers films that share genres of X. It does not promise the same combination of genres.
- R16. On a request with no topic, at least four of five picks are from the chosen eras when enough films fit, and so is the lead. KTD7 names the order when both this and R17 cannot hold.
- R17. On the same requests, with "some tension" the lead is not an intense film when a calmer one is among the 90 best fitting films. The words of the choice say what it holds.
- R18. The film panel opens with one sentence on what the film is about, when the article has one. No text generation happens at request time.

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
- AE6 (R14). "Make me think", Solo, up to 100 minutes, "Less widely known", with 32 rated films. On the first and the second five, no pick is among the best-known quarter of the catalogue, and none is a rated film.
- AE7 (R7). A person rates three films in Taste and taps "Show my picks". Five films show.
- AE8 (R19, R21). With a token and the region Canada, the panel of a film lists its Canadian services. Without a token the panel is as today.

### Scope out

- **Needs a design first:** the small poster art, titles and years of the alternatives on phones (problem 12), a review of "Your data" (problem 13), and the premise sentence on the front of a card. They are inputs for the next design round.
- **"For your taste" compares only films of the catalogue** (problem 19). This is a recorded rule of the plan "New releases": a film without tags cannot be compared, and the page says how many were.
- **A filter by streaming service**, on picks and on New releases. See KTD11.
- **Import of a viewing history** from another service. It needs a file format per service and a matching step. KTD2 works without it.
- **"No dialogue"** as a limit. No open source states it. R13 names it.
- **Places in a story** ("set in Japan"). The rule for typed countries reads production, not setting.
- **Two genres at once** ("sci-fi thriller" as both), and **"action" and "animation" as a limit.** Today either genre passes, and these two words only rank. A change would move many frozen lists and needs its own evaluation.
- **"Mostly" or "only" one country or language, and subtitles.** The open facts list participation, not shares.
- **Which films are new to this person.** The app knows only the films a person marked. A percentile of fame cannot answer it, and a judge without the person cannot either. It needs a test with viewers.
- **A question typed in Search** ("where can I watch ..."). Search finds titles. After PR C the panel of the title answers it.
- **A premise for a film whose article lead has none**, as Companion (2025). That part of problem 6 stays open.

---

## Planning Contract

### Evidence

| What | Number | Use |
|---|---|---|
| Films on Wikidata with 15 or more language editions that state a country of production (P495) | 14,090 of 14,092 | KTD1: a hard limit is possible |
| The same films with an original language (P364) | 13,975 of 14,092 | KTD1 |
| Language editions of the ten "Make me think" films a person who knows cinema had already seen | 37 to 70 | KTD2 |
| Language editions of the one film that was new to that person (The Butcher, 1970) | 23 | KTD2 |
| Two other films that person knew (Deep Red, The Guilty) | 29 each | KTD2: fame is a proxy |
| Golden, about and age texts parsed from "under N" | 1 (q28, frozen at 100) | KTD9: the touched list |
| Golden queries that ask for a lesser-known film | 1 (q35) | KTD9 |
| Golden queries with a seed | 17 | KTD6, KTD9 |
| Article leads with a sentence on the story, in a sample of 20 | 16, of which 6 are within the stored first two sentences | KTD8 |
| New releases whose only stated channels are streaming, TV or video | 11 of 100; 33 state no channel | U12 |

The cause of each problem, in the code of `main` at `2d7dd80`:

| Problem | Cause | Unit |
|---|---|---|
| 2, and Undo in Search | `src/server/reactions.ts` keeps one latest reaction per film; `removeFromList` deletes every seen, love and dislike row | U1 |
| 5, 16 | `src/components/FilmCard.tsx` saves nothing on "Seen it"; `src/components/ProfileLists.tsx` passes only the rating day | U2 |
| 7, 11, 17, 18, 20 | `Onboarding.tsx`, `SearchResults.tsx`, `FilmSearch.tsx`, `AboutYou.tsx`, `Tonight.tsx` in `src/components/`; `src/server/search.ts`; `src/server/parse-text.ts` | U3 |
| 3, 10 | `src/server/parse-text.ts` reads no country; `under N` sets the inclusive limit N; `src/server/recommend-core.ts` counts limits only for an empty list | U5, U6 |
| 4 | `src/engine/weights.ts` rewards fame on every request; `recommendBody` has no field against it | U7 |
| 8 | `keepStatedEras` in `src/engine/mmr.ts` keeps three of five, from the narrowest set, and ignores the lead | U7 |
| 15 | the ceiling of "some tension" is .75 by rule, and the scale calls all over .6 "intense" | U7 |
| 9 | `src/engine/score.ts` never compares the genres of a seed | U8 |
| 6 | `src/server/reason-line.ts` falls to feel words; `lead_excerpt` is the first two sentences | U5, U9 |
| 1, 14 | no provider data; `ReleaseList.tsx` filters only by cinema | U11, U12 |

### Key decisions

#### KTD1 (check first). A typed condition is read by a closed grammar, enforced as a hard filter, and never relaxed

**Decision.**

*Data.* Two columns on `film`: `country_codes` (every P495 value) and `language_codes` (every P364 value). Null means that the source was not asked. An empty array means that the source has no value.

*Reading.* One closed grammar in `src/server/parse-text.ts`, no language model:

- **Order.** Titles are protected first. Then negated spans are read and taken out. Then the positive words are read. So "no American films" is never also "American films".
- **Country in:** a nationality adjective directly before a film noun ("film", "movie", "cinema", "gem") or a genre word. Only words that another rule reads may stand between ("quiet Japanese thriller", "new French comedy"). Also "from Japan" directly after a film noun or a genre word, and an adjective that is alone in its clause ("British but not too slow", "something Korean"). "A or B" gives either.
- **Country out:** a negation ("not", "no", "non-", "nothing", "but not") before the adjective, when a film noun, a genre word, a comma, a full stop or the end follows. Also "not from the US".
- **Language:** "in French" directly after a film noun or a genre word, "French-language", and "not in English".
- **Genre out:** a negated genre always wins. "A funny film, not a comedy" leaves comedies out, and "funny" only ranks. Today the positive word wins and the exclusion is dropped.
- **Minutes:** stored runtimes are whole minutes. A strict limit is the limit in minutes rounded up, less 1. An inclusive limit is rounded down. "Under 1.67 hours" (100.2 minutes) admits 100, and "under 100 minutes" admits 99.
- **Not a condition:** every other use. "A drama about a French teacher", "French New Wave films" and a title stay text that ranks by meaning. A nationality or language word outside a title that sets no condition is always named under R13. So is "English thriller", which can mean a country or a language, and "Hollywood".
- **Groups:** "Scandinavian" is DK, NO, SE. "Nordic" adds FI and IS. "Soviet" is the Soviet Union. "Russian" is Russia or the Soviet Union. "German" holds both former German states. "Czech" holds Czechoslovakia. The chip names the whole group ("Russia or the Soviet Union"). "European", "Asian", "African", "Latin American" and "foreign" are named as not used.

*One reader.* The shared core reads these conditions from the original text, for the app and the public API. An optional parser that the app may have switched on cannot add, change or drop a country, a language, a left-out genre or a time limit: the grammar's values replace its values. Both answers also give the words that were not used.

*Enforcing.* "In" passes a film when one of its codes matches. "Out" refuses a film when any of its codes matches, so a co-production with the United States is not "not American". A film with a null or empty value fails both, as a film without a runtime fails a time limit. The words say what the fact is: "British" is a listed UK production, and "not American" is no listed US production. The rule exists twice, in `passesFilters` and `filterSql`, and one parity test holds them together with rows that miss a value.

*Fewer than five.* The list is short only when fewer than five films pass. The genre, era and series caps give way, in this order, until there are five picks or no film is left. So the cards are the smaller of five and the films that pass. The page says "Only 2 films here meet all your limits." and offers each limit as a one-tap removal. An empty list keeps the text of today, with the same offers.

*The count.* One function builds the request that a tap sends: the part is taken away, a limit of the form comes back, and the age rule, the films already shown and the other limits stay. The preview counts the films that pass that same request. Over the bound of the count it says "100+". A count that is late gives an offer without a number. Neither is called exact.

*Before the data is there.* When the data step has not finished on this catalogue, a request with a country or a language shows no picks. The page says "Country data is not ready yet." and offers to take that limit away. The public API gives no items and names the limit. An answer to another request needs the person's tap.

*Public API.* `understood` gains optional fields for the new conditions, for the words not used and for a limit that is not ready. The document and the change note say so.

**Claim.** A closed grammar plus two facts gives zero films that break a condition by the listed facts, and the honest short list is better than five films that break the request.

**What would prove it wrong.** Films with at least one mapped code under 95% of the catalogue, for either column. A condition read in any row of the negative list (KTD9). A frozen parse that changes outside the allowed list. Co-productions that make "not American" refuse films most people call foreign: U6 reports how many films hold US and at least one other country, and how many of those have a non-English original language.

**Rejected.**
- *A language model reads the request.* Not allowed at request time, and its errors are not repeatable.
- *The embedding alone.* That is today, and it failed.
- *Fill up to five with films that break one limit, marked as such.* The person said no to them, and a marked film still costs trust. The counts give the same choice without breaking the request.
- *Only the first country.* The order of values on Wikidata has no meaning.
- *Language in place of nationality.* A French-language film can be Belgian or Canadian, and "not American" would refuse British films.

#### KTD2 (check first). "Less widely known" is a ceiling on public fame, chosen by the person

**Decision.** The measure is the stored `pop_pct`: the percentile of a film in this catalogue by the number of its links on Wikidata to Wikipedia and its sister projects (CC0). "Less widely known" admits films with `pop_pct` at or under .75 and also swaps the fame and novelty weights, as the typed words "hidden gem" do today. Typed words and the button take one path.

- The control is in "Change limits": "Any film" or "Less widely known". It is a new field `familiarity` of the app's request and a new request part, so it can be taken back like any limit.
- The bound never moves by itself. When fewer than five films pass, the list is short by the rules of KTD1, and one of the offers is "Include better-known films", with its count.
- A profile with 20 or more rated films gets a text button under the list: "Know these already? Show less widely known films." It changes nothing until it is tapped.
- A film the person rated or marked as seen is left out by that mark, as today. The mark is the direct evidence; the percentile is not.
- A film of the fresh lane is left out while the bound is on, unless the request asks for recent films. Its count of links is still growing, so a low value does not mean unknown.

**Claim.** The ceiling takes away the best-known quarter of the catalogue. It does not claim to find films that are new to a person. The value .75 was chosen after the ten known films of the test were seen, so those ten are the reason for the number and no independent proof of it. Two films that person knew have 29 language editions and would probably still be offered.

**What would prove it wrong.** The fit of the lists falls by more than the bounds of KTD9. More than 3 of the 12 requests of set M give fewer than five films. U4 also reports, before any pick, from the stored values of the frozen catalogue: the `pop_pct` of the ten known films, of The Butcher, of Deep Red and of The Guilty; the size of the largest tie at .75; and the number of links at the bound. Ties share one rank, and a film added later does not move the stored ranks of the others, so only stored values count. If two or more of the ten are at or under .75, the ceiling does not serve the case it was made for: stop and report.

**Rejected.**
- *The weight swap alone.* It moves a score by at most .15 and leaves famous films in the list.
- *A bound taken from the person's own rated films.* Rated films come from packs of famous titles, so the bound would hardly bind.
- *A shift that grows with the number of ratings.* Nobody asked for it, the person cannot see it, and it changes frozen picks.
- *A second, wider bound (.85) when few films pass.* It lets the best-known films back in without the person's tap, and a list could widen every time and still look like a success.
- *TMDB popularity.* Display-only by licence.
- *Page views.* Only fresh films have them.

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

#### KTD6. A seed compares genres; one of two registered arms ships

Let S be the genres of the seed without `drama`, unless drama is its only genre, and C the genres of a film. `keep = |S ∩ C| / |S|`. Drama is left out because it is on most films and separates nothing.

- **S1:** `keep` is .25 of the seed's content score; the parts of today share .75.
- **S2:** the first pool holds only neighbours with `keep` of .5 or more. It widens to all neighbours when it leaves fewer than five picks.

The overlap can still lose a genre that makes the film what it is: a film can share half of the genres of a comic mystery and be neither comic nor a mystery. So the claim is only R15, and the report lists which genres each arm keeps for the two reported seeds, with "lighter" too.

KTD9 decides between them. Rejected: all genres must match (Knives Out has five, and few films share them); a new embedding (much larger, and it changes every frozen list).

#### KTD7. The lead is chosen first, then four of five from the eras

On a request with a mood or nothing, and no topic, with the 90 best fitting films as the set. "Calm" is an intensity of .5 or less and counts only with "some tension".

1. **Lead.** The best film of the set that is calm and in a chosen era. If none exists, the best calm film. If none exists, the best film in a chosen era. A person without one of the two answers has only the other rule.
2. **Eras.** The other places are filled so that at least four of the five are in a chosen era, under the caps. A calm lead from outside the eras takes the fifth place.

Each step does what it promises whenever the set allows it. A test compares both with a full search on invented sets.

The ceiling of "some tension" stays .75, by the recorded rule of the plan "About you". Its words change to "Some tension, nothing extreme", so the choice says what it holds.

A film that was shown and not answered may come back for the same mood. It was not refused, and "Show five more" gives others. The quota makes such repeats fewer when they are outside the chosen eras. It does not promise that there are none.

Rejected: a higher era weight. It fades with the number of ratings, and a weight gives no promise that can be checked.

#### KTD8. The premise is one stored sentence of the article lead, chosen by a rule

The data step reads the lead of the English article, which the app already fetches, and keeps the first of its first six sentences that tells the story: "follows", "tells the story of", "centres on", "is about", "the plot concerns", "stars … as a", "is summoned to". It refuses a sentence with a word of an ending ("dies", "killer is", "turns out", "reveals", "in the end", "twist"), one about reception or production, and one over 320 characters. It keeps the sentence whole. The plot section is never used, because it tells the ending.

The sentence goes to a new column, not to `lead_excerpt`, so texts, hashes and embeddings do not change. It shows first in the film panel, above "How it feels", with the credit and licence line that the excerpt has today. The panel shows it in History and Search too, where no reasons are given. A film without a premise keeps the panel of today, with its excerpt where it is now: a sentence that the rule refused is never moved to the first place. The public API does not change.

The reason line gets one more step before the feel words: a fact of the film that no other card on the page uses, from the data the line already has (genre with decade, director). Feel words stay as the fallback.

Rejected: a sentence written by a language model. It needs a source check for 12,586 films, and the article sentence exists.

#### KTD9. The evaluation of PR B is registered here, before any result

This section is the registration. U4 copies it into data files and commits them with the hash of this plan. No threshold, set or arm changes after the first pick is computed.

**What the registration pins, in U4.** The text of KTD1, KTD2, KTD6, KTD7 and this section; every set, threshold and random seed; the scorer; the day that stands for today; the backup of the catalogue; k = 5; the label files that exist now; the judge's instructions, the definition of fit and the template of a film card. **What the freeze pins, in U8.** The catalogue with lane, mood centroids, country, language and card texts; the commit of the engine; the input hash of each request. The new sets run through the shared core of the app, with the pinned day.

**Baseline.** H0 is the finished code of PR B with every new option off. It is frozen in U8, in the same step and on the same catalogue as the arms, so the strict time limit of q28 and the rules of KTD1 are in all of them. Until then U5 to U7 compare with the frozen list of today's ranking (arm E), which must stay identical for every golden query but q28. The catalogue is a restored copy of a backup, never the live folder.

**Arms.** L: the bound of KTD2. A: eras and lead (KTD7). S1 and S2: seeds (KTD6). Each is measured alone against H0. They act on different requests: L only when the person asks for it, A only on a request with no topic and no seed, S1 and S2 only with a seed. So the shipped combination must give, on each set, exactly the frozen list of the arm that ships for it, or of H0. U10 replays all sets to prove it and runs H1 to H3 again.

**Request sets.**

| Set | Requests | Count |
|---|---|---:|
| T | typed conditions, table below | 28 |
| N | typed texts that hold no condition, table below | 18 |
| G | the golden queries with a seed: q37 to q42, r04, r05, r06, r08 to r15 | 17 |
| D | seeds drawn by the program, random seed 51: tagged, not limited by the default age band, `pop_pct` of .80 or more, two or more genres besides drama, not in G, not in `eval/seeds/`, not in the two reported seeds | 20 |
| M | the 12 moods with no profile | 12 |
| P | the 12 moods for three stated profiles: P1 "2010s to now", couple, up to 120 minutes; P2 "classics" and "1970s and 80s", "some tension", never horror; P3 "1990s and 2000s", "some tension" | 36 |

Two seeds are reported and decide nothing, because they are the cases that led to the change: Knives Out (2019) and The Maltese Falcon (1941). One more profile is only for a mechanical check in U7: 32 rated films, drawn from those with `pop_pct` of .90 or more (random seed 57), Solo, up to 100 minutes, "Make me think", two pages.

The file of set T holds every expected field of the reading: countries, languages, genres (either one passes), genres left out, the release window, the time limit, the seed and the words not used. The genre "action" ranks and limits nothing.

| T | Text | Read as |
|---|---|---|
| c01 | Like The Conversation (1974), but not American. Under 100 minutes. | seed; not US; at most 99 |
| c02 | A quiet Japanese thriller with no dialogue, under 90 minutes. No horror. | JP; thriller; at most 89; no horror; "no dialogue" not used |
| c03 | recent sci-fi thriller on Netflix (form: couple, up to 120 minutes) | no country; science fiction or thriller; recent; at most 120; Netflix not used |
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

Set N, each with no country and no language as a limit. Outside a title the word is named as not used: "a drama about a French teacher"; "French New Wave films"; "Spanish Civil War drama"; "Russian spy thriller"; "The Italian Job"; "An American Werewolf in London"; "like The French Connection"; "a film about the American Dream"; "American football comedy"; "a thriller set in Japan"; "The English Patient"; "a road movie across America"; "Greek mythology adventure"; "Dutch angle noir"; "an Irish immigrant story"; "Chinese food comedy"; "a comedy about a man who dreams in French"; "English thriller".

**Metrics and thresholds.**

| Id | Subject | Ships only when |
|---|---|---|
| H1 | T, first and second five: picks that break any expected field, by a check against the stored facts that does not use the filter code | 0 |
| H2 | T: number of picks against the films that pass, counted by a separate query | the smaller of 5 and the count, for every row; c20 counts with the bound in use and is scored after U7 |
| H3 | T and N: the whole reading, every field | 28 of 28 and 18 of 18 |
| H4 | origin data: films with at least one mapped code | 95% of the catalogue or more, each for country and language |
| L1 | M with L: picks at or under .75 | every pick; and at most 3 of 12 requests give fewer than five |
| L2 | M: share of picks that fit, L against H0 | falls by at most .05 |
| A1 | P: picks in the chosen eras | four of five in every feasible request. Feasible: the set of 90 holds four such films that keep the caps beside the lead, by a full search that does not use the engine code |
| A2 | P: the lead is in a chosen era; with "some tension" its intensity is .5 or less | every request where the set of 90 holds a film with both; where it holds only calm films outside the eras, the lead is calm. Same separate search |
| A3 | P: share of picks that fit, A against H0 | falls by at most .05 |
| S1, S2 | G and D: share of the five that fit "like X" | D rises by .05 or more, G falls by at most .02, and on D more seeds gain a fit than lose one |
| W1 | the first pick fits: number of requests, arm against H0 | L on M, one fewer at most; A on P, two fewer at most; S1 or S2 on D, no fewer, and on G, one fewer at most |
| W2 | fitting picks per request, arm against H0 | no request of M, P, G or D loses three or more; q35 with L loses at most one |
| B1 | golden queries | U5 to U7, options off: identical to arm E for all but q28. U8 to U10: the shipped ranking is identical to H0 for all but q35 (if L ships) and set G (if a seed arm ships) |
| B2 | `src/eval/gate.ts` | passes; if A ships, check A17 is raised from three to four of five, for requests where the set of 90 holds four such films that keep the caps, and stays at three for the others; precision of the main set at most .02 under H0, of the relevance set at most .03 under H0. The score step computes both for H0 and for the shipped ranking, after the new labels are in, because `gate.ts` has no bound against H0 |
| B3 | premise: 200 films of the whole catalogue, random seed 56; a film without a premise counts as not useful | at least 100 open with a useful premise; at least nine of ten shown premises are useful; at most 4 tell an ending |

q28 changes because its limit was wrong, not because an arm won. Its fits before and after are reported and decide nothing.

**Choice between S1 and S2.** An arm that misses one of its thresholds (S, W1, W2) is out. If both pass, the higher share on D ships; with a difference under .01, S1 ships. If neither passes, the seed rule stays as it is, and the plan records it.

**If L, A or the premise misses.** That part does not ship. Its code leaves the branch, from the engine to the button and the texts, and the result stays as a record. There is no second try with other numbers in this plan.

**Judging.** The order is: rules committed; picks of H0, L, A, S1 and S2 frozen and committed; pool built and shuffled (random seed 55): the picks of H0, S1 and S2 on G and D, of H0 and L on M and q35, of H0 and A on P, of H0 on q28; judging; checks of the run; merge; score.

- **Blind.** The freeze command prints counts and hashes, never a title. The judge is an agent that did none of the work. A pair of request and film is one card, whichever arms picked it, so both sides are asked in the same words. The card has no arm, rank, reason, age rating or check fact. The lead is scored later, from the same labels.
- **A run is valid or void, before any score.** Labels first go to their own file in `eval/usability/`. Sixty controls, 30 fits and 30 misses drawn from existing labels (random seed 54), are mixed in; at least 48 must agree. At least 95% of the cards of each arm and set must have a label. Every card must be one of the pool. If one check fails, the run is void: no arm ships, and no reference file changes.
- **Merge once.** Only a valid run adds the labels of golden queries (set G, q28, q35) as new rows to the golden label files, so that the coverage check of `gate.ts` holds. A label that exists is never changed. The other labels stay in `eval/usability/`. Nobody who works on the engine writes a label.
- **A missing label never helps an arm.** H0 and the arm are scored on the same snapshot of labels. Where their picks differ, an arm's pick without a label is a miss, and an H0 pick without a label is a fit.

Confidence intervals come from 10,000 draws (random seeds 52 and 53) and are reported beside each share. The decision uses the shares, because the sets are small; the plan says so instead of claiming more.

The premise check (B3) is a second judge task with its own file. It asks two questions per sentence and shows no source.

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

### How a typed request flows

```mermaid
flowchart TD
  T[Typed text] --> P[Closed grammar]
  P -->|condition| F[Hard filter: country, language, genre out, minutes]
  P -->|less widely known| L[Fame bound .75]
  P -->|not usable| U[Named above the cards]
  P -->|the rest| M[Ranking by meaning]
  G[Age rule] --> F
  F --> C{Five films pass?}
  L --> C
  C -->|yes| S5[Five picks]
  C -->|no| S[The films that pass, the count, one-tap removals]
  M --> S5
  M --> S
```

### Order

- PR A waits for nothing.
- PR B waits for the merge of PR A, because U7 and U9 touch the same cards. U4 can be prepared earlier.
- PR C waits for the merge of PR B: the line above the cards comes from U6, and both change the schema.
- Migrations are numbered in this order. One pull request at a time changes the schema.

---

## Implementation Units

| Unit | Title | PR | Waits on |
|---|---|---|---|
| U1 | Two marks per film, and an Undo that takes back one row | A | none |
| U2 | Seen without an opinion, and the year in History | A | U1 |
| U3 | Small words and dead ends | A | U2 |
| U4 | The registration and its tools | B | PR A merged |
| U5 | Country, language and premise in the catalogue | B | U4 |
| U6 | Typed conditions and the honest short list | B | U5 |
| U7 | Less widely known, eras, and a bounded lead | B | U6 |
| U8 | Seeds that compare genres; freeze H0 and the arms | B | U7 |
| U9 | The premise first, and reasons that differ | B | U8 |
| U10 | Judge, decide, and close PR B | B | U9 |
| U11 | Watch providers in the TMDB layer | C | PR B merged |
| U12 | The place, the region and "At home" | C | U11 |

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

### U4. The registration and its tools

- **Goal:** the rules are fixed in files before a pick exists.
- **Requirements:** R10 to R18, through KTD9.
- **Files:** new `src/eval/usability.ts` with tests; new `eval/usability/` with `rule.json`, `typed.jsonl`, `not-conditions.jsonl`, `seeds.jsonl`, `profiles.json`, `controls.json`; `package.json` (one script); `src/eval/text.ts` (`X7_ALLOWED`: add `main/q28`, field `maxRuntimeMin`; that list only skips the field, so U6 asserts the change from 100 to 99 in a test of its own).
- **Approach:** the model is `src/eval/arm-g.ts` and its files. Steps: draw, controls, rule, freeze, guard, pool, check, merge, score. No step writes a file that exists. The rule file pins what KTD9 lists for U4. The guard compares with arm E before U8 and with H0 after it. Engine files are pinned by the commit in the freeze, not by the rule, because U6 to U8 change them; the scorer and the judge files are pinned now. The new columns are outside the checksum of the old arms and stay outside it, so the tool hashes country, language and premise on their own. The rule file holds the hash of each pinned section and set, so the section "Result" can be added later. The hash of the catalogue goes into the freeze of U8, because U5 still changes the catalogue; it covers the lane and the mood centroids, which the old checksum leaves out. Rehearse the whole chain on invented data before the real draw (lesson `rehearse-a-single-run-on-invented-data`). Report the `pop_pct` values that KTD2 names.
- **Test scenarios:** a second draw stops. A changed set stops the freeze. A pick that breaks a condition is found by H1 on invented data. A missing label counts against the arm on both sides. A run with 47 of 60 controls, and a run with one set under 95%, changes no golden file. Equal shares with a worse lead fail W1. A freeze prints no title.
- **Verification:** the rehearsal ends in a score on invented data, and leaves no file in `eval/`.
- **Acceptance:** the files are committed; the drawn set has 20 seeds and the controls 60 rows; no engine file changed.
- **For the next unit:** the commit of the rule, and the way to restore the evaluation catalogue.

### U5. Country, language and premise in the catalogue

- **Goal:** the facts exist, with a coverage report.
- **Requirements:** R10, R18. Thresholds H4 and B3 (the data for it).
- **Files:** `src/db/schema.ts` and a migration; new `src/data/wikidata/origin.ts` and `src/data/wikipedia/premise.ts` with tests; `src/data/setup.ts`, `src/data/wikidata/one-title.ts`, `refresh.ts` and `fresh.ts` beside it; `src/data/releases/places.ts` (reuse its country names); `src/db/load-fixture.ts`, `fixtures/catalog/films.jsonl`; `src/data/catalog-report.ts`.
- **Approach:** the model is `src/data/wikidata/alt-titles.ts`: null means to do, groups of 300, one transaction per group, resumable. Former countries come from a table in the code. The premise rule of KTD8 is a pure function. Both steps run last in `npm run setup` and alone with `--only`. A film added or refreshed later gets both.
- **Test scenarios:** a film with three countries; a former country; a film with no value gets an empty array and is not asked again; a stopped run goes on. Premise: a sentence at place one, three and six; none; an ending word; a sentence over the limit; a title with a full stop in it.
- **Verification:** run both steps on the restored copy of the catalogue. Then run the guard against arm E.
- **Acceptance:** H4 holds. The report prints the share of films with a premise (expected from the sample: 60% or more; a lower share is reported, not repaired). Text hashes and embeddings are unchanged. The report also counts, for country and language, the films with no value and those with a value that has no code.
- **For the next unit:** the coverage numbers, and the count of US co-productions that KTD1 asks for.

### U6. Typed conditions and the honest short list

- **Goal:** no pick breaks a typed limit.
- **Requirements:** R10 to R13, R23. AE4, AE5.
- **Files:** `src/server/parse-text.ts`, `src/server/request-parts.ts`, `src/server/limit-counts.ts`, `src/server/recommend-core.ts`, `src/server/candidates.ts`, `src/engine/filters.ts`, `src/engine/types.ts`, `src/engine/recommend.ts` (the caps), `src/components/UnderstoodChips.tsx`, `src/components/PickList.tsx`, `src/i18n/en.ts`, `src/server/public/schemas.ts`, `src/server/public/recommend.ts`, `docs/openapi/public-v1.json`, `docs/` and README where the text request is described.
- **Approach:** KTD1. "Under", "less than", "shorter than" and "below" are strict; the chip says "Under 100 min". The conditions are read in the shared core, before and apart from the optional parser. The preview of a removal and the removal use one function. New request parts `country` and `language`, each with a chip that can be taken back. The line of words not used moves from below the cards to above them, in its present style. Counting for a short list keeps the bound in time (lesson `bound-the-request-a-list-waits-for`).
- **Test scenarios:** sets T and N (H3). The parity of both filters with rows that miss a country, a language or a runtime. A film with US and FR under "French" and under "not American". "With kids" and a profile under 18 together with a country: the age rule still holds, and the counts do not include a refused film. No finished data step: no picks, the line, and the offer, in the app and the public API. One, four and zero passing films; six passing films of one series give five cards. A form limit of 120 with "under 100 minutes": the count without the typed limit is the count at 120, and the tap gives the same. A late count shows no number; one over the bound shows "100+". The same text with the optional parser on, off and in the public API: the same limits and the same unused words. q28 is 99. The old examples "under 90" and "under 100" become 89 and 99; "up to 90" and "at most 100" stay. "About 2 hours" and "not Hollywood" are named.
- **Verification:** H1, H2, H3 and B1 (against arm E). The mechanical checks may be read by the worker; no title list of another set is opened.
- **Acceptance:** H3 holds for every row; H1 is 0 and H2 holds for every row but c20, which U7 checks; B1 holds; the one changed frozen parse is q28; for every offer tested, the count equals the films that pass after the tap.
- **For the next unit:** nothing.

### U7. Less widely known, eras, and a bounded lead

- **Goal:** the three choices a person makes have an effect that can be checked.
- **Requirements:** R14, R16, R17. AE6.
- **Files:** `src/engine/filters.ts`, `mmr.ts`, `recommend.ts`, `types.ts` in `src/engine/`; `src/server/candidates.ts`, `src/server/recommend-service.ts`, `src/server/recommend-core.ts`, `src/server/parse-text.ts`, `src/server/request-parts.ts`; `src/components/TonightFilters.tsx`, `PickList.tsx`, `tonight-session.ts`; `src/i18n/en.ts`.
- **Approach:** KTD2 and KTD7. The bound is in both filters, because the SQL one acts before the first 200 films are taken. Order in `pick`: the lead, then the caps and the taste pick for the other places, then the eras. Each rule has an engine option, off by default until U10, so the arms can be measured alone.
- **Test scenarios:** the bound at .75 and at .7501. A short list with the offer "Include better-known films" and its count. A fresh film with and without "recent". The control and typed words give the same picks. The button under the list at 19 and 20 rated films. Eras: four in the set, three in the set, none. Lead: a calm film in an era, a calm film only outside the eras (it leads, and four others are in an era), no calm film, neither. Lead and eras against a full search on invented sets with caps. Both options on together with a stated profile: the bound, the eras and the lead all hold. The second five keeps the ceiling and shares no film.
- **Verification:** with the options off, B1 holds and the about checks A1 to A17 are as before.
- **Acceptance:** the scenarios pass, and H1 and H2 hold for c20 with the bound on. AE6 holds for the profile with 32 rated films on both pages. L1, A1 and A2 are not computed here: U10 computes them from the frozen picks.
- **For the next unit:** the names of the options.

### U8. Seeds that compare genres; freeze H0 and the arms

- **Goal:** two measured candidates for "Films like X".
- **Requirements:** R15.
- **Files:** `src/engine/score.ts`, `src/engine/recommend.ts`, `src/engine/weights.ts`, tests; `eval/usability/` (the frozen picks).
- **Approach:** KTD6, S1 and S2 as engine options. A modifier such as "lighter" keeps its effect inside the seed's neighbours. Then freeze H0, L, A, S1 and S2 in one step, from one commit and one catalogue, and commit them before anything else.
- **Test scenarios:** a seed with drama only; a seed with no genre (the term is left out); a seed with five genres; a widened pool; "lighter" with S2; the public "similar" answer uses the same option.
- **Verification:** before the freeze, with all options off, the guard against arm E is identical for all but q28. After it, the guard of H0 is identical.
- **Acceptance:** five frozen files, committed; the same catalogue hash in each; coverage of the pool by existing labels printed as a number.
- **For the next unit:** the commit of the frozen picks. From here the engine does not change before U10.

### U9. The premise first, and reasons that differ

- **Goal:** a person can tell what a film is about in one sentence.
- **Requirements:** R18, R23, R24.
- **Files:** `src/server/films.ts`, `src/server/reason-line.ts`, `src/components/FilmDetail.tsx`, `src/i18n/en.ts`; `src/server/public/` tests that prove no change; `e2e/picks.spec.ts`.
- **Approach:** KTD8. Do not repeat a sentence: when the premise is one of the two sentences of the excerpt, the excerpt below leaves it out, and it goes when nothing is left. The reason line reads the director from the film's own data and makes no new request.
- **Test scenarios:** a film with a premise, with an excerpt only, and with neither. The credit stands beside the sentence. Five picks of one mood have five different openings. A typed or seed request keeps its line of today. No answer of "About you" is in a stored line.
- **Verification:** the ranked items do not change. The public answers are identical.
- **Acceptance:** the premise, where the film has one, is the first text of the panel at 390 and 1440 px; layout shift 0; no two lines on a mood page share their first four words.
- **For the next unit:** nothing.

### U10. Judge, decide, and close PR B

- **Goal:** each part ships by its registered number or not at all.
- **Requirements:** R14 to R18, by KTD9.
- **Files:** `eval/usability/` (pool, labels, result), the label files in `eval/golden/` (new rows only), `src/engine/weights.ts` (the engine version and the options that ship), every file of U5, U7, U8 and U9 that holds a part that does not ship (remove it; a column of an unused premise goes with its step), `src/eval/about.ts` (A17, only if A ships), `README.md`, this plan (a section "Result"), `docs/`.
- **Approach:** build the pool. A separate agent judges it in parts of at most 100 cards; the dispatcher starts it, and it sees only its part and the definition. Then check the run, merge a valid one, score, apply the rules of KTD9, and remove the losing code. Then replay every set with the options that ship. Write the result with the numbers that failed, too.
- **Test scenarios:** the score can be computed again from the committed files and gives the same result. With the shipped options, the public API, the app and the command line give the same picks.
- **Verification:** H1, H2, H3, B1, B2 and B3 on the shipped combination. `bash scripts/gate.sh --full` once. An independent check of the decisions against the result file.
- **Acceptance:** 48 of 60 controls or more; 95% coverage or more for each arm and set; the replay gives the frozen lists; every row of the table in KTD9 has a number and a verdict; `src/eval/gate.ts` passes within the bound of B2.
- **For the next unit:** which parts shipped, and the new engine version.

### Pull request C. Where to watch

### U11. Watch providers in the TMDB layer

- **Goal:** the data is there, apart from everything that ranks.
- **Requirements:** R19, R21, R24.
- **Files:** `src/data/tmdb/client.ts`, `enrich.ts`, `purge.ts`; `src/db/schema.ts` and a migration (`tmdb_watch`, a display-only table); `src/server/admin/` (the day of the last fetch); new `src/server/watch.ts`; new route `src/app/api/v1/films/[id]/watch/route.ts`; `src/server/lookup-rule.ts` (use, not change); `eslint.config.mjs` (`TMDB_BAN`); the source checks in `src/data/tmdb/__tests__/enrich.test.ts`.
- **Approach:** KTD10. Use `append_to_response=watch/providers`, so one request per film stays one. At the client's 20 requests a second, a full run of 12,586 films takes about 11 minutes. A film is due when it has no row in `tmdb_watch` or a row over 25 days old. A film with no provider gets an empty row. A changed TMDB id or an age over 30 days deletes the row, as for the poster data. The poster keeps its own age rule. The purge removes this table too. The route takes a region, checks the age rule first, and answers with no-store. It logs neither the film nor the region. The lint scope and the source checks change in one commit (lesson `tmdb-display-only-licence`).
- **Test scenarios:** a film with stream, rent and buy; with none in this region; with an unknown region code (refused); data 30 and 31 days old; no token; the display switch off; a film the age rule refuses answers as an unknown film; an import of the watch module from `src/engine/`, `src/eval/` or `src/server/public/` fails lint; a full purge leaves no row.
- **Verification:** all tests use recorded answers. No test calls TMDB.
- **Acceptance:** without a token the job skips as today, and every answer of the app and the public API is byte-identical.
- **For the next unit:** the form of the answer.

### U12. The place, the region and "At home"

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
| the guard in `src/eval/usability.ts`: arm E to U8, then H0 | U5 to U10 | PR B changes only the registered queries (B1) |
| the score step of `src/eval/usability.ts` | U10 | each part meets KTD9 |
| `npx tsx src/eval/gate.ts` | U10, inside the full gate | the bound of B2 |
| `bash scripts/gate.sh --full` prints `PASS` | once per pull request | the browser specs too |

A failed check runs once more alone. After that it is reported.

## Definition of Done

- R1 to R24 hold, or the section "Result" names the part that missed its threshold and did not ship.
- AE1 to AE8 pass in the full gate, except one whose part did not ship. AE8 uses recorded answers.
- Every row of KTD9 has a number and a verdict in a committed file.
- Three pull requests are green and reviewed. Merging is the owner's step.
- No option, arm or helper that does not ship is left in `src/engine/` or `src/server/`.
- README, NOTICE, the About page and the public API document say what the code does.
- No tracked file holds a secret, a personal name, a local path or a source of the usability test.
- The lessons that a unit corrected are in `.docs/solutions/`.

## Rollout and Rollback

One rollout per merged pull request.

1. Record the health answer and the engine version of the running server.
2. Stop the server with its own action. Copy the data folder, with its secret file, while the server is stopped.
3. Move the live folder to the new `main`. Run `npm ci` and `npm run build`.
4. PR B only: run the two new data steps on a second copy of the stopped folder, check the coverage of H4, then put that copy in place (lesson `rebuild-from-the-stopped-live-folder`).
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
| "Not American" refuses co-productions that people call foreign | Keep the strict rule. The person asked for a limit, and the page shows the count without it. U5 reports the size. |
| The open facts can miss a co-producer or a second language | The promise is about the listed facts, and the texts say so. A film with no value fails. |
| Two choices together (less widely known with eras, or with a seed) are not judged for fit | U7 checks their rules. The plan claims no fit for them, and the section "Result" says so. |
| A closed grammar misses a phrase | A miss is named or ranks by meaning, as today. A false limit is worse, so the grammar prefers the miss. |
| Short lists look like a defect | The line, the count and the removals stand where the missing cards would be. |
| Fame is not familiarity | The label says "Less widely known", not "New to you". "Seen it" (U2) handles the film the person did see. |
| Less famous films have thinner data and weaker tags | L2 bounds the loss of fit. The quality term stays. |
| A lead sentence tells an ending | The word list, and B3 on 200 films. A refused sentence is not moved to the first place. |
| The sets are small and the judge can err | Controls, coverage, and thresholds on shares with reported intervals. No claim beyond "not worse than the bound". |
| Raising A17 to four of five can fail for a rare mood | B2 registers the case, before a result. |
| Provider data is wrong or old | 30 days, the day of the check, and the link to the source page. |
| TMDB or JustWatch terms change | The layer can be turned off with one switch, and the purge removes the data. U11 reads the terms again before it starts. |
| PR B is large | Seven units, one commit chain, and parts that ship or not by their own number. |
| Does the public API get "less widely known" as a field? | No. Its typed words use the new bound. A field can follow when somebody asks. |

## Recheck of 2026-12-25

A second check of this plan gave 20 findings. Each was checked against the plan and the code before a change. No result existed at that time.

| # | Finding | Verdict | Change |
|---:|---|---|---|
| 1 | A missing label can help an arm | confirmed | KTD9, Judging |
| 2 | A void run can change reference labels | confirmed | KTD9, Judging; U4, U10 |
| 3 | H0 is not the run with all options off; the combination is not checked | confirmed | KTD9, Baseline and Arms; U8, U10 |
| 4 | A limit is dropped while the data is missing | confirmed | KTD1, Before the data is there |
| 5 | A removal count can differ from the tap | confirmed | KTD1, The count; the series cap gives way too |
| 6 | The typed score checks too few fields | in part | Set T, H1, H3; a left-out genre wins. Either-genre matching is a rule of today: Scope out |
| 7 | L1 passes when every list widens | confirmed | KTD2: no second bound; L1 |
| 8 | Shares hide a worse lead or one failed request | confirmed | KTD9: W1, W2 |
| 9 | A calm lead can be skipped | confirmed | KTD7: the lead is chosen first; A1, A2 |
| 10 | The fame percentiles are not shown by the evidence | confirmed | KTD2: measure, claim and report |
| 11 | Fame is not personal discovery | in part | New name, AE6 with a rated profile. Rated films were already left out. A viewer test: Scope out |
| 12 | The freeze pins too little | confirmed | KTD9, what is pinned; U4 |
| 13 | The app and the public API can read a text differently | confirmed | KTD1, One reader |
| 14 | A listed country is participation | in part | KTD1, wording; H4. The strict rule for co-productions was already stated |
| 15 | Standalone words and precedence | in part | KTD1, Order; c25, c27. "Not too slow" was already named |
| 16 | "Less 1" fails for part minutes | confirmed | R12, KTD1, c28 |
| 17 | Overlap can lose the defining genres | confirmed | R15, KTD6 |
| 18 | B3 counts only extracted sentences | confirmed | KTD8, B3 |
| 19 | Opening the ratings can hide both marks | confirmed | KTD3, KTD4, U1, U2 |
| 20 | The exception of X7 asserts nothing | confirmed | U4, U6 |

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
