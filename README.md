# CineMatch

CineMatch picks 5 films for tonight. You choose a mood, a time limit and the company, or you type a
request. Each pick comes with a reason. The catalog is built locally from Wikidata and English
Wikipedia. The app needs no API keys, no Docker and no hosted services.

Status: early development. The data build, the recommendation engine with its evaluation, the HTTP
API and the web app (onboarding, tonight's picks and the About page) are in place.

## Prerequisites

- Node.js 22 or newer, and npm.
- No Docker. The database is [PGlite](https://pglite.dev) (Postgres compiled to WebAssembly) with
  pgvector, stored in `data/`.

## Keys

None are needed. Two optional keys unlock extra layers later:

- a TMDB API Read Access Token, from your TMDB account settings (posters only);
- an Anthropic API key (optional wording of the reasons).

Copy `.env.example` to `.env` to set them. Every variable is optional.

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
interruption. `--only <step>` and `--from <step>` pick steps; `--force` reruns them.

| Step | What it does |
|---|---|
| `model:fetch` | downloads the embedding model (`Xenova/bge-base-en-v1.5`, q8, about 110 MB) into `.cache/models/` once |
| `ingest` | films, people and genres from the Wikidata Query Service |
| `text` | English Wikipedia lead of every film (TextExtracts, 20 titles per request) and the model text |
| `embed` | one 768-dimension unit vector per film text, computed locally |
| `axes` | zero-shot mood axes (tone, pace, intensity, complexity), mood fits and the family flag |
| `derive` | quality and popularity percentiles and one centroid per mood |

Reports on the stored catalog:

```bash
npm run catalog:reconcile               # film count, runtime and genre coverage
npm run text:report                     # share of films with a full lead (gate: 85%)
npm run embed:report                    # every film text has a current vector
npm run axes:report -- "Die Hard"       # horror is darker than family; axis values of named films
```

Responses are cached in `data/cache/wikidata/` and `data/cache/wikipedia/`; delete a folder to
fetch fresh data. Requests are serial and carry a User-Agent that names this repository. Wikipedia
requests send `maxlag=5` and wait when the servers lag. Both clients honour `Retry-After` and stop
after three rate-limit responses in a row.

The fixture vectors in `fixtures/catalog/embeddings.json` come from our own synopses and prompts.
`npm run fixture:embed` regenerates them, and `npm run fixture:check-copy` checks that no synopsis
copies 8 words in a row from its Wikipedia lead.

## Run the app

```bash
npm run model:fetch    # once: the embedding model for free text, into .cache/models
npm run dev            # http://localhost:3100 (PORT=<n> npm run dev for another port)
```

Or a production build: `npm run build`, then `npm run start` (same port rules). The server opens
the catalog in `data/pglite` and loads the language model when it starts; free text works once the
model is ready, mood buttons work at once. Stop the server before `npm run setup`, the evaluation
or `npm run gate:full`: PGlite allows one process per data folder. On a phone on the same network,
open `http://<laptop-ip>:3100`.

The first visit offers onboarding: mark at least ten films as love, not for me or not seen. Each
pick card then takes a reaction: add to list, seen with a rating, not this (a score penalty) or
hide (never shown again, undone from History). Similar finds films close to one you name, made
lighter, darker, shorter or newer. History holds the profile reset. The
profile is anonymous and bound to a signed device cookie (`COOKIE_SECRET`, or a random secret
generated into `data/secret`). The UI talks to the API under `/api/v1`:

| Route | Does |
|---|---|
| `POST /api/v1/recommend` | `{ moodId?, text?, maxRuntimeMin?, company?, seed?, k? }` → five picks with reason lines |
| `GET /api/v1/films/search?q=` | films by title |
| `GET`/`POST /api/v1/onboarding` | films to mark; stores `{ marks: [{ filmId, kind }] }` |
| `GET`/`DELETE /api/v1/profile` | how many films the device profile marked; `DELETE` deletes the profile and clears the cookie |
| `GET /api/v1/profile/lists` | watchlist, history (seen, loved, disliked with ratings), hidden and "not this" films |
| `POST /api/v1/reactions` | `{ filmId, kind, rating?, requestId? }` with kind `watchlist`, `seen`, `not_this`, `hide`, `love` or `dislike`; the latest reaction per film wins |
| `DELETE /api/v1/reactions` | `{ filmId, list }` takes a film off `watchlist`, `history`, `hidden` or `not_this` |
| `GET /api/v1/health` | catalog size and language-model state |

```bash
curl -s -X POST localhost:3100/api/v1/recommend -H 'content-type: application/json' \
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
retrieval lives in `src/server/candidates.ts`.

## Checks

```bash
npm run gate        # prints PASS, or FAIL: <step> (<log>)
```

The gate runs the secret scan (secretlint) over the tree and the whole git history, the
personal-data scan (`scripts/scan-pii.sh`), the type check, the linter and the unit tests. It needs
no network and no catalog. Logs go to `.gate-logs/`.

`npm run gate:full` adds the evaluation gate on the local catalog and the e2e specs
(`npm run e2e`): a fresh fixture catalog in `data/pglite-e2e`, a production build and Playwright on
a phone viewport against `next start` on `PW_PORT` (default 4317). It stops with a clear message
when that port is taken. Run `npx playwright install chromium` once before the first e2e run.

The pre-commit hook runs the secret scan and the personal-data scan on staged files. The
personal-data scan reads extra fixed strings from an untracked `.pii-denylist` file, one per line.

## Evaluation

```bash
npm run eval:golden                  # Precision@5 of the engine and both baselines on the golden set
npm run golden:label -- --auto-pool  # unlabelled pooled picks, systems hidden -> data/golden/pool.jsonl
npm run golden:label -- --apply <f>  # merges {query_id, film_id, label} lines into the labels
npm run eval:tune                    # one grid pass over the weights; report in eval/reports/
npm run eval:movielens               # optional MovieLens check; prints SKIP when unreachable
npm run gate:full                    # the quiet gate, the evaluation gate and the e2e specs
```

The golden set (`eval/golden/`) holds 48 queries and provisional fit/miss labels keyed by Wikidata
QID. Precision@5 counts an unlabelled pick as a miss, and a run fails with "label more" when fewer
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
- **TMDB** (optional, posters only, off by default): when the poster enrichment is enabled, the app
  shows the TMDB logo and this notice: "This product uses TMDB and the TMDB APIs but is not
  endorsed, certified, or otherwise approved by TMDB."

## Data licence

The MIT licence in `LICENSE` covers the source code only. It does not cover data. Downloaded and
derived data stay under their own licences and live in git-ignored folders (`data/`, `.cache/`).
The fixture catalog in `fixtures/catalog/` holds public facts from Wikidata (CC0), short
synopses written for this project, and vectors computed only from those synopses and from our own
mood prompts.

## Licence

Source code: MIT. See `LICENSE`.
