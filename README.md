# CineMatch

CineMatch picks 5 films for tonight. You choose a mood, a time limit and the company, or you type a
request. Each pick comes with a reason. The catalog is built locally from Wikidata and English
Wikipedia. The app needs no API keys, no Docker and no hosted services.

Status: early development. The data build, the recommendation engine with its evaluation, the HTTP
API, the web app (onboarding, picks, reactions, lists, search, stats, TV series and the About page) and three optional layers
(posters, LLM wording, LLM tagging) are in place. The optional layers are off by default.

## Quick start (no keys)

```bash
git clone <repository URL> cinematch && cd cinematch
npm ci                 # dependencies and the git hooks
npm run setup          # downloads the model and builds the catalog into data/ (resumable)
npm run dev            # http://localhost:4310
```

`npm run setup -- --limit 300` builds a small sample first. Nothing else is needed: no key, no
Docker, no hosted service.

## Prerequisites

- Node.js 22 or newer, and npm.
- No Docker. The database is [PGlite](https://pglite.dev) (Postgres compiled to WebAssembly) with
  pgvector, stored in `data/`.

## Keys

None are needed. Copy `.env.example` to `.env` to set optional variables; each line there has a
comment. Three optional layers stay off until their variables are set, and without them the app
behaves exactly as with no keys:

| Layer | Turn it on | What it adds |
|---|---|---|
| Posters | `TMDB_API_TOKEN` (a TMDB API Read Access Token from your TMDB account settings), an approved TMDB logo saved as `public/tmdb-logo.svg`, then `npm run tmdb:enrich` | a poster and a TMDB rating badge on cards, with the TMDB credit; the About page shows the TMDB logo and notice |
| LLM wording | `ANTHROPIC_API_KEY` and `LLM_ENABLED=true` (optional: `LLM_MODEL`, default `claude-haiku-5-5`; `LLM_DAILY_CALL_CAP`, default 300) | the server lets Claude parse free text and reword the first reason line of each pick |
| LLM tagging | `ANTHROPIC_API_KEY` and `LLM_ENABLED=true` (optional: `TAG_COST_CAP_USD`, default 10), then `npm run tag:haiku` | mood axes and mood fits written by Claude Haiku through the Message Batches API instead of the zero-shot tagger |

Each command prints `SKIP: <reason>` and exits 0 when its variables are missing:

```bash
npm run tmdb:enrich    # SKIP: TMDB_API_TOKEN not set
npm run llm:try        # SKIP: ANTHROPIC_API_KEY not set (a smoke test of the LLM wording)
npm run tag:haiku      # SKIP: ANTHROPIC_API_KEY not set
```

**Posters.** TMDB data is display-only: it never reaches the embeddings, the mood axes, the
ranking, the reasons or an LLM prompt. A lint rule and a test enforce this. Enrichment joins on the
TMDB id stored in Wikidata (P4947), sends at most 20 requests per second and honours `Retry-After`.
Rows carry their fetch date: `npm run tmdb:enrich` refreshes rows older than 150 days, the app never
shows rows older than six months, and `npm run tmdb:purge` deletes all TMDB data. Posters load from
the TMDB image CDN; no poster file is stored. TMDB allows non-commercial use only.

**LLM wording.** Each call has a 4-second timeout, no retry and a daily call cap. On any error,
timeout, malformed answer or the cap, the request uses the rule-based parser and the template
lines and still succeeds. The LLM never names a film: a reworded line that mentions a film, person
or figure outside the pick's own facts is dropped and the template line stays. About $0.0007 per
request with Claude Haiku 5.5.

**LLM tagging.** About $2.6 for 12,000 films with the Batch API. The command stops before a
submission whose projected cost would pass `TAG_COST_CAP_USD`, retries a film without a valid
answer once, keeps zero-shot tags for films that fail twice, and resumes an open batch after an
interruption. Rerunning the `axes` setup step keeps the Haiku tags;
`npm run setup -- --only axes --force --overwrite-haiku` replaces them with zero-shot ones.

## Rebuild

```bash
npm ci                                  # also installs the git hooks
npm run setup:fixture                   # loads the 48-film fixture into data/pglite-fixture
npm run db:count -- --dir data/pglite-fixture
npm run setup -- --limit 300            # fast sample of the catalog
npm run setup                           # full catalog (about 12,000 films)
npm run setup -- --status               # one line per step
```

`npm run setup` runs these steps in order. Each step records its status in the database, and a
finished step is skipped until an earlier step changes, so the command resumes after an
interruption. `--only <step>` and `--from <step>` pick steps; `--force` reruns them. The `series` step reruns when the target changes, like `ingest`. The `axes` step keeps
Haiku tags unless `--overwrite-haiku` is passed. The `ingest` step only adds and updates films: stored
films outside a new selection (a smaller `--limit`, say) stay, because golden labels and reactions point
at them; `--prune` removes them. `--untagged-only` makes the `axes` step tag only films that have no
tags yet, so films added to a built catalog get axes without moving the axes of the others (axes
are catalog quintiles).

| Step | What it does |
|---|---|
| `model:fetch` | downloads the embedding model (`Xenova/bge-base-en-v1.5`, q8, about 110 MB) into `.cache/models/` once |
| `ingest` | films, people and genres from the Wikidata Query Service |
| `plot` | the plot section of every film's English Wikipedia article, one page per request; about 45 minutes for the full catalog on the first run, resumable, cached afterwards (`npm run plot:fetch -- --budget-min 60` stops after an hour) |
| `text` | English Wikipedia lead of every film (TextExtracts, 20 titles per request) and the model text: title, year, description, genres and directors, then the first 250 words of the plot section, or the lead when the article has none |
| `embed` | one 768-dimension unit vector per film text, computed locally; a text over 512 tokens is cut to fit before it reaches the model |
| `axes` | zero-shot mood axes (tone, pace, intensity, complexity), mood fits and the family flag |
| `derive` | quality and popularity percentiles and one centroid per mood |
| `series` | about 3,000 notable TV series (one per four films of the target) from the Wikidata Query Service into `tv_series`, with their cast; it never changes a film row, and no film step reads what it writes. About 5 minutes on the first run (`--limit 300` takes about 2 minutes, most of it the year scan), seconds from the cache. Episode counts are missing for about 2% of series and runtimes for about 46%: the app then counts seasons × 10 episodes and 22 (animation), 25 (comedy) or 45 minutes per episode, and labels the time "about" |

Reports on the stored catalog:

```bash
npm run catalog:reconcile               # film count, runtime and genre coverage
npm run text:report                     # share of films with a full lead (gate: 85%)
npm run embed:report                    # every film text has a current vector
npm run axes:report -- "Die Hard"       # horror is darker than family; axis values of named films
```

Responses are cached in `data/cache/wikidata/`, `data/cache/wikipedia/` and `data/cache/wikipedia-plot/`; delete a folder to
fetch fresh data. Requests are serial and carry a User-Agent that names this repository. Wikipedia
requests send `maxlag=5` and wait when the servers lag. Both clients honour `Retry-After` and stop
after three rate-limit responses in a row.

The fixture vectors in `fixtures/catalog/embeddings.json` come from our own synopses and prompts.
`npm run fixture:embed` regenerates them, and `npm run fixture:check-copy` checks that no synopsis
copies 8 words in a row from its Wikipedia lead.

## Run the app

```bash
npm run model:fetch    # once: the embedding model for free text, into .cache/models
npm run dev            # http://localhost:4310 (PORT=<n> npm run dev for another port)
```

Or a production build: `npm run build`, then `npm run start` (same port rules). The server opens
the catalog in `data/pglite` and loads the language model when it starts; free text works once the
model is ready, mood buttons work at once. Stop the server before `npm run setup`, the evaluation
or `npm run gate:full`: PGlite allows one process per data folder. On a phone on the same network,
open `http://<laptop-ip>:4310`.

The first visit offers onboarding: mark at least ten films as love, not for me, seen or not
seen. Each pick card then takes a reaction: add to list, seen, not this (a score penalty) or hide
(never shown again, undone from History). Similar finds films close to one you name, made
lighter, darker, shorter or newer. History holds the profile reset.

The seen mark is one tap on every film card (picks, search, the watchlist). It saves at once,
then offers a 1-10 rating with "Skip"; a second tap takes the film off the history, with an undo.
A seen film without a rating does not change the taste; 8 or more counts as loved.

Search sits in the header (a button on a phone) and opens `/search`. It covers every title in
the catalog, ignores case, accents, punctuation and a leading "the", "a" or "an", tolerates a typo
or two, and also finds the films of a director or an actor by name. The title index is built in
the server process when it starts.

`/stats` shows what the profile has seen: films, time watched, the average rating with a
histogram, favourite genres, directors and actors, decades and the last twelve months. Every
number comes from the profile's own marks. The
profile is anonymous and bound to a signed device cookie (`COOKIE_SECRET`, or a random secret
generated into `data/secret`).

The UI has a light and a dark theme. It follows the system setting until you pick Light or Dark
in the header; the choice is kept on the device. Every film without a poster gets a generated
cover, built from its genre, tone, intensity and id, so the same film always looks the same.
Colours live in `src/styles/tokens.css`; the fonts (Fraunces and Inter, SIL Open Font License)
and the icons (lucide, ISC) come from npm, so no page asks another host for anything.

The UI talks to the API under `/api/v1`:

| Route | Does |
|---|---|
| `POST /api/v1/recommend` | `{ moodId?, text?, maxRuntimeMin?, company?, seed?, k? }` → five picks with reason lines; text the app cannot read gives no picks and `understood.unclear` |
| `GET /api/v1/search?q=&limit=` | up to `limit` (1-30, default 20) films, series and the titles of matching people, each with `kind` (`film` or `series`), `match`, `via` (the person) and the profile's `state` (`seen`, `rating`, `onList` for a film; `seen` as `none`, `partial` or `full`, `seasonsSeen` and `rating` for a series) |
| `GET /api/v1/films/search?q=` | up to eight films with an embedding by title, for the onboarding and seed pickers |
| `GET /api/v1/stats` | the profile's stats: counts, time on films, on series and in total, ratings, favourites, decades and a 12-month timeline |
| `PUT /api/v1/series/watch` | `{ seriesId, seasonsSeen?: number \| "full", rating?: 1-10 \| null }` marks a series seen in full or by seasons and rates it; a rating alone on an unmarked series marks it seen in full; answers the episodes and minutes seen and `estimated` |
| `DELETE /api/v1/series/watch` | `{ seriesId }` un-marks a series |
| `GET`/`POST /api/v1/onboarding` | films to mark; stores `{ marks: [{ filmId, kind }], cleared?: [filmId] }` (cleared films lose their mark; the page sends an un-mark at once, alone) |
| `GET`/`DELETE /api/v1/profile` | how many films the device profile marked; `DELETE` deletes the profile and clears the cookie |
| `GET /api/v1/profile/lists` | watchlist, history (seen, loved, disliked with ratings), hidden and "not this" films, and the watched series |
| `POST /api/v1/reactions` | `{ filmId, kind, rating?, requestId? }` with kind `watchlist`, `seen`, `not_this`, `hide`, `love` or `dislike`; the latest reaction per film wins |
| `DELETE /api/v1/reactions` | `{ filmId, list }` takes a film off `watchlist`, `history`, `hidden` or `not_this` |
| `GET /api/v1/health` | film and series counts and language-model state |

```bash
curl -s -X POST localhost:4310/api/v1/recommend -H 'content-type: application/json' \
  -d '{"moodId":"cozy","maxRuntimeMin":100,"company":"couple"}'
```

## Picks from the command line

```bash
npm run recommend -- --mood cozy --max-runtime 100 --company couple
npm run recommend -- --text "dark thriller under 2 hours"
npm run recommend -- --mood mind_bending --love "Arrival" --seen "Inception:9" --hide "Memento"
npm run recommend -- --like "Paddington 2" --modifier shorter --company kids
```

The command prints five picks with their reason facts, the p95 retrieval time over 20 runs and
whether every run gave the same output. Profile flags (`--love`, `--seen <title>[:rating]`,
`--hide`, `--dislike`) build a profile in memory; nothing is written to the database.
`VECTOR_BACKEND=memory` (or `--backend memory`) scans the vectors in TypeScript instead of pgvector.

The engine in `src/engine/` is a pure module: filters, scoring, diversity (MMR with series and
genre caps) and reason facts, with no database, model, network, clock or randomness. Candidate
retrieval lives in `src/server/candidates.ts`. A bare mood (a mood button, or text that only
describes a feel) ranks the films that fit the request best on their own; the profile orders
them and never brings in a film that fits poorly.

## Checks

```bash
npm run gate        # prints PASS, or FAIL: <step> (<log>)
```

The gate runs the secret scan (secretlint) over the tree and the whole git history, the
personal-data scan (`scripts/scan-pii.sh`), the type check, the linter and the unit tests. It needs
no network and no catalog. Logs go to `.gate-logs/`.

`npm run gate:full` adds the evaluation gate on the local catalog and the e2e specs
(`npm run e2e`): a fresh fixture catalog in `data/pglite-e2e`, a production build in `.next-e2e`
(so a server running from `.next` keeps working) and Playwright on
a phone viewport against `next start` on `PW_PORT` (default 4317). It stops with a clear message
when that port is taken. Run `npx playwright install chromium` once before the first e2e run.

The pre-commit hook runs the secret scan and the personal-data scan on staged files. The
personal-data scan reads extra fixed strings from an untracked `.pii-denylist` file, one per line.

After a change to `src/db/schema.ts`, `npm run db:generate` writes the next migration into
`drizzle/`. It prints "No schema changes" when the migrations match the schema. The app applies
the migrations itself when it opens the database.

## Evaluation

```bash
npm run eval:golden                  # Precision@5 of the engine and both baselines on the golden set
npm run eval:golden -- --set relevance  # the same on the relevance set
npm run eval:golden -- --set mood       # the same on the bare-mood set
npm run golden:label -- --auto-pool  # unlabelled pooled picks, systems hidden -> data/golden/pool.jsonl
npm run golden:label -- --apply <f>  # merges {query_id, film_id, label} lines into the labels
npm run eval:tune                    # one grid pass over the weights; report in eval/reports/
npm run eval:movielens               # optional MovieLens check; prints SKIP when unreachable
npm run gate:full                    # the quiet gate, the evaluation gate and the e2e specs
```

The golden set (`eval/golden/`) holds 48 queries and provisional fit/miss labels keyed by Wikidata
QID. The relevance set (`eval/golden/relevance-*.jsonl`) holds 20 more: topic, mood and seed requests
asked with a profile of six loved and three disliked films, whose fit labels were written before the
engine's picks were seen; the evaluation gate reports its Precision@5 without blocking on it. The
mood set (`eval/golden/mood-*.jsonl`) holds 24 mood-button requests, two per mood (no profile, then
that profile), each labelled with a list of at least 40 films that fit the mood, written before any
engine output; it is reported the same way. Precision@5 counts an unlabelled pick as a miss, and a run fails with "label more" when fewer
than 90% of any system's top 5 carry a label. The evaluation gate blocks when the engine does not
beat both the most-popular and the genre-only baseline; the 0.6 Precision@5 target is reported only.
The MovieLens check downloads `ml-latest-small` into `data/movielens/` (GroupLens; for research use,
not redistributed here).

## Data sources and attribution

- **Wikidata** structured data is available under [CC0](https://www.wikidata.org/wiki/Wikidata:Licensing).
  Catalog facts and ids come from the Wikidata Query Service.
- **Wikipedia** text is available under [CC BY-SA 4.0](https://en.wikipedia.org/wiki/Wikipedia:Copyrights).
  Cards that show a lead excerpt link to the source article and name the licence. Wikipedia text and
  everything computed from it are built locally and are not part of this repository.
- **TMDB** (optional, posters and ratings only, off by default): when the poster enrichment has
  stored data, the app shows the TMDB logo and this notice: "This product uses TMDB and the TMDB
  APIs but is not endorsed, certified, or otherwise approved by TMDB." TMDB data is not part of
  this repository and is never used for ranking or with an LLM.

## Data licence

The MIT licence in `LICENSE` covers the source code only. It does not cover data. Downloaded and
derived data stay under their own licences and live in git-ignored folders (`data/`, `.cache/`).
The fixture catalog in `fixtures/catalog/` holds public facts from Wikidata (CC0), short
synopses written for this project, and vectors computed only from those synopses and from our own
mood prompts.

## Licence

Source code: MIT. See `LICENSE`.
