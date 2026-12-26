<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset=".github/assets/banner-light.png">
    <img src=".github/assets/banner-dark.png" alt="CineMatch: its name beside an old cinema on a street at sunset" width="800">
  </picture>
</p>

<p align="center">
  <b>An open film recommendation engine: five picks for your taste and tonight's mood.</b><br>
  Open data, runs on your machine, no tracking.
</p>

<p align="center">
  <a href="https://github.com/Vitalini/cinematch/actions/workflows/ci.yml"><img src="https://github.com/Vitalini/cinematch/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-a53318" alt="Licence: MIT"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D22.13-16141e?logo=node.js&logoColor=white" alt="Node.js 22.13 or newer">
  <img src="https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white" alt="TypeScript">
  <a href="https://www.wikidata.org/wiki/Wikidata:Licensing"><img src="https://img.shields.io/badge/data-Wikidata%20CC0-339966" alt="Data: Wikidata CC0"></a>
  <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/PRs-welcome-ff9e79" alt="PRs welcome"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset=".github/assets/hero-light.webp">
    <img src=".github/assets/hero-dark.webp" alt="Tonight after a mood is chosen: one film open over its own drawn scene, with the reason it was picked, and the other four beside it" width="900">
  </picture>
</p>

## Why

Genre filters and top-100 lists do not answer the real question: *what fits tonight?* CineMatch
combines what you like with the mood you are in and the time you have, and it explains every
pick. It is an algorithm project first: the ranking is measured against labelled sets and
baselines, and every step runs on your laptop from open data. No account, no API keys, no cloud.

## What it does

- **Five picks for a mood or a request.** Tap one of 12 moods or type "a dark thriller under 2
  hours". Set a runtime limit and the company (solo, couple, kids). Each pick carries its reasons.
- **"Films like this".** From any film, ask for films close to it, and make them lighter, darker,
  shorter or newer.
- **Search** every title by name, or a director or an actor. It ignores case and accents and
  tolerates a typo or two.
- **Three one-tap ratings** on cards, list rows and Taste rows: Loved it, It was OK, Not for me.
  "Seen it" alone keeps a film out of the picks, with no opinion.
  Tap the checked level to clear it. Rated films count as seen and leave the next picks.
- **Taste**: about 30 well-known films, title search and theme packs of up to 24 films. Every tap
  saves at once; Show my picks works at any count. Each theme has badges for 10 rated and 10 loved.
- **About you**: seven optional questions shape the first Taste films and mood picks. Skip saves
  nothing; the **You** screen shows them in a line and links back to edit them.
- **Optional year of birth**: skip it, change it or remove it in About you. It enables
  suitability rules for minors and a mild age prior for generic mood requests.
- **Stats**: films and series seen, time watched, a three-way rating split, badges, most-loved
  genres, favourite genres, directors, actors and decades.
- **TV series**: mark a series seen in full or by seasons and rate it; watch time counts toward
  Stats.
- **Admin**: curate titles, add from Wikidata, run maintenance jobs, manage profiles and restore backups.
- **For other programs**: a [public API](#use-cinematch-in-your-own-application) with no key, and an
  [MCP server](#use-cinematch-from-an-ai-assistant-mcp) for AI assistants.
- **A drawn scene for every film**, made in the browser from its genre, year and tone. As it comes, the app
  has no posters and downloads no images; [film images from TMDB](#film-images-from-tmdb) are an optional layer.
- **Light and dark themes**, a phone layout, installable as a PWA.
- **No account, local data.** The profile is anonymous and bound to a signed cookie on your
  device. The fonts and icons ship with the app, so no page asks another host for anything.

## How the algorithm works

```mermaid
flowchart TD
  A["Mood button<br/>or free text"] --> B["Parse<br/>rules + local embedding"]
  B --> C["Candidate filter<br/>runtime, company, seen, hidden"]
  C --> D["Semantic vectors<br/>bge-base-en-v1.5, pgvector"]
  D --> E["Mood fit<br/>4 axes + genre buckets"]
  E --> F["Taste vector<br/>loved and rated films"]
  F --> G["Ranking<br/>weighted score + MMR"]
  G --> H["Five picks<br/>with reasons"]
```

| Stage | What happens | Code |
|---|---|---|
| Parse | Rules read the runtime ("under 2 hours"), the company, "like *film*" and words like "documentary". Remaining words match by meaning; a mood needs both a clear lead and a matching cue or genre. | `src/server/parse-text.ts` |
| Candidate filter | Hard filters as SQL: runtime limit, company and viewer-age suitability, no films you saw, hid or disliked. | `src/server/candidates.ts`, `src/engine/filters.ts` |
| Semantic vectors | Every film's text (title, description, genres, directors, plot) is a 768-dimension vector from `bge-base-en-v1.5`, computed on your machine at setup. Retrieval uses pgvector inside PGlite. | `src/data/embed/`, `src/server/candidates.ts` |
| Mood fit | Four mood axes (tone, pace, intensity, complexity) and mood fits come from `catalog/film-tags.jsonl`. Films without tags use the zero-shot fallback. | `src/data/axes/`, `src/engine/moods.ts` |
| Taste vector | Loved films, legacy ratings of 8 or more and the watchlist add up to a taste vector; dislikes pull it away. It was OK excludes a film without tuning taste. Taste reaches half its weight at two ratings. | `src/server/profile.ts`, `src/engine/weights.ts` |
| Ranking | A weighted score of taste, mood, quality, popularity and content similarity, then maximal marginal relevance for variety, with at most two films per series or primary genre. | `src/engine/score.ts`, `src/engine/mmr.ts` |
| Reasons | Every pick carries structured reason facts ("close to a film you loved", "fits the mood"). Templates turn the strongest one into a line on the card, or two words for how the film feels. No two of the five cards say the same thing. | `src/engine/reasons.ts`, `src/server/reason-line.ts` |

The engine in `src/engine/` is pure: no database, model, network, clock or randomness. The same
input gives the same five films. `src/server/recommend-service.ts` wires the parser, the
candidates and the engine together for the API.

**Fresh** marks a film released in the last 24 months. The mark does not change its rank.
Mood buttons still use the same ranking rules.

For films with the same title, popularity (Wikidata sitelinks) decides the order.
Among films within 10% of the highest sitelink count for that title, acclaim decides.
"Ghost in the Shell" (1995) now comes before the 2017 film.

**The reason line starts with a film fact:** a film you loved that it resembles, or its director. At
most two cards share a word set, and no word restates the chosen mood. Open "More about this film"
for the full reasons, plot and sources; "Seen it" asks for a rating. A card names one genre:
Animation for an animated film, else the primary genre.

Rating packs put primary-genre films first and allow one film per franchise; Animation uses its
bucket, with family films only for a Kids-only profile.

An in-memory similarity-scale cache reuses calculations without changing picks: the measured warm
median with 30 ratings fell from 2,932 ms to 165 ms; the taste vector still updates on each request.

**The age layer is optional.** With no year of birth, rankings and scores are unchanged.
For minors, suitability rules apply to every request, the default Taste grid and theme packs.
Below 13 the child rule below applies; from 13 to 17, known age ratings take priority over a
low-intensity, non-horror proxy for unrated films.
No viewer under 18 gets a film with a tag age above their own, whatever its rating; at 13, 15 and
17 this hides 1,766, 957 and 429 more films. Age uses the current UTC year minus the birth
year minus one, so it does not assume a birthday has passed. Generic mood requests get a mild
boost for films from ages 8–30 and a penalty for much older films. Children also get a small
preference for lower complexity and a livelier pace. The weights are 0.1 for era and 0.05 for
the child mood prior; both halve after 10 taste-shaping films (loved, disliked or watchlisted).
Children also lean to family genres: a film with no family, animation, comedy, adventure,
fantasy or music genre loses 0.25, which does not shrink with ratings. It ranks such films after
the family-leaning ones and removes none. The priors reorder only the well-fitting set, not the
mood fit. A seed, genre, topic, or text naming
anything beyond moods, feel and constraints gets no prior. The era reason appears only when
the era term brought the film into the top picks; it names neither an age nor a birth year.

**About you is an optional starting point.** Never genres are hard filters on picks and Taste
films, except already-rated Taste films. Gentle keeps intensity levels 1–2 of 5; Some tension
keeps 1–4; Anything adds no ceiling. The ceiling applies only to requests without a named topic,
not to the Taste grid. Films without intensity data use a genre fallback.

Loved genres and eras add small ranking terms on these generic requests, without changing mood
fit. Each starts at 0.1 and fades by `10 / (ratedCount + 10)`: half at 10 taste-shaping films and
one fifth at 40. Here `ratedCount` counts films with a non-zero taste weight, including watchlist
marks, not neutral OK ratings. Stated eras replace the age-derived era term; the child terms and
suitability rules remain. Taste starts with loved genres and eras, then fills from the usual list;
loved themes come first. Up to three favourite films become ordinary Loved it ratings.

**Never genres are strict.** Naming a genre lifts only that genre's never filter; a seed lifts
only its own genres. A film with any other active never genre still fails. A named topic disables
the ceiling and stated score terms, but the viewer's age rules always hold. A stated reason
appears only when the loved-genre or era term brought the film into the picks.

**With kids is a hard family filter.** A tagged film needs a family flag, a tag age of 7 or lower,
no rating above PG, no horror or war genre, and intensity below level 5. A film tagged from text
alone also needs a family genre or a G or PG rating. The fallback for films without tags
does not apply to fresh films in With kids or for viewers under 18.
For children, the higher of the tag age and rating age must fit the viewer's age. Under 10,
the family signal is required too. Horror, war and intensity level 5 stay out below 13.
When too few films fit a mood, close moods can fill the list. The note and each fill card say so;
the family limits stay in force. This is not a parental control.

Stated eras choose the lead and at least 4 of the first 5 picks when enough of the 90 best-fitting films
keep the caps; other generic picks spread across eras.
With "Some tension" the lead is a calm film (intensity levels 1–3) when those 90 hold one, first one in the stated eras.
The caps on an era, a genre and a series give way, in that order, before a page holds fewer than five films.
"Like X" uses shared moods and audience age for tagged seeds; its similarity share is 0.35.
Films that keep at least half of the genres of X stand first, drama left out unless it is the only one; other close films fill the list.
When the first read of neighbours holds too few of them for five cards, the engine reads on through the
closest tenth of the catalogue.

Mood axes, moods, a family flag and a minimum age come from offline tagging.
The tagger used its own knowledge and the stored Wikipedia excerpt. No human reviewed these tags.
Of 12,584 films, 3,992 have text-only tags in the committed file. The same offline tools
tagged all 56 additions from text. A second tagger rated the films relevant to children.
The minimum age is an estimate, not a rating.
A second independent tagger checked 300 films. Weighted agreement was 0.853 for tone, 0.754 for pace,
0.672 for intensity and 0.525 for complexity; family agreement was κ 0.959.

One threshold failed on the first validation: intensity differed by two or more levels for 19 of
300 films, against a limit of 15. The pre-registered remedy ran once. Films tagged from text alone
were tagged again with the full plot section where available. The second validation passed at
the limit: 15 of 300. The rubric and thresholds did not change.
For the first pass, delivery of each film's text to the tagger was not verified. Its rows remain
only for films the tagger marked as known. For the second pass, delivery of every part of every
batch is recorded.

A single About-you company answer presets Tonight's Watching chip: Kids selects With kids,
Partner selects As a couple, and Alone or Friends selects Solo. Several answers leave Solo.
Changing the chip affects this visit only. With kids applies the filter without a second lean;
As a couple applies only the stated partner lean. An explicit Solo removes every company lean.
Without an explicit company and with a Solo preset, the stated partner and friends leans remain,
and Kids among several answers adds half of `aboutKids` (0.08). A kids reason line appears only
on a family film that the lean brought into the picks, never for the With-kids filter alone.

**Typed requests show what was read.** People, film titles, series, eras, pace and negation words
stand as chips under "Understood as". The remove mark of a chip takes that part back and asks again;
the rest of the sentence stays. Words the catalog has no fact about, such as "silent" or "with
subtitles", are named as not used, and so are dropped phrases. Series get a search link, not film
picks. Text that was not understood gets a search link; a near title offers a correction instead of
silently choosing a film. Other words can match by meaning. A negated genre ("not a western", "no
romcoms") leaves that genre out of the picks; its chip says Without. It is checked against what the film is, not only
against its ranking genres: a "romantic comedy" is a romance too, and a film that Wikidata calls animated, or
whose article defines it as one ("is a 1999 American animated film"), is animated. From the article only the
film's own defining phrase counts: in the first sentence, the words from "is a" to "film". These wider kinds are a
best effort: a film can miss a kind, and then a genre you left out can still let it through. The article never
removes a film for a kind that this phrase does not state. The lists of new releases follow the
same rule; a release outside the catalog has only the genres of its feed. The `kinds` step of the setup stores these wider kinds;
in a catalog from before it, run `npm run setup -- --only kinds`. They only leave films out. They never
rank a film or bring one in.

**A typed condition holds.** A country ("from Japan", "nothing American"), a language ("in French"), a
genre left out, a time limit and "less widely known" are read by one fixed grammar, and no pick breaks
one. Each is an item of its own that can be taken back alone. A refusal holds for its whole list: "no
westerns, musicals or horror" leaves out three genres. Each country or language left out has its own chip,
and one can come back while the others stay out; a list of wanted ones ("Danish or Swedish") is one chip. A limit in the text and the same limit in the
form are two items; so are "for the kids" in the text and "With kids" in the form. "Under 90 minutes" means 89 at most. "Less widely known"
is a control of the filters too, and after 20 rated films it is offered under the picks. A film
without a stored country or language passes no condition on it. "Russian" includes the Soviet Union,
and the chip says so.

**No word of a refusal is read as a wish.** A refusal goes from its negation word ("not", "no", "nothing",
"without", "anything but") to the end of the clause: a comma, a semicolon, a full stop, "but" or the end of the
text. "And" and "or" stay inside, and so does a comma of a list that goes on to an "or". Inside it only a refusal that the grammar
knows whole applies. Every other word there is named above the films as not used. So "no horror and a
comedy" leaves horror out and names "a comedy" as not used: write "no horror, a comedy" for both. The scope is
defined once, in `src/server/negation-scope.ts`; the few forms that refuse less than their clause, such as "a
not too scary Japanese thriller", are listed there.

**No answer names a film the age rule refuses.** For a profile under 18, a title inside a refusal ("nothing
like …") is shown as "…" (`src/server/refused-titles.ts`). The examples and hints of the pages name no film.

**When fewer than five films fit, the page says so.** It shows the films that fit, says how many they are and
names each limit of the request. A tap on a limit asks again without it. No limit leaves
without a tap, and the age rules and never genres of a profile are never offered.

**A request folds over its films.** On a phone the moods, the text field and the limits fold into one
bar when the films arrive; a tap on it opens them again. A laptop keeps them beside the films. A new limit
asks again at once, and a failed request leaves the last films on the page.

**"Show five more" gives the next page.** A full page offers five more films with the same limits and
no title repeated from earlier pages. Asking the same request again also advances when a next page
is available. A changed limit starts at the first five of the new list, also when the chooser is still open. A tap on
a limit that already holds changes nothing. Back to the first five restarts the request; rejected films stay out. When no film
remains, the page says so and offers a restart.

**No LLM at run time.** The default path uses rules, local embeddings and templates. Two optional
layers exist and are **off by default**: an LLM that parses free text and rewords reasons, and
TMDB display data (ratings and film images). TMDB data never reaches a model or the ranking.

## Quality

The earlier comparison measured Precision@5 and coverage for arms A–D.
Arm D had 12,528 films.
A is the starting catalogue; B adds catalogue changes; C adds tags; D adds the ranking rules.
The old-label scores are report-only. They do not set the gate.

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
```

Bootstrap lines show the D minus A difference and its interval.
All arms and sets have pooled coverage 1.000. The A–D evaluation passed.
No With-kids pick exceeded the checked limits. The first score failed only that property;
the stricter tag-age rule removed the two films before the final score.
The judging rounds covered 637 pairs plus 60 controls, then 13 pairs plus the same controls.
Control agreement was 53 of 60 (binding); round 2 was 51 of 60 (report-only).
See [Evaluation as built](.docs/plans/2026-12-03-catalogue-axes-plan.md#evaluation-as-built).

### Typed conditions, eras and seeds

Precision@5 went from 0.854 to 0.838 on the main set and from 0.740 to 0.730 on the relevance set; the mood set stays at 0.933.
All of it comes from the queries whose rule changed on purpose.
Their 95 picks have 25 films without a label, none before, and an unlabelled film counts as a miss.
No label was added after the picks were seen.
The checks of this change are in `eval/usability/result.json`.

### Fresh films

Arm E adds 56 films to D, bringing the catalogue to 12,584. Precision@5 was unchanged
on every set. Of 92 golden queries, 86 kept the same five picks. Four got one different film,
among them the Adrenaline and Scary buttons, and two changed only the order. None of the 12 moods
showed a fresh film in the first two cards. The target was at least 10 of 12.

Arm F tested putting a matching fresh film on the first or second card. The minimum
allowed lower bound for the mood Precision@5 difference from D was -0.05.

| Experiment | Fresh cards in the first two slots across all moods | Lower bound |
|---|---|---|
| F, minimum mood fit in the candidate set | 11/24 | -0.058 |
| F, median mood fit (the only planned retry) | 9/24 | -0.083 |

Both attempts failed. The preset failure rule required removal, so **E ships, not F**.
Testing `moodTaste` at 0 and 0.2 did not improve mood precision. It stays at 0.1.
See the [fresh film evaluation](.docs/plans/2026-12-22-fresh-films-plan.md#evaluation-as-built).

Different judges assessed the 650 earlier pairs and the 93 new pairs in separate rounds.
In the binding round for the new pairs, 52 of 60 hidden controls agreed with earlier labels.
Treat these provisional labels as a regression check, not an independent benchmark.
Unlabelled picks count as misses.

### Age prior

The current checks pass P1 (suitability), P3 (explicit-request equality) and P4 (family-leaning
child picks); these block the full gate. P2 reports the release-year shift and remains report-only.
Suitability means passing the app's rule, not a human assessment of each film. The child rule now
uses the strict family signal; the teen rule also reads the tag age. The report is `eval/reports/age.json`.

### About you

The [trust plan](.docs/plans/2026-12-03-trust-picks-plan.md#api-and-engine-as-built-part-a)
records the current checks with `aboutKids = 0.08`. A1–A6 and A9–A16 pass and block the full gate;
A7 (era shift) and A8 (company lean) are report-only. A10 checks the Kids-only preset's family
share of 1.00 and that explicit Solo adds no kids lean. A12 allows the kids reason only on family
films. A15 checks that company counts once; A16 checks that the next page repeats no film and
keeps the limits.

A13 checks the soft lean: Parents' mood fit is 0.886 with answers and 0.905 without, a ratio of
0.979 against the 0.9 floor. The Kids-only hard filter's mood fit, 0.721 / 0.847, is report-only.
Golden scores are 0.650 / 0.560 / 0.433. The identity snapshots stay unchanged; kids rows are
checked by property, and every other row still matches its snapshot.

### New releases and Coming soon

Tonight ends with three new films, and `/new-releases` holds the two full lists: films first released in
the last 8 weeks, and films expected in the next 90 days. Both are worldwide and hold at most 100
films, those with the most English Wikipedia article views over 7 days. They say when a film first came
out. They are not a cinema programme: no source here holds showtimes, so a film in the list can have left
the cinemas, and an older one can still be there.

The lists stand beside the catalogue. They do not change the five picks, and most of their films are not
in the catalogue. Such a film opens a panel of facts with no rating and no reason. "For your taste"
orders the films that are in the catalogue and says how many were compared.

Fill the lists once a day:

```bash
npm run releases:refresh
```

A schedule is up to you. This crontab line runs it at 06:30 on a machine whose clock is in UTC; the
article views of the day before are ready after about 06:00 UTC:

```text
30 6 * * * cd /path/to/cinematch && npm run releases:refresh
```

With the server running, the command submits the job to it. Admin has the same job, **Refresh new
releases**. A run that fails keeps the last good lists. Each list shows the day of its data, in UTC,
and says when that day is more than 2 days old.

- **Sources.** Release days, places and the gross come from English Wikipedia infoboxes and from Wikidata
  statements. When both date the same country, the infobox day counts.
- **The day is the first reported one.** Both sources can miss an earlier opening. Four films of the
  first check opened 1 to 7 days before the listed day. Festival days are shown, but do not count.
- **"Cinema release" needs evidence:** a stated theatrical release, or a gross. It means that the film ran
  in cinemas somewhere. Without a statement the panel says "Channel not stated".
- **"At home" needs a statement too:** a stated streaming, TV or video release, in any country. It says how
  the film came out, not where it streams now. The page counts the films with no stated channel, because
  nothing is known about them. With both filters on, a film must have both kinds of release.
- **Age.** A profile under 18, and With kids, see only films with a suitable age rating, so their list is
  short. "Coming soon" is empty for them, because upcoming films have no age rating yet.

### Typed requests

"New", "recent", "latest" and a release year limit picks by release date.
Adjectives and commas may stand between "new" and the genre ("new French comedy", "a new, funny film").
A refused year ("no films from 2025") and an open range ("up to 2000") are named as not used.
The word lists are fixed: "a new Lisbon thriller" sets no limit.

A request goes again with `drop`, the parts to leave out: the server reads the same text, then
takes those parts away (`src/server/request-parts.ts`). An id of `understood.conditions`, such as
`country_in:JP`, takes away that one condition (`src/server/conditions.ts`). A length, a company or a
`familiarity` sent in its own field stays. The embedded text does not change. A limit chosen in the form is
cleared in the form itself. When fewer than five films pass, the page shows them, says how many they are,
and offers each limit for removal (`understood.limits`); no limit leaves by itself. The words the catalog
knows nothing about are a fixed list in `parse-text.ts`: they are only named and change no pick.

The app, the public API and `npm run recommend` answer the same request with the same picks. `--text` is
read as in the app, so a company in the text wins over `--company`.

`npm run eval:usability` holds the registered checks of the typed conditions on a copy of the catalogue:
`--guard` compares the picks with the frozen lists, and `--check` asks 923 requests and tests every pick
against the stored facts. It asks through the path of the app, with a test profile. The last numbers are in `eval/usability/result.json`.

`eval:text` uses fixed labels. X1–X7 block `npm run eval:gate`; X8 reports the cinephile requests.
These are measured readings, not a claim that every request is understood.

| Check | Result |
|---|---|
| X1 people | Surnames 24/24, full names 4/4, no person 23/23 |
| X2 titles | Right 46/49, wrong 0, series as film 0, false seeds 0/16, misses 3, did you mean 1/3 |
| X3 moods | Right 18/42, wrong 0, dropped though acceptable 4, rightly none 20 |
| X4 phrases | 77/77 |
| X5 bounds | 181/181 picks of 38 bound cases |
| X6 unread | Unread probes stay unread; golden read 18/18, mood texts read 22/22 |
| X7 frozen | 35/35 unchanged |

Moana and Inside Out, which several films share, read as the best-known film. Arival, Casablanka
and Inceptoin are missed titles; one of the three gets the right correction. "nothing too long"
also gets a close film suggestion, but no picks until the person accepts it. A title typed alone in its original
language reads as the film's own title: "Le Salaire de la peur" gets the picks of "The Wages of Fear".
A romanised title the catalogue does not store, such as "Sen to Chihiro no Kamikakushi", is not read.

Reproduce the rule checks on a catalog copy:

```bash
npm run eval:age -- --dir <catalog-copy>   # age P1, P3 and P4: OK; P2 report only
npm run eval:about -- --dir <catalog-copy> # about A1-A6, A9-A16: OK; A7, A8 report only
npm run eval:text -- --dir <catalog-copy>  # text X1-X7: OK
npm run eval:reasons -- --dir <catalog-copy> # reason lines of every mood, no repeats: OK
```

## Quick start

Requirements: Node.js 22.13 or newer and npm. No Docker, no keys. The first full build downloads
the embedding model (about 110 MB) and fetches data from Wikidata and Wikipedia; the plot step
alone takes about 45 minutes on the first run. Plan for about 700 MB on disk: about 440 MB for
the catalog, 130 MB of response cache and the model.

```bash
git clone https://github.com/Vitalini/cinematch.git && cd cinematch
npm ci                 # dependencies and the git hooks
npm run setup          # model + catalog into data/ (resumable; stop and rerun at any time)
npm run dev            # http://localhost:4310
```

Want to try it fast? `npm run setup -- --limit 300` builds a 300-film sample first.
`npm run setup -- --status` prints one line per step. On a phone on the same network, open
`http://<laptop-ip>:4310`. For another port, set `PORT`: `PORT=4321 npm run dev` (also for `npm run start`).

From the command line, with no server:

```bash
npm run recommend -- --mood cozy --max-runtime 100 --company couple
npm run recommend -- --text "dark thriller under 2 hours"
npm run recommend -- --like "Mary Poppins" --modifier shorter --company kids
```

<details>
<summary><b>Optional layers: TMDB display data and the LLM</b></summary>

<br>

Copy `.env.example` to `.env`; each variable there has a comment. Without these variables the app
behaves exactly as with no keys, and each command prints `SKIP: <reason>` and exits 0.

| Layer | Turn it on | What it adds |
|---|---|---|
| TMDB ratings | `TMDB_API_TOKEN`, an approved TMDB logo saved as `public/tmdb-logo.svg`, then `npm run tmdb:enrich` | a TMDB rating in the film details, with the TMDB credit |
| Film images | on with the TMDB layer; `FILM_IMAGES=off` turns them off | TMDB backdrops in the wide places and posters in the small ones, with the TMDB credit on each page with film pictures. A film without an image keeps its drawn scene. See [below](#film-images-from-tmdb) |
| Where to watch | on with the TMDB layer | the services of a film in your region, in the film details, with the JustWatch credit. See [below](#where-to-watch) |
| LLM wording | `ANTHROPIC_API_KEY` and `LLM_ENABLED=true` (`LLM_MODEL`, default `claude-haiku-5-5`; `LLM_DAILY_CALL_CAP`, default 300) | the server reads the feel, the seed and the company of a text with the LLM (never a limit) and rewords the first reason line of each pick |
| LLM tagging | `ANTHROPIC_API_KEY` and `LLM_ENABLED=true` (`TAG_COST_CAP_USD`, default 10), then `npm run tag:haiku` | mood axes and mood fits from the Message Batches API instead of the zero-shot tagger |

- **TMDB data** is display-only: it never reaches the embeddings, the mood axes, the ranking, the
  reasons, the evaluation, an LLM prompt or the public API. A lint rule and tests enforce this.
  `TMDB_DISPLAY=off` hides all of it, the rating and the services too, while the token stays set. The
  enrichment then asks TMDB for nothing.
- **Your own TMDB agreement**: without a token the layer is off. Each person who turns it on uses
  their own token, under their own agreement with TMDB, and TMDB asks for a separate agreement for
  commercial use. TMDB has not reviewed or approved this application. Read the
  [API terms of use](https://www.themoviedb.org/api-terms-of-use) first: they bar use in connection
  with machine learning and AI applications, and CineMatch ranks films with a local model that gets
  no TMDB data. TMDB staff wrote in their public forum how they read that rule
  ([1](https://www.themoviedb.org/talk/6ac6e8dcdb64b82dfdf5eba7),
  [2](https://www.themoviedb.org/talk/6ac52980139e3595c9d6817c),
  [3](https://www.themoviedb.org/talk/6a15289d321e33029fc21e56)), and about
  [a local cache of images](https://www.themoviedb.org/talk/5accf23b0e0a267f9a00fc6d). A forum post
  does not change the terms.
- **What TMDB can see**: the address of your server, the films the enrichment asks for and, unless film
  images are off, which image files the server fetched, each usually once in 150 days. That is a weak hint
  of which films people here looked at. The browser never asks TMDB. No rating of
  yours, answer, profile, region or cookie is sent. When you open the link of a credit, your browser opens
  a page of TMDB; the link names the film, never your region.
- <a id="film-images-from-tmdb"></a>**Turn on film images**: for non-commercial use, with your own token.
  1. Get an API Read Access Token from your own TMDB account and accept TMDB's terms there. Set it as
     `TMDB_API_TOKEN`.
  2. Save an approved TMDB logo as `public/tmdb-logo.svg` **before** the server starts: a file that
     comes later is not served until a restart. The repository does not hold the logo. Without it no image shows.
  3. Run `npm run tmdb:enrich`. It asks TMDB for the rating and the image paths of the films. It downloads
     no image. A running server with its admin on does the work itself, as the job `tmdb-enrich`.
     Only the server reads `.env.local`. A command in a terminal does not: put `TMDB_API_TOKEN` in the
     environment of that terminal, else the command prints `SKIP` and stores nothing. The same holds for
     `DATABASE_URL`, and for the `ADMIN_TOKEN` of a running server.
  4. Open the app. The server fetches an image when a page first needs it. The browser asks only your
     server. When the image host is slow or fails, the film keeps its drawn scene.

  Series, new releases outside the catalogue and the open film of New releases always keep their scenes. To turn the images off, set
  `FILM_IMAGES=off`; to hide the rating too, `TMDB_DISPLAY=off`. Then restart the server. Neither deletes
  what is stored.
- <a id="where-to-watch"></a>**Where to watch**: the film details name the services that stream, rent or
  sell the film in one region. TMDB gets this data from JustWatch, and every place with a service name says
  so: "Watch data by JustWatch, through TMDB".
  - `npm run tmdb:enrich` stores the services of all regions, so nobody is asked about one film or one region
    later. An installation that had the TMDB layer before must run it once more. Until then no film has the section.
  - You choose the region on the first film. CineMatch does not guess it. It stays in the storage of your
    browser, not in your profile, and goes only to your own server. In development mode (`npm run dev`) that
    server prints each request with its region in its own terminal.
  - The section shows the day of the data. After 30 days the data is not shown, so run the command every 25
    days: it renews all services older than 15 days. "No service known" means that the data names none, not that no service has the film.
  - The services never choose a film. A service name in a typed request sets no limit, and the page says so.
- **What is stored**: the rating, the TMDB id, the two image paths and the services of each film in the database, and
  the image files in `data/cache/tmdb-images`, at most 512 MB. Then the files not used for the longest
  time leave first.
- **How long it stays**: a TMDB row is not used after 180 days, the services of a film not after 30, and an image file not after 150. The
  rows go while a person uses the app, at most once an hour. The rows and the files go at the start of the server, after
  `npm run tmdb:enrich`, after a restore, and after a refresh of the new releases that the server runs. A server
  that runs for months with none of these needs a restart to delete old files. Run `npm run tmdb:enrich` again to renew ratings over 150 days old and
  services over 15 days old.
- **How to remove it**: `npm run tmdb:purge` deletes all rows and image files at once; with a Postgres database, stop the
  server first. A browser can keep an image for one more day, and a backup made earlier still holds
  the rows: delete those backups too. The command needs no TMDB token, and it does not read `.env.local`
  either: step 3 says what that means for `DATABASE_URL` and `ADMIN_TOKEN`.
- **LLM wording** has a 4-second timeout, no retry and a daily call cap. On any error the request
  falls back to the rules and templates. A reworded line that mentions a film, person or figure
  outside the pick's own facts is dropped.
- **LLM tagging** stops before a batch whose projected cost passes `TAG_COST_CAP_USD` and resumes
  an open batch after an interruption.

</details>

<details>
<summary><b>Setup steps, rebuilds and reports</b></summary>

<br>

`npm run setup` runs these steps in order. Each step records its status in the database, and a
finished step is skipped until an earlier step changes. `--only <step>` and `--from <step>` pick
steps; `--force` reruns them; `--prune` removes stored films outside a new selection.

| Step | What it does |
|---|---|
| `model:fetch` | downloads `Xenova/bge-base-en-v1.5` (q8, about 110 MB) into `.cache/models/` once |
| `ingest` | films, people and genres from the Wikidata Query Service |
| `plot` | the plot section of each film's English Wikipedia article, one page per request; about 45 minutes on the first run, cached afterwards |
| `text` | the Wikipedia lead and the model text: title, year, description, genres, directors, then the first 250 words of the plot, or the lead |
| `embed` | one 768-dimension unit vector per film, computed locally; texts over 512 tokens are cut to fit |
| `axes` | zero-shot mood axes, mood fits and the family flag |
| `derive` | quality and popularity percentiles and one centroid per mood |
| `series` | about 3,000 notable TV series with their cast; about 5 minutes on the first run |

```bash
npm run setup:fixture                   # the 48-film fixture into data/pglite-fixture
npm run catalog:reconcile               # film count, runtime and genre coverage
npm run text:report                     # share of films with a full lead
npm run embed:report                    # every film text has a current vector
npm run axes:report -- "Die Hard"       # axis values of named films
```

Requests to Wikidata and Wikipedia are serial, carry a User-Agent that names this repository,
honour `Retry-After` and stop after three rate-limit responses in a row. Responses are cached in
`data/cache/`. Stop the server before `npm run setup` or an evaluation: PGlite allows one process
per data folder.

</details>

<details>
<summary><b>HTTP API</b></summary>

<br>

| Route | Does |
|---|---|
| `POST /api/v1/session` | starts the anonymous profile of this browser and sets its cookie; with the cookie of a stored profile it changes nothing. Send `content-type: application/json`; a page of another origin gets 403. No other route starts a profile |
| `POST /api/v1/recommend` | `{ moodId?, text?, maxRuntimeMin?, company?, familiarity?, seed?, k?, exclude?, drop?, taken? }` → five picks with reason lines; `familiarity: "less"` keeps only less widely known films, up to a fixed bound; `taken` lists the `whyKey` of the cards that stay, so a new card says something else; `drop` lists parts of the request to leave out, such as `runtime` or `newer`; `company` is the one the text names, and the form changes its own field; `understood.typedKids?` is true when the text itself asks for a film with kids; `understood.unknown?` names words that set no limit; `understood.limits?` lists, when fewer than five films fit, each limit that can be taken away; `understood.without?` lists active never genres and `understood.ceiling?` reports the intensity ceiling. Without a profile the picks are not stored and `requestId` is `null` |
| `POST /api/v1/recommend/changed` | `{ requestId, ratingsBefore }` → `changedByRatings`: the shown films that the same request does not give with the earlier ratings; ranks only, stores nothing |
| `GET /api/v1/search?q=&limit=` | films, series and the titles of matching people, with the profile's seen state and rating |
| `GET /api/v1/stats` | counts, time on films and series, ratings, favourites, decades and a 12-month timeline |
| `GET /api/v1/films/search?q=` | up to eight films by title, for the onboarding and seed pickers |
| `GET`/`POST /api/v1/onboarding` | films, ratings, minMarks, birthYear, about and ordered theme offers; `refused` names the films that stand there only for their rating, because the age rule refuses them; `?pack=<themeId>` loads a pack without never genres; POST saves ratings |
| `GET /api/v1/fresh?window=now\|soon&audience=family\|teen` | films by first reported public release: `now` holds the last 56 days, `soon` the next 90, at most 100 each, with days, countries, channels, article views and an age tag. `now` does not mean that a cinema shows the film today. The same for everybody: no cookie, an `ETag`, cached for 5 minutes |
| `GET /api/v1/profile/fresh?window=&company=&order=views\|taste` | the same lists for the profile, with its age rule, its lists and its never genres; `company` takes `any` too, and without it the server applies the "About you" preset; `taste` orders the catalogue films of `now` |
| `GET /api/v1/badges` | rated and loved progress for each visible theme |
| `POST /api/v1/reactions` | `{ filmId, kind, rating?, requestId?, tapId? }` with kind `watchlist`, `seen`, `watched`, `not_this`, `hide`, `love` or `dislike`; the latest reaction per film wins, and a rating still counts under a later `watchlist`. `watched` marks a film as seen without a rating; on a film already seen it writes nothing. A `tapId` that came before writes nothing again. The answer holds `state`, the marks of the film, and `changed` |
| `DELETE /api/v1/reactions` | `{ filmId, list, tapId? }` takes a film off `watchlist`, `history`, `hidden` or `not_this`; `{ undo: tapId }` takes back exactly what that request did, once, or answers 404 `unknown_tap`. While a later removal holds the mark it answers 409 `removed_since`: take that removal back first |
| `PUT`/`DELETE /api/v1/series/watch` | marks a series seen in full or by seasons and rates it, or un-marks it |
| `GET /api/v1/profile/lists` | watchlist, history, hidden and "not this" films, and watched series |
| `GET`/`PATCH`/`DELETE /api/v1/profile` | GET returns summary, birthYear and about; PATCH replaces either or both (null clears); DELETE deletes the profile, its marks and its request log, and leaves the cookie, which then opens nothing |
| `GET /api/v1/health` | film and series counts and the language-model state |

A profile starts with the first mark or answer, not with a visit. Without one, the routes that read
answer as for a new visitor, store nothing and set no cookie. A route that saves answers 409
`no_profile` and stores nothing: call `POST /api/v1/session`, then send the request again with the
cookie. `cookie: true` in that answer means that the cookie is valid and its profile was deleted. A
request that only removes something answers 200 and removes nothing; a PATCH that only clears is one. At
most once an hour, a new start also deletes the profiles that hold nothing and were not seen for a day.

Known limit: a save that crosses a reset made in another tab, within the time of one request, can be lost
with the old profile. It can also start one more profile, for example when the browser has no room to store
the mark of the reset. When the browser refuses only the cookie of the profile, two saves close together can
start two empty profiles. Nothing of this reaches another person.

Known limit: the server keeps the last 2000 changes of marks in its memory for Undo. After a restart, or
after 2000 later changes, an Undo answers that the change is not known, and the marks stay. "Try again"
after a restart is a new change: a clear whose answer was lost then also removes a rating made since. A
clear of a rating removes all ratings of that film, also one made in another tab; its Undo brings them back.

Known limit: marks are sent one after the other, and a mark that still waits lives only in its page. A
reload or a closed tab before its turn loses it, although the page showed it.

Known limit: a second tap on a rating clears it. When the answer to the first tap was lost, the second tap
sends nothing and the film shows no rating, but the server can hold it. "Try again" or a reload shows it.

A proxy must pass the `Host` of the browser with its port, or name it in `X-Forwarded-Host`. With another
host, `POST /api/v1/session` can answer 403 `cross_origin`, and a new browser cannot save.

PATCH accepts `{ birthYear?, about? }` with at least one key. The year is an integer from 1900
through the current UTC year, or null. An `about` object requires all five fields:

```ts
{
  watchWith: ['partner'],        // alone, partner, kids, friends
  lovedGenres: ['comedy'],       // at most five, kept in chosen order
  neverGenres: ['thriller'],     // disjoint from lovedGenres
  eras: ['1990s_2000s'],         // classics, 1970s_80s, 1990s_2000s, 2010s_now
  intensity: 'gentle'            // gentle, some_tension, anything, or null
}
```

Genres are action, comedy, drama, science_fiction, horror, thriller, romance, animation,
documentary, crime and fantasy. Lists cannot contain duplicates; empty lists and null intensity
mean no answer. All-empty answers become null. Watch company, never genres and eras use fixed
list order. Unknown keys and invalid values return 400 with issue paths. PATCH returns only the
count summary, never the answers or year. A never-genre pack returns 404. Admin profile rows
add only `aboutFilled`, not answer values. Favourite films use `POST /api/v1/reactions` with
`kind: 'love'`, not a new profile field.

```bash
curl -s -X POST localhost:4310/api/v1/recommend -H 'content-type: application/json' \
  -d '{"moodId":"cozy","maxRuntimeMin":100,"company":"couple"}'
```

</details>

## Use CineMatch in your own application

Another program can ask CineMatch for films at `/api/public/v1/`. The answer depends on the request
alone: the API reads no profile, sets no cookie and stores nothing. It needs no key. Your program
keeps the ratings of its users and sends them with each request.

| Call | Gives |
|---|---|
| `POST recommend` | picks for a mood or for a wish in plain English |
| `POST similar` | picks like one film, by title or id |
| `POST fresh` | picks of the last two years, or among the last cinema releases |
| `GET films/search` | films by title |
| `GET films/{id}` | the facts of one film |
| `GET openapi.json` | the OpenAPI description, also in [`docs/openapi/public-v1.json`](docs/openapi/public-v1.json) |

Films have [Wikidata](https://www.wikidata.org/) ids, such as `Q20382729` for *Arrival*. Three
examples against a server from the [Quick start](#quick-start):

1. A mood:

```bash
curl -s localhost:4310/api/public/v1/recommend -H 'content-type: application/json' \
  -d '{"mood":"cozy","maxRuntimeMin":120}'
```

2. A typed wish with a taste. `loved` and `disliked` steer the picks; no film of `taste` comes back:

```bash
curl -s localhost:4310/api/public/v1/recommend -H 'content-type: application/json' \
  -d '{"text":"a funny film under two hours","ageBand":"adult","taste":{"loved":["Q484048"],"seen":["Q25043"]}}'
```

3. A search for the id, then the facts:

```bash
curl -s 'localhost:4310/api/public/v1/films/search?q=arrival'
curl -s localhost:4310/api/public/v1/films/Q20382729
```

**New films.** `POST fresh` picks films released in the last two years; `mood` is optional. With
`"cinemaRelease": true` it picks among films first released in the last 56 days that a source reports
in cinemas in some country. That is no cinema programme: it does not say that a cinema shows a film
today. New films that the catalogue does not have yet are left out, so the list is often short.
`npm run releases:refresh` updates it.

**More picks.** Send the ids you have shown in `exclude`. It takes 100 ids, and the paging ends
there. A shorter or empty list means that no more films fit. A search has no next page.

**Versions.** `v1` only grows: an answer may get new fields and an enum new values, so ignore what
you do not know. An unknown field in a request is an error. `catalogVersion` names the build of the
film data, and `engineVersion` the ranking rules: when one of them changes, the same request may
give other picks. An edit of a title on the server changes no version.

### Use CineMatch from an AI assistant (MCP)

A host for the [Model Context Protocol](https://modelcontextprotocol.io/) can call the public API
through a small server in this repository. The host starts it as a program and talks to it over
standard input and output. It opens no catalogue: it sends each call to a running CineMatch.

1. Get the code. You need Node.js 22.13 or newer:

```bash
git clone https://github.com/Vitalini/cinematch.git && cd cinematch
npm ci
```

2. Build a catalogue and start the app. The quick way has 48 films, needs no key and no model, and
   answers moods and titles. A typed wish needs the model: `npm run model:fetch`.

```bash
npm run setup:fixture
npm run build
DATABASE_URL=pglite:data/pglite-fixture npm run start
```

   The full way is `npm run setup`, `npm run build`, `npm run start`, as in the
   [Quick start](#quick-start). One running app serves every host.

3. Add the server to the configuration of your host. Many hosts read this form. Write the full path
   of your clone:

```json
{
  "mcpServers": {
    "cinematch": {
      "command": "npm",
      "args": ["--prefix", "/absolute/path/to/cinematch", "run", "--silent", "mcp"],
      "env": { "CINEMATCH_URL": "http://localhost:4310" }
    }
  }
}
```

Keep `--silent`: without it npm prints a banner into the channel of the protocol. For an app on
another port, change `CINEMATCH_URL`.

| Tool | Takes | Gives |
|---|---|---|
| `recommend` | a mood or a typed wish, with an optional runtime, company, release range and taste | picks, each with a reason, and how the request was read |
| `search_films` | a title or a part of it | films with the ids that the other tools take |
| `similar_films` | a film by id or title, and how the picks should differ | the film that was used, other matches of the title, and picks |
| `film_facts` | an id | the facts of one film, with an excerpt and its credit |
| `fresh_films` | an optional mood, or `cinemaRelease` | picks of the last two years, or among the last cinema releases |

Every tool takes `ageBand`, and the [age bands](#age-bands), the limits and the licences are those
of the API.

**Where it works.** `localhost` is the machine or the container in which the MCP server runs.

- The app and the MCP server must share that machine. In a container they need the same network
  namespace: an app outside it does not answer to `localhost`.
- For an app on another machine, `CINEMATCH_URL` is the `https` address of an instance with
  `PUBLIC_API=open` behind a proxy ([Who may call](#who-may-call)). The MCP server refuses plain
  `http` to any other machine, so a taste or a text never leaves unencrypted.
- A host that takes only remote MCP servers cannot start this one.

### Who may call

`PUBLIC_API` in `.env` sets it. Restart the server after a change.

| Value | Who gets an answer |
|---|---|
| `local` (default) | programs and pages on the same machine |
| `open` | every address that reaches the port, and every web page. There is no login. Needs `PUBLIC_API_TRUST_PROXY` |
| `off` | nobody |

`local` is no barrier behind a proxy or a tunnel on the same machine, because the requests they
forward can look local. Before you start one, set `off`, or `open` on purpose.

> [!WARNING]
> `PUBLIC_API=open` opens the public path only, but the screens and `/api/v1/` use the same port and
> have no login. Never expose the port itself. Put a proxy in front that passes `/api/public/v1/`
> alone.

To open the API to others:

1. Give the service its own folder with film data only, not the one with your profile.
2. Set `PUBLIC_API=open` and `PUBLIC_API_TRUST_PROXY=1`.
3. Start the server for this machine only: `npm run build`, then `npm start -- -H 127.0.0.1`.
4. Run a proxy with TLS on the same machine. It passes `/api/public/v1/` alone, writes the address
   of the caller as the last `X-Forwarded-For` entry, and drops cookies. It also limits the
   connections, the time for a body and the total rate.

`PUBLIC_API_TRUST_PROXY=0` is for a server without a proxy. Behind one, all callers would share one
limit.

### Limits

| Limit | Value | Over it |
|---|---|---|
| Calls of one address | 60 in a minute (`PUBLIC_API_RATE_PER_MIN`) | 429 `rate_limited` |
| Calls of all addresses | 600 in a minute (`PUBLIC_API_TOTAL_PER_MIN`) | 503 `busy` |
| `recommend`, `similar` and `fresh` | 1 runs, 4 wait up to 10 seconds | 503 `busy` |
| `films` and `openapi.json` | 2 run, 20 wait up to 5 seconds | 503 `busy` |
| Work on one call | 10 seconds | 503 `busy` |
| Body | 16 KB, sent within 5 seconds | 413 `body_too_large`, 408 `request_timeout` |

A 429, a `busy` and a `maintenance` answer have `Retry-After` in seconds. In `open` mode one address
gets one running and one waiting call for each of the two groups. People behind one address share
its limit, and an IPv6 network (`/64`) counts as one address. A restart clears the counts. The
limits keep one caller from taking the server; they do not protect it from a flood, which is the
work of the proxy.

### Errors

An error is `{ "error": { "code", "message", "issues"? } }`. Read `code`; `message` may change.

| Status | `code` | When |
|---|---|---|
| 400 | `invalid_json` | The body is not valid JSON. |
| 400 | `invalid_request` | A field or a parameter does not fit; `issues` names it. An unknown name counts too. |
| 403 | `forbidden` | The `PUBLIC_API` setting of the server does not allow this caller. |
| 404 | `unknown_film` | No such film, or not for this age band. The answer does not say which. |
| 408 | `request_timeout` | The body did not arrive within 5 seconds. |
| 413 | `body_too_large` | The body is larger than 16 KB. |
| 415 | `unsupported_media_type` | The body is not sent as `application/json`. |
| 429 | `rate_limited` | Too many calls of this caller in the last minute. |
| 500 | `server_error` | The server failed. The message is always the same. |
| 503 | `busy` | Too much work at once, or too many calls of all callers together. |
| 503 | `maintenance` | The database is being restored. |
| 503 | `model_unavailable` | Typed text needs the language model, and it did not load. A mood works without it. |

### Age bands

`ageBand` is `under_10`, `10_12`, `13_15`, `16_17` or `adult`. Without it the band is `16_17`,
and `audience` in the answer says `{ "ageBand": "16_17", "assumed": true }`. Send `adult` for films
for adults. Your program declares the band, and nobody checks it. Some ages are estimates
(`minAge.basis` is `estimate`), and a film without a known age counts by its genres and tags.
**This is no parental control.**

### Licences of the answers

| Fields | Source | Licence |
|---|---|---|
| `id`, `title`, `year`, `releaseDate`, `runtimeMin`, `genres`, `directors`, `cast`, `wikipediaUrl`, `minAge` with the basis `rating` | Wikidata | CC0 1.0 |
| `moods`, `axes`, `fresh`, `reason`, `reasons`, `minAge` with the basis `estimate` | CineMatch | CC0 1.0 |
| `excerpt` in `GET films/{id}` | English Wikipedia contributors | CC BY-SA 4.0 |

CC0 asks for no credit; `attribution` has a line you can show. Whoever shows or stores an `excerpt`
must keep its credit, the licence with its link, the link to the article, and the note that the text
is cleaned and shortened. A changed excerpt stays under CC BY-SA 4.0. The API serves no TMDB value
and no plot text. Titles that you add or edit in the admin show in public answers; hidden ones never do.

## Admin

Open `/admin` on the machine running CineMatch. The admin changes the
running database; stop the server before using a terminal command that opens the same PGlite folder.

| Screen | What it does |
|---|---|
| Overview | Catalog and profile counts, field coverage, model state and the last job |
| Titles | Search and filter films and series; edit facts and film mood axes; hide, reset or delete a title |
| Add title | Preview a Wikidata name, Q-id or English Wikipedia link, then add a film or series |
| Jobs | Add fresh films, refresh series or film facts, grow the film catalog, recompute axes, embed pending titles, prune season items and refresh new releases; show progress and logs, or cancel |
| Profiles | Rename, export or import marks, reset, delete and use a profile on this device |
| Backups | Create, download, delete and restore database copies; manage the folders kept before a restore |

Use **Jobs → Add fresh films** or run `npm run fresh:refresh`. With the server running,
the command submits the job to it. The job first makes a backup of about 420 MB, and CineMatch
keeps the last five. Without a running server, the command makes no backup.
`npm run setup` alone adds no fresh films: run the refresh after it.

The refresh admits films with at least 54,000 English Wikipedia article views over 30 days.
The floor is the rounded median for fresh films already in the catalogue. On 2026-12-23,
only 29 days of counts were available. The refresh added 56 films, bringing the number
of fresh films to 282. A second run that day added 0.

Edits are overrides: source refreshes do not erase them. Hidden titles leave picks, onboarding
and public search but keep old marks. Titles used by evaluation sets cannot be deleted; hide
them instead. Only one job runs at a time. Adding a film without the local model still makes it
searchable; run **Embed pending titles** after the model is available to include it in picks.

### Access

Without `ADMIN_TOKEN`, the admin is in local mode: it opens only for local requests. It checks
the socket peer, Host and forwarding headers; non-local requests get 404. `npm run dev` has local
mode on. A production server (`npm run start`) has it only with `ADMIN_LOCAL=1`: a proxy on the
same machine, such as the nginx default `proxy_pass http://127.0.0.1:4310;`, sends a loopback Host
and no forwarding headers, so every request it passes on looks local. The app has no link
to the admin: open its address.

Set `ADMIN_TOKEN` to at least 24 characters on any deployment, and always when the app is
behind a proxy or tunnel. A shorter token turns the admin off for every request, and the server
logs a warning. Use HTTPS for remote access. With the token set, `/admin/login` is required even on
localhost. Login creates an httpOnly, SameSite=Strict cookie for 30 days; HTTPS also sets Secure.
Log out clears the cookie. Changing the token or `COOKIE_SECRET` invalidates existing sessions.
An admin API request that a page of another site starts (`Sec-Fetch-Site: cross-site`) gets 403,
also a GET.

`COOKIE_SECRET`, or without it the file `data/secret`, also signs the cookie that opens a profile.
Change neither, and copy `data/secret` together with the database folder. With another secret, no
browser can open its earlier profile. The profiles stay in the database, and Admin still shows them.
The server makes a missing file at the start. It does not start with an empty or damaged one, and it
does not replace it: put the file back from the copy.

| Variable | Default and purpose |
|---|---|
| `ADMIN_TOKEN` | Unset: local mode. Set a value of at least 24 characters to require login on every admin page and API call. |
| `ADMIN_LOCAL` | Unset, `0` or `false`: local mode in `npm run dev` only. `1` or `true`: also on a production server. Other values are a settings error. No effect when `ADMIN_TOKEN` is set. Never set it behind a proxy or tunnel. |
| `BACKUP_DIR` | The PGlite folder name plus `-backups`; stores database copies. |

A restore temporarily pauses database access, then resumes automatically. It keeps the replaced
PGlite folder as a pre-restore copy. Downloads are `.tar.gz` archives. PostgreSQL backup and
restore are not available here; use `pg_dump` and PostgreSQL restore tools.

A backup from before a profile was deleted brings that profile back. The browser that deleted it opens
it again, unless it has started a new one. Delete the profile again after such a restore.

### What stays in the terminal

Unlike `npm run fresh:refresh`, the following tasks have no Admin equivalent:

- Full `npm run setup` into a new folder: it needs a separate database and a folder swap.
- `npm run setup -- --prune`: film deletion can remove profile marks and evaluation titles.
  The admin prune job removes season items only and reports out-of-selection films.
- `npm run model:fetch`: downloading model weights is separate from the running model.
- `npm run tag:haiku`: it uses a paid API with its own cost caps.
- `npm run tmdb:enrich` and `npm run tmdb:purge`: these have separate credentials and display-licence rules.
- Evaluation, tuning, golden labels, catalog reports, fixtures and the gate: these are development tools.

Deferred: the Quality tab, backup-file uploads, admin accounts and roles, an audit log,
scheduled jobs, live log streaming, edits to cast and descriptions, and mood axes for series.

## Screenshots

<table>
  <tr>
    <td width="33%"><img src=".github/assets/picks-phone.webp" alt="Picks on a phone: the open film over its scene, with its reason and three actions"></td>
    <td width="33%"><img src=".github/assets/rating-card.webp" alt="An open pick with Loved it chosen from the three ratings"></td>
    <td width="33%"><img src=".github/assets/phone-dark.webp" alt="Stats on a phone: films seen, time watched and the split of ratings"></td>
  </tr>
  <tr>
    <td align="center">One film open, four more a tap away</td>
    <td align="center">Three ratings, one tap</td>
    <td align="center">Stats on a phone</td>
  </tr>
  <tr>
    <td colspan="2"><img src=".github/assets/search-dark.webp" alt="Search for a director's name: his films in rows, each with a small scene"></td>
    <td><img src=".github/assets/series-card.webp" alt="A series opened in Search, marked as seen in full, with Loved it chosen"></td>
  </tr>
  <tr>
    <td colspan="2" align="center">Search by title, director or actor</td>
    <td align="center">TV series with seasons and watch time</td>
  </tr>
  <tr>
    <td colspan="3" align="center"><img src=".github/assets/about-phone.webp" width="390" alt="The first visit on a phone: the cinema street over the first optional questions"></td>
  </tr>
  <tr>
    <td colspan="3" align="center">Optional answers shape your starting point</td>
  </tr>
  <tr>
    <td colspan="3" align="center"><img src=".github/assets/taste-phone.webp" width="390" alt="Taste on a phone in the light theme: films as scenes, each with three ratings on it"></td>
  </tr>
  <tr>
    <td colspan="3" align="center">Rate films and explore theme packs, here in the light theme</td>
  </tr>
  <tr>
    <td colspan="3"><img src=".github/assets/stats.webp" alt="Stats on a laptop: the numbers, the three rating levels and the badges"></td>
  </tr>
  <tr>
    <td colspan="3" align="center">Stats: rating levels and badges</td>
  </tr>
</table>

The pictures come from the small fixture catalogue and a demo profile. `npm run shots -- readme` draws
them again.

## Data and licences

| Source | Used for | Licence | In this repository |
|---|---|---|---|
| [Wikidata](https://www.wikidata.org/wiki/Wikidata:Licensing) | films, series, people, genres, ids | CC0 1.0 | facts in the fixture and catalogue id lists |
| `catalog/animated-films.json` | Wikidata ids for animated and anime films | CC0 1.0 | yes |
| `catalog/film-tags.jsonl` | numbers and ids from the offline pass | CC0 1.0 | yes |
| English Wikipedia infoboxes and Wikidata statements | release days, countries, channels, the gross as evidence of a cinema run, and article links of "New releases" and "Coming soon" | facts; CC BY-SA 4.0 (Wikipedia), CC0 1.0 (Wikidata) | recorded answers for the tests |
| Wikimedia article views (English Wikipedia) | which new films enter the catalogue, and the order of the release lists | CC0 1.0 | no |
| [English Wikipedia](https://en.wikipedia.org/wiki/Wikipedia:Copyrights) | leads and plot sections for the model text; excerpts on cards, linked to the article, and in the public API with their credit | CC BY-SA 4.0 | no (built locally) |
| [`BAAI/bge-base-en-v1.5`](https://huggingface.co/BAAI/bge-base-en-v1.5) | text embeddings | MIT | no (downloaded at setup) |
| TMDB (optional) | a rating and the services of a film (data of JustWatch) in the film details, and film images, display only | [TMDB API terms](https://www.themoviedb.org/api-terms-of-use), non-commercial, with your own token | never |
| MovieLens `ml-latest-small` (optional) | an extra offline check | GroupLens, research use | never |
| Manrope (`@fontsource-variable`) | typeface | SIL Open Font License 1.1 | via npm |
| Lucide (`lucide-react`) | icons | ISC | via npm |

The refresh sends one article-view request at a time with a User-Agent.

The MIT licence covers the source code only, not data. The committed tag numbers and ids are released under CC0 1.0. Downloaded and derived data stay under
their own licences in the git-ignored `data/` and `.cache/` folders. The fixture in
`fixtures/catalog/` holds Wikidata facts, synopses written for this project and vectors computed
from them; `npm run fixture:check-copy` checks that no synopsis copies 8 words in a row from its
Wikipedia lead. When the TMDB layer is on, the About page, and each page with film images, shows: "This product uses TMDB and the
TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB." Full credits are in
[`NOTICE`](NOTICE).

## Project layout

```text
src/
  engine/      pure ranking: filters, scores, MMR, moods, reasons, weights
  server/      API logic: parsing, candidates, profile, search, stats, series
  data/        the data build: Wikidata, Wikipedia, embeddings, axes, TMDB
  eval/        golden sets runner, tuning, MovieLens check
  app/         Next.js pages and API routes
  components/  React UI
  app/admin/   admin pages (login and console screens)
  app/api/admin/ guarded admin API
  components/admin/ admin tables, editors, jobs and confirmations
  server/admin/ access, overrides, jobs, profiles and backups
  llm/         the optional LLM layer
eval/golden/   queries and labels of the three golden sets
fixtures/      the 48-film fixture catalog
e2e/           Playwright specs
mcp/           the MCP server, a client of the public API
scripts/       the gate, the scans, the CLI and helpers
docs/openapi/  the description of the public API, made by npm run openapi
.docs/         plans and solution notes
```

## Checks

```bash
npm run gate        # PASS, or FAIL: <step> (<log>)
npm run gate:full   # also the evaluation gate and the e2e specs
```

The gate runs the secret scan over the tree and the whole git history, the personal-data scan,
the type check, the linter and the unit tests. It needs no network and no catalog, and CI runs it
on every pull request. `gate:full` adds the evaluation gate on your local catalog and the e2e
specs on a fresh fixture catalog (`npx playwright install chromium` once first).

The Admin jobs browser spec needs the embedding model. Run `npm run model:fetch` once
in this checkout before running that spec or the full gate.

Run only the admin browser specs (including phone target checks):

```bash
bash scripts/e2e.sh 'admin-.*\.spec\.ts|tap-targets\.spec\.ts'
```

The e2e script builds fresh fixture databases and one production build. Playwright starts local
mode (`ADMIN_LOCAL=1`) on `PW_PORT` (default 4317) and token mode on `PW_PORT + 1`, with a public test token and
its own `data/pglite-e2e-token` folder. That server also has film images and invented services on, with a made-up TMDB token and
drawn stand-ins. The script then starts the pair again for `TMDB_DISPLAY=off` and for `FILM_IMAGES=off`
and compares the screens with those without a token. Existing specs run only in the local project. Both servers
use `ADMIN_TEST_JOBS=1` and `CINEMATCH_HTTP_FIXTURES=e2e/fixtures/admin-http.json`: Wikidata and
Wikipedia requests use recorded responses, and unknown requests fail instead of using the network.
The fixtures reuse the unit-test recordings with synthetic ids and titles to leave the public
fixture catalog unchanged. Rebuild them offline with
`node_modules/.bin/tsx e2e/fixtures/build-admin-http.ts`.

### Pictures of the screens

`npm run shots` takes one picture of every screen in every state: phone and laptop widths, both themes.
Say where the pictures go with `SHOTS_DIR`:

```bash
SHOTS_DIR=/tmp/shots npm run shots                       # all of them
SHOTS_DIR=/tmp/shots npm run shots -- --grep search      # only the states of Search
npm run shots -- readme                                  # the pictures of this README, in .github/assets
```

Without `SHOTS_DIR` they go to `cinematch-shots` in the temporary folder of the system, never into the
repository. The script uses the build, the fixture catalogue and the ports of the e2e specs, so it runs
beside a server of yours, but not beside the specs. A new state is one entry in `e2e/screens.capture.ts`.

## Limitations

- **"New releases" is not a cinema programme.** It holds the 100 most viewed films by their first reported
  release day, anywhere. Days and channels are as complete as Wikipedia and Wikidata.
- **Catalogue coverage is limited.** The main catalogue requires at least 16 Wikidata sitelinks
  for films and 20 for animated films. The fresh film refresh uses article views instead.
  Films without a runtime on Wikidata are not admitted. A festival date can count as the release.
- **Films that the refresh added** and that have no tags yet never appear in With kids picks, or in picks
  and Search for viewers under 18.
- **Age is not a parental control.** The year is self-reported and editable, with no lock or PIN.
  For a profile under 18, Search, the title picker, "Films like this" and a typed request leave out the
  films the picks refuse, and all series: they carry no age data. My list and History keep the films the
  profile marked itself.
- **A new year of birth or another profile loads every open tab again.** Text typed there and not saved
  goes. A save on its way gets ten seconds to finish; if it then fails, no "Try again" shows. A browser
  that blocks its storage cannot tell its other tabs, and keeps no request between two screens. When
  the tab with Admin is closed during a restore, the others load at its start and not at its end.
- **Country and language come from Wikidata.** Every film has a country and 99.6% have a language. They say
  who made a film and what is spoken in it, not where it is set. A co-production counts for each of its
  countries.
- **Typed conditions follow a fixed grammar.** After "no horror, thriller" the thriller is a wish, because a
  comma alone starts a new one; "no horror or thriller" refuses both. A refusal the grammar does not know is
  named as not used and never guessed, so a wish joined to it with "and" is lost too: "nothing new and scary" sets no limit. "No violence", "at least 90 minutes" and "between 90 and 120 minutes" are named as not used.
- **"Less widely known" beside other words** also ranks by the words themselves. The control in the form
  only sets the bound, so the order can differ.
- **With kids and an adult's own words.** An adult who turns "With kids" on can type a film that is not for
  children: its title is shown, the picks stay suitable for children. The public API refuses such a title.
- **Titles inside a refusal, under 18.** An ordinary word that is also the title of a refused film can become
  "…" too. A title the catalogue does not have, or keeps hidden, stands as it was typed. An adult always reads the typed words.
- **With loved eras, a page can hold two films of one series or genre more than usual**, when the eras have few
  films that fit. A short page with one genre can show fewer films of the loved eras than the catalogue has.
- **The line about a typed service knows a fixed list of names**, such as Netflix and Hulu. A request with
  another service gets no such line.
- **Suitability data are incomplete.** Ratings do not cover every film. Estimated ages can differ
  from an independent tagger's ages. Known ratings remain part of the suitability check.
- **About you answers are recommendation inputs, not a parental control.** Never genres and
  intensity do not filter search, title pages, History or My list.
- **The About you answers and year of birth stay on the CineMatch server**, in the profile row.
  They are not in browser storage, cookies, recommendation logs or the marks export, and are not
  sent to the optional LLM. The admin profile list shows an age band and whether answers are
  filled, not their values. An admin backup download contains the About you answers and year of
  birth. Clearing answers or the year, resetting or deleting the profile removes the corresponding
  data from the live profile; existing backups keep their snapshot.

- **Tags are one model's estimates.** No human reviewed them. The first pass did not verify
  complete text delivery; its rows remain only for films marked as known.
- **Mood and similarity are estimates.** Shared moods and audience ages do not guarantee the same feel.
- **Romanised titles still have gaps.** Alternate-title matching does not resolve every spelling.
- **A phrase that is exactly a film's alternate title reads as that film.** Typed alone, "Merry
  Christmas" (an alternate title of Joyeux Noël) puts Joyeux Noël first. One Latin-script word, or a
  text with a mood, genre, era, person, company, length or negation, keeps its normal reading.
- **Genre trees can differ.** The animated films use the Wikidata genre tree of their add;
  the other films keep the tree of their build.
- **Series are not in the picks.** They appear in search, History and Stats only.
- **Episode runtime is estimated for about half of the series**: Wikidata has no runtime for
  about 46% of them, so the app uses a genre default and labels the time "about".
- English only, one device profile per browser. Evaluation judges differed between rounds.

## Roadmap

- More golden labels from more judges, and a hard Precision@5 target.
- Better coverage of animated films.
- Series in the picks.
- A sharper "similar to" search.

## Contributing

Bug reports, bad-pick reports and pull requests are welcome. Read
[CONTRIBUTING.md](CONTRIBUTING.md) first: it covers the setup, the gate and the golden-set rules.
Please follow the [code of conduct](CODE_OF_CONDUCT.md), and report security issues privately as
described in [SECURITY.md](SECURITY.md).

## Licence

Source code: [MIT](LICENSE). Data: see [Data and licences](#data-and-licences) and [`NOTICE`](NOTICE).
