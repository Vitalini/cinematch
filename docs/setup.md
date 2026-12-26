# Setup and refreshes

[Front page](../README.md) · [All documentation](README.md)

Run the small demo or build a full catalogue.

- [Quick demo](#quick-demo)
- [Full catalogue](#full-catalogue)
- [On a phone](#on-a-phone)
- [Command line](#command-line)
- [Setup steps](#setup-steps)
- [Rebuilds and reports](#rebuilds-and-reports)
- [Cache, network and one process](#cache-network-and-one-process)

## Quick demo

The demo has 48 films. It needs Node.js 22.13 or newer and npm, but no key.
From the clone root, run these commands to try mood picks.

```bash
npm ci
npm run setup:fixture     # 48 films into data/pglite-fixture
```

Optional, for typed requests: download the model (about 110 MB) before you start the app.

```bash
npm run model:fetch
```

Then start the app:

```bash
DATABASE_URL=pglite:data/pglite-fixture npm run dev -- -H 127.0.0.1
```

Open <http://127.0.0.1:4310> and choose a mood. Moods, ratings and search work without the model. A small
catalogue gives short lists for narrow requests. `DATABASE_URL` selects the demo; without it the app opens
`data/pglite`, the full catalogue.

### First run not working?

- **No films, or the wrong catalogue.** Check `DATABASE_URL`: the demo needs `pglite:data/pglite-fixture`.
- **Moods work, but a typed request fails.** Run `npm run model:fetch`, then restart the app.
- **The database does not open.** Another process can hold the data folder. Stop the other server, setup or
  evaluation, then start again.

## Full catalogue

Requirements: Node.js 22.13 or newer and npm. No Docker, no keys. The first full build downloads
the embedding model (about 110 MB) and fetches data from Wikidata and Wikipedia; the plot step
alone takes about 45 minutes on the first run. Plan for about 700 MB on disk: about 440 MB for
the catalog, 130 MB of response cache and the model. The dependencies and the build files need more space.

```bash
git clone https://github.com/Vitalini/cinematch.git && cd cinematch
npm ci                 # dependencies and the git hooks
npm run setup          # model + catalog into data/ (resumable; stop and rerun at any time)
npm run dev -- -H 127.0.0.1   # http://127.0.0.1:4310
```

The build asks for about 12,000 films and then adds the listed animated films. The evaluated catalogue holds 12,584.
Your count can differ, because Wikidata changes.

Want to try it fast? `npm run setup -- --limit 300` targets 300 films at ingest. Setup then adds the
listed animated films and aims at 75 series, so this is no cap of 300 titles.
`npm run setup -- --status` prints one line per step. Rerun `npm run setup` to resume: finished steps are skipped.

At its end, a full setup tries to fill the release lists once. If it reports `not refreshed`, run
`npm run releases:refresh` later. Refresh daily to keep the lists current.
Setup adds no fresh films to the catalogue. [Release lists and fresh films](releases.md) describes both refreshes.

## On a phone

The commands above answer this computer only. To use a phone on the same network, stop the app and repeat your
launch command without `-- -H 127.0.0.1`. For the demo, keep `DATABASE_URL` in front of it. Then open
`http://<laptop-ip>:4310`. Do this only on a network you trust: the app has no login.

`npm run start` serves a production build: run `npm run build` first.

For another port, set `PORT`: `PORT=4321 npm run dev` (also for `npm run start`).

## Command line

From the command line, with no server:

```bash
npm run recommend -- --mood cozy --max-runtime 100 --company couple
npm run recommend -- --text "dark thriller under 2 hours"
npm run recommend -- --like "Mary Poppins" --modifier shorter --company kids
```

## Setup steps

`npm run setup` runs these steps in order. Each step records its status in the database, and a
finished step is skipped until an earlier step changes. `--only <step>` and `--from <step>` pick
steps; `--force` reruns them; `--prune` removes stored films outside a new selection.

| Step | What it does |
|---|---|
| `model:fetch` | downloads `Xenova/bge-base-en-v1.5` (q8, about 110 MB) into `.cache/models/` once |
| `ingest` | films, people and genres from the Wikidata Query Service |
| `extra` | the listed animated films of `catalog/animated-films.json` |
| `alt-titles` | original and alternate titles, for search and typed titles |
| `genres` | the genre groups of the animated and listed films, from their stored genre ids |
| `plot` | the plot section of each film's English Wikipedia article, one page per request; about 45 minutes on the first run, cached afterwards |
| `text` | the Wikipedia lead and the model text: title, year, description, genres, directors, then the first 250 words of the plot, or the lead |
| `embed` | one 768-dimension unit vector per film, computed locally; texts over 512 tokens are cut to fit |
| `axes` | zero-shot mood axes, mood fits and the family flag |
| `tags` | the committed tags of `catalog/film-tags.jsonl`, over the zero-shot rows |
| `derive` | quality and popularity percentiles and one centroid per mood |
| `series` | about 3,000 notable TV series with their cast; about 5 minutes on the first run |
| `origin` | the countries and languages of each film, for typed conditions |
| `kinds` | the wider genre kinds of each film; they only leave films out |

After these steps, and unless you name one with `--only`, setup tries to fill the release lists once.

## Rebuilds and reports

```bash
npm run setup:fixture                   # the 48-film fixture into data/pglite-fixture
npm run catalog:reconcile               # film count, runtime and genre coverage
npm run text:report                     # share of films with a full lead
npm run embed:report                    # every film text has a current vector
npm run axes:report -- "Die Hard"       # axis values of named films
```

`npm run setup -- --only kinds` fills the wider genre kinds of a catalogue from before that step.

## Cache, network and one process

Requests to Wikidata and Wikipedia are serial, carry a User-Agent that names this repository,
honour `Retry-After` and stop after three rate-limit responses in a row. Responses are cached in
`data/cache/`. Stop the server before `npm run setup` or an evaluation: PGlite allows one process
per data folder.
