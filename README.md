# CineMatch

**Up to five films for your taste and tonight’s mood, with a reason for each.**

An open film recommendation engine that runs on your machine.
No account or API key needed for local picks.

[![Code: MIT](https://img.shields.io/badge/Code-MIT-555?style=flat)](LICENSE)
[![Node.js ≥22.13](https://img.shields.io/badge/Node.js-%E2%89%A522.13-555?style=flat)](package.json)

[48-film demo](docs/setup.md#quick-demo) · [Full setup](#quick-start) · [API and MCP](#api-and-mcp) · [Docs](docs/README.md)

<p align="center">
  <picture>
    <source media="(max-width: 640px) and (prefers-color-scheme: dark)" srcset=".github/assets/hero-phone-dark.webp">
    <source media="(max-width: 640px)" srcset=".github/assets/hero-phone-light.webp">
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/hero-dark.webp">
    <img src=".github/assets/hero-light.webp" width="900"
         alt="Tonight shows one illustrated film, its reason and four other Cozy picks.">
  </picture>
</p>

<p align="center">
  <sub><i>Cozy demo: Amélie. “Light and gentle, as you asked.”<br>
  Four alternatives. Drawn scenes, fixture catalogue.</i></sub>
</p>

## Quick start

You need Node.js 22.13 or newer and npm. You do not need Docker.
Start in a clone of this repository, at its root.

[Try the small demo first](docs/setup.md#quick-demo): it has 48 films and skips the long build.

For the full catalogue, plan for about 45 minutes for the article fetch alone. Its data, cache and model take
about 700 MB of disk, in addition to the dependencies and build files.
The build downloads a model and takes its facts from Wikidata and English Wikipedia.

```sh
npm ci
npm run setup
npm run dev -- -H 127.0.0.1
```

If setup stops, rerun it to resume.

Open [CineMatch](http://127.0.0.1:4310), choose **Cozy**, then open another pick.

The evaluated catalogue holds about 12,500 films. Your own build can differ, because Wikidata changes.

Setup tries to fill the release lists once.
If it reports `not refreshed`, run `npm run releases:refresh` later. Refresh daily to keep the lists current.
See [setup](docs/setup.md) and [refreshes](docs/releases.md).

## Features

**Set limits in plain English.**
Try “a French comedy under 90 minutes, no romance”.

- “French” means origin; “in French” means language.
- Under 90 means 89 at most.
- Check **Understood as**. Recognised limits apply to stored facts.
- If fewer films fit, remove a chip to try again.

**Teach it your taste.**
“Loved it” and “Not for me” steer future picks.
“It was OK” marks a film seen without steering your taste.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/limits-dark.webp">
    <img src=".github/assets/limits-light.webp" width="380"
         alt="Short list with removable runtime and romance exclusions.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/taste-dark.webp">
    <img src=".github/assets/taste-light.webp" width="380"
         alt="Two Taste cards with different ratings selected.">
  </picture>
</p>

<p align="center">
  <sub><i>“A film under 90 minutes, no romance”: 3 matches. Remove either limit to try again.<br>
  Taste: Loved it on the first film, It was OK on the second.</i></sub>
</p>

**Find something less familiar.**
Choose **Less widely known**, or open **Films like this** and ask for something shorter.

**Keep track of what you watch.**
Search by title, director or actor.
Save a film for later, revisit History or check your watch time in Stats.

**Browse new releases.**
“At home” means a reported streaming, TV or video release somewhere, not availability in your region.

Optional **Where to watch** shows regional listings when known. Services never filter picks.

[Explore the screens](docs/guide.md) or read [what the parser can miss](docs/limitations.md#typed-requests).
The grammar is fixed. Some phrases it does not support appear under **Not used**.
They set no hard limit but can still affect text matching.

## How it works

```mermaid
flowchart TD
  A["Read request"] --> B["Filter local catalogue"]
  B --> C["Rank by fit and taste"]
  C --> D["Diversify"]
  D --> E["Explain up to five picks"]
```

Setup builds local embeddings and stores them in embedded PostgreSQL (PGlite with pgvector).
The default path needs no hosted model.

[Ranking and explanations](docs/algorithm.md) has the stages, the rules and the code.

## API and MCP

**Public API.**
Local callers only by default. No key, profile or cookie. Send taste with each request.

```sh
API=http://127.0.0.1:4310/api/public/v1
curl -s "$API/recommend" \
  -H 'Content-Type: application/json' \
  -d '{
    "mood": "cozy",
    "maxRuntimeMin": 120,
    "ageBand": "adult"
  }'
```

This excerpt of an answer comes from the 48-film demo. It shows one of five items and a few fields:

```json
{
  "items": [{
    "title": "Coco",
    "runtimeMin": 109,
    "reason":
      "Light tone and steady pace."
  }],
  "audience": {
    "ageBand": "adult",
    "assumed": false
  }
}
```

Without `ageBand` the API assumes `16_17` and says so in `audience`.
The [OpenAPI file](docs/openapi/public-v1.json) has every field.

**MCP.**
Keep the app running.
Have a stdio host launch this from the repository root, then ask it to use `recommend`.

```json
{
  "mcpServers": {
    "cinematch": {
      "command": "npm",
      "args": [
        "run", "--silent", "mcp"
      ],
      "env": {
        "CINEMATCH_URL":
          "http://127.0.0.1:4310"
      }
    }
  }
}
```

- [API and exposure rules](docs/api.md)
- [OpenAPI](docs/openapi/public-v1.json)
- [MCP tools](docs/mcp.md)

Do not expose the app port. The screens have no login.

## Quality and evaluation

Precision@5 averages the number of labelled fits in the first five slots divided by five.

**Main 0.838 · Relevance 0.730 · Mood 0.933**

Unlabelled picks count as misses. Main and relevance fell after the rule changes.
These are regression checks, not viewer approval ratings.

The numbers come from one [recorded run](eval/usability/result.json) on 12,584 films.

`npm run eval:gate` checks your own catalogue. Stop the app first: one process can hold the database.
Main must beat the popularity and genre baselines, and coverage and rule checks also block.
Relevance and mood scores are reported separately.

[Coverage, baselines and gate](docs/evaluation.md) also has the failed experiments.

## Privacy

> By default, CineMatch ranks films on your machine. Your CineMatch server stores your profile, ratings and request history. A signed cookie opens your profile.
> Setup and refreshes use the network. If enabled, the external language model can receive your text and pick facts, and TMDB can see film and image requests.

If you run CineMatch on another host, that host stores the data.
See [Optional connections and storage](docs/configuration.md).

## Data and credits

- [Wikidata](https://www.wikidata.org/wiki/Wikidata:Licensing) facts and Wikimedia article views: CC0 1.0.
- English Wikipedia contributors: [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
  Keep article links, credit and modification notes with excerpts.
- TMDB posters, TMDB ratings and regional listings are optional display data. They do not rank films.
  They are off by default and for non-commercial use.
  You need your own TMDB token and agreement: read the [TMDB terms](https://www.themoviedb.org/api-terms-of-use).

This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.

Watch data by [JustWatch](https://www.justwatch.com), through TMDB.

See the [full credits](NOTICE).

## Roadmap

- More independent labels and a firm Precision@5 threshold.
- Broader animation coverage.
- Sharper similarity search, and series recommendations.

You can search and track series now. They are not in the film picks.

## Contributing

Got a bad pick? Share the request, the picks and what you expected.

Open an issue before you change the ranking, and measure the result before and after.

- [Contributing guide](CONTRIBUTING.md)
- [Local checks](docs/development.md#checks)
- [Changelog](CHANGELOG.md)
- [Code of conduct](CODE_OF_CONDUCT.md)
- [Report a security issue in private](SECURITY.md)

## Licence

[MIT](LICENSE) covers the source code. [Data and assets](docs/data.md) have separate terms. See [NOTICE](NOTICE).
