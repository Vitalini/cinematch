# CineMatch

CineMatch picks 5 films for tonight. You choose a mood, a time limit and the company, or you type a
request. Each pick comes with a reason. The catalog is built locally from Wikidata and English
Wikipedia. The app needs no API keys, no Docker and no hosted services.

Status: early development. This stage holds the repository skeleton, the database schema, a small
fixture catalog and the Wikidata catalog ingest.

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
npm run setup -- --limit 300            # fast sample of the Wikidata catalog
npm run setup                           # full catalog (about 12,000 films)
npm run catalog:reconcile               # checks the stored catalog
```

`npm run setup -- --status` prints one line per setup step. The step is resumable: run it again after
an interruption and it continues. Wikidata responses are cached in `data/cache/wikidata/`; delete
that folder to fetch fresh data. The ingest sends serial requests with a User-Agent that names this
repository, and it stops after three rate-limit responses in a row.

## Checks

```bash
npm run gate        # prints PASS, or FAIL: <step> (<log>)
```

The gate runs the secret scan (secretlint) over the tree and the whole git history, the
personal-data scan (`scripts/scan-pii.sh`), the type check, the linter and the unit tests. It needs
no network and no catalog. Logs go to `.gate-logs/`.

The pre-commit hook runs the secret scan and the personal-data scan on staged files. The
personal-data scan reads extra fixed strings from an untracked `.pii-denylist` file, one per line.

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
The fixture catalog in `fixtures/catalog/` holds public facts from Wikidata (CC0) and short
synopses written for this project.

## Licence

Source code: MIT. See `LICENSE`.
