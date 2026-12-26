# Ranking and explanations

[Front page](../README.md) · [All documentation](README.md) · [Evaluation](evaluation.md)

Trace a request from limits to ranked picks.

- [Stages and code](#stages-and-code)
- [Order and ties](#order-and-ties)
- [Reason lines](#reason-lines)
- [Eras, caps and similar films](#eras-caps-and-similar-films)
- [Viewer age](#viewer-age)
- [About you](#about-you)
- [Never genres](#never-genres)
- [With kids](#with-kids)
- [Company](#company)
- [Typed requests](#typed-requests)
- [Short lists and paging](#short-lists-and-paging)
- [No LLM at run time](#no-llm-at-run-time)

## Stages and code

```mermaid
flowchart TD
  A["Mood button<br/>or free text"] --> B["Parse<br/>rules + local embedding"]
  B --> C["Candidate filter<br/>runtime, company, seen, hidden"]
  C --> D["Semantic vectors<br/>bge-base-en-v1.5, pgvector"]
  D --> E["Mood fit<br/>4 axes + genre buckets"]
  E --> F["Taste vector<br/>loved and rated films"]
  F --> G["Ranking<br/>weighted score + MMR"]
  G --> H["Up to five picks<br/>with reasons"]
```

| Stage | What happens | Code |
|---|---|---|
| Parse | Rules read the runtime ("under 2 hours"), the company, "like *film*" and words like "documentary". Remaining words match by meaning; a mood needs both a clear lead and a matching cue or genre. | `src/server/parse-text.ts` |
| Candidate filter | Hard filters as SQL: runtime limit, company and viewer-age suitability, no films you saw, hid or disliked. | `src/server/candidates.ts`, `src/engine/filters.ts` |
| Semantic vectors | Every film's text (title, description, genres, directors, plot) is a 768-dimension vector from `bge-base-en-v1.5`, computed on your machine at setup. Retrieval uses pgvector inside PGlite. | `src/data/embed/`, `src/server/candidates.ts` |
| Mood fit | Four mood axes (tone, pace, intensity, complexity) and mood fits come from `catalog/film-tags.jsonl`. Films without tags use the zero-shot fallback. | `src/data/axes/`, `src/engine/moods.ts` |
| Taste vector | Loved films, legacy ratings of 8 or more and the watchlist add up to a taste vector; dislikes pull it away. It was OK excludes a film without tuning taste. Taste reaches half its weight at two ratings. | `src/server/profile.ts`, `src/engine/weights.ts` |
| Ranking | A weighted score of taste, mood, quality, popularity and content similarity, then maximal marginal relevance for variety, with at most two films per series, primary genre or era by default. A request limited to a list of films, such as those of one person, has no genre or era cap. The caps give way when fewer than five films would show. | `src/engine/score.ts`, `src/engine/mmr.ts` |
| Reasons | Every pick carries structured reason facts ("close to a film you loved", "fits the mood"). Templates turn the strongest one into a line on the card, or two words for how the film feels. The cards of one page do not repeat a line. | `src/engine/reasons.ts`, `src/server/reason-line.ts` |

The engine in `src/engine/` is pure: no database, model, network, clock or randomness. The same
input gives the same films. `src/server/recommend-service.ts` wires the parser, the
candidates and the engine together for the API.

The weights are in `src/engine/weights.ts`. Setup computes the film vectors once; a typed request is embedded
on the same machine. The [tag validation](evaluation.md#mood-and-age-tags) says how good the mood axes are.

## Order and ties

**Fresh** marks a film released in the last 24 months. The mark does not change its rank.
Mood buttons still use the same ranking rules.

For films with the same title, popularity (Wikidata sitelinks) decides the order.
Among films within 10% of the highest sitelink count for that title, acclaim decides.
"Ghost in the Shell" (1995) comes before the 2017 film.

Rating packs put primary-genre films first and allow one film per franchise; Animation uses its
bucket, with family films only for a Kids-only profile.

A [similarity-scale cache](evaluation.md#performance) makes repeated requests faster and changes no pick.

## Reason lines

**The reason line gives one match of the film.** It may describe how the film feels, relate it to a film you loved
or explain another match, such as its genre, length or year. At most two cards share a word set, and no word restates the chosen mood. Open "More about this film"
for the full reasons, plot and sources; "Seen it" asks for a rating. A card names one genre:
Animation for an animated film, else the primary genre.

## Eras, caps and similar films

Stated eras choose the lead and at least 4 of the first 5 picks when enough of the 90 best-fitting films
keep the caps; other generic picks spread across eras.
With "Some tension" the lead is a calm film (intensity levels 1–3) when those 90 hold one, first one in the stated eras.
The caps on an era, a genre and a series give way, in that order, before a page holds fewer than five films. So a full page
can hold more films of one era, genre or series than its cap.
"Like X" uses shared moods and audience age for tagged seeds; its similarity share is 0.35.
Films that keep at least half of the genres of X stand first, drama left out unless it is the only one; other close films fill the list.
When the first read of neighbours holds too few of them for five cards, the engine reads on through the
closest tenth of the catalogue.

## Viewer age

**The age layer is optional.** With no year of birth, rankings and scores are unchanged.
For minors, suitability rules apply to every request, the default Taste grid and theme packs.
Below 13 the rule of [With kids](#with-kids) for children applies; from 13 to 17, known age ratings take priority over a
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

## About you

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

## Never genres

**Never genres are strict.** Naming a genre lifts only that genre's never filter; a seed lifts
only its own genres. A film with any other active never genre still fails. A named topic disables
the ceiling and stated score terms, but the viewer's age rules always hold. A stated reason
appears only when the loved-genre or era term brought the film into the picks.

## With kids

**With kids is a hard family filter.** A tagged film needs a family flag, a tag age of 7 or lower,
no rating above PG, no horror or war genre, and intensity below level 5. A film tagged from text
alone also needs a family genre or a G or PG rating. The fallback for films without tags
does not apply to fresh films in With kids or for viewers under 18.
For children, the higher of the tag age and rating age must fit the viewer's age. Under 10,
the family signal is required too. Horror, war and intensity level 5 stay out below 13.
When too few films fit a mood, close moods can fill the list. The note and each fill card say so;
the family limits stay in force. This is not a parental control.

## Company

A single About-you company answer presets Tonight's Watching chip: Kids selects With kids,
Partner selects As a couple, and Alone or Friends selects Solo. Several answers leave Solo.
Changing the chip affects this visit only. With kids applies the filter without a second lean;
As a couple applies only the stated partner lean. An explicit Solo removes every company lean.
Without an explicit company and with a Solo preset, the stated partner and friends leans remain,
and Kids among several answers adds half of `aboutKids` (0.08). A kids reason line appears only
on a family film that the lean brought into the picks, never for the With-kids filter alone.

## Typed requests

### What the page shows

**Typed requests show what was read.** People, film titles, series, eras, pace and negation words
stand as chips under "Understood as". The remove mark of a chip takes that part back and asks again;
the rest of the sentence stays. The grammar is fixed. Some phrases it does not support, such as "silent"
or "with subtitles", are named as not used, and so are dropped phrases. They set no limit but can still affect the text match. Series get a search link, not film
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

### Conditions

**A typed condition holds.** A country ("from Japan", "nothing American"), a language ("in French"), a
genre left out, a time limit and "less widely known" are read by one fixed grammar, and no pick breaks
one. Each is an item of its own that can be taken back alone. A refusal holds for its whole list: "no
westerns, musicals or horror" leaves out three genres. Each country or language left out has its own chip,
and one can come back while the others stay out; a list of wanted ones ("Danish or Swedish") is one chip. A limit in the text and the same limit in the
form are two items; so are "for the kids" in the text and "With kids" in the form. "Under 90 minutes" means 89 at most. "Less widely known"
is a control of the filters too, and after 20 rated films it is offered under the picks. A film
without a stored country or language passes no condition on it. "Russian" includes the Soviet Union,
and the chip says so.

### Release dates

"New", "recent", "latest" and a release year limit picks by release date.
Adjectives and commas may stand between "new" and the genre ("new French comedy", "a new, funny film").
A refused year ("no films from 2025") and an open range ("up to 2000") are named as not used.
The word lists are fixed: "a new Lisbon thriller" sets no limit.

### Refusals

**No word of a refusal is read as a wish.** A refusal goes from its negation word ("not", "no", "nothing",
"without", "anything but") to the end of the clause: a comma, a semicolon, a full stop, "but" or the end of the
text. "And" and "or" stay inside, and so does a comma of a list that goes on to an "or". Inside it only a refusal that the grammar
knows whole applies. Every other word there is named above the films as not used. So "no horror and a
comedy" leaves horror out and names "a comedy" as not used: write "no horror, a comedy" for both. The scope is
defined once, in `src/server/negation-scope.ts`; the few forms that refuse less than their clause, such as "a
not too scary Japanese thriller", are listed there.

### Titles and age

**No answer names a film the age rule refuses.** For a profile under 18, a title inside a refusal ("nothing
like …") is shown as "…" (`src/server/refused-titles.ts`). The examples and hints of the pages name no film.

### One reader for every interface

The app, the public API and `npm run recommend` share the parsing rules and the ranking core. Only the app can add
the optional LLM reading. Age rules, the profile, the options, the date and the catalogue can change the picks.
A company in the text wins over the company sent beside it (`--company` on the command line), unless either of
them is kids: then kids wins.

The [app API](app-api.md#requests-again-with-drop) describes how a part of a request is taken back.
[Limitations](limitations.md#typed-requests) lists what the grammar does not read, and
[Evaluation](evaluation.md#typed-requests) the measured readings.

## Short lists and paging

A list can hold fewer than five films. No limit leaves by itself. After a full page you can ask for up to five more, with
no title repeated. The [guide](guide.md#get-a-short-list-or-none) shows both on the screen.

## No LLM at run time

**No LLM at run time.** The default path uses rules, local embeddings and templates. Two optional
layers exist and are **off by default**: an LLM that parses free text and rewords reasons, and
TMDB display data (ratings and film images). TMDB data never reaches a model or the ranking.

[Optional connections](configuration.md) describes both layers.
