# Data and licences

[Front page](../README.md) · [All documentation](README.md) · [`NOTICE`](../NOTICE)

Check what you may reuse and how to credit it.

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
| [IANA time zone database](https://www.iana.org/time-zones) (`zone.tab`) | the country of a time zone, for the first region of "Where to watch" | public domain | yes, as a table in `src/components/zone-regions.ts` |
| Manrope (`@fontsource-variable`) | typeface | SIL Open Font License 1.1 | via npm |
| Lucide (`lucide-react`) | icons | ISC | via npm |

The [fresh film refresh](releases.md#fresh-films-in-the-catalogue) sends one article-view request at a time with a User-Agent.

## Terms

The MIT licence covers the source code only, not data. The committed tag numbers and ids are released under CC0 1.0. Downloaded and derived data stay under
their own licences in the git-ignored `data/` and `.cache/` folders. The fixture in
`fixtures/catalog/` holds Wikidata facts, synopses written for this project and vectors computed
from them; `npm run fixture:check-copy` checks that no synopsis copies 8 words in a row from its
Wikipedia lead. When the TMDB layer is on, the About page, and each page with film images, shows: "This product uses TMDB and the
TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB."

[`NOTICE`](../NOTICE) is the authority for credits. The [fields of the public API](api.md#licences-of-the-answers) have
their own table.

## Reuse of excerpts

A Wikipedia excerpt keeps its credit, its licence with the link, the link to the article and a note of the changes. A
changed excerpt stays under CC BY-SA 4.0.

## Optional providers

[Optional connections](configuration.md#tmdb-rules-and-what-it-can-see) names the terms of TMDB and what it can see. The
data of "Where to watch" comes from [JustWatch](https://www.justwatch.com), through TMDB.
