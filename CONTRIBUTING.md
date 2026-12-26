# Contributing to CineMatch

Thank you for your interest. CineMatch is a small project, so the rules are short.

## Before you write code

- For a bug, open an issue with the steps to reproduce it.
- For a bad pick, use the "Bad pick" issue form: the request, the picks and what you expected.
- For a new feature or a change to the ranking, open an issue first and describe the idea. A change
  to the engine needs a measured result (see "Evaluation" below), so agree on the approach before
  you build it.

## Development setup

You need Node.js 22.13 or newer and npm. No Docker, no API keys.

```bash
git clone https://github.com/Vitalini/cinematch.git && cd cinematch
npm ci                   # dependencies and the git hooks
npm run gate             # prints PASS on a fresh clone: no catalog, no network needed
npm run setup:fixture    # a 48-film fixture catalog in data/pglite-fixture
npm run setup            # the full catalog in data/pglite (see docs/setup.md for time and size)
npm run dev -- -H 127.0.0.1   # http://127.0.0.1:4310
```

## The gate

```bash
npm run gate        # secret scan, personal-data scan, link check, type check, lint, unit tests
npm run gate:full   # also the evaluation gate on your local catalog and the e2e specs
```

`npm run gate` prints `PASS`, or one `FAIL: <step> (<log>)` line per failed step. Logs are in
`.gate-logs/`. CI runs the same command on every pull request. Run `npm run gate:full` when your
change touches the engine, the data build or the UI. The e2e specs need a Chromium for Playwright
(`npx playwright install chromium`, once).

## Tests

- Unit tests use Vitest and live next to the code in `__tests__/` folders.
- The engine in `src/engine/` is pure: no database, model, network, clock or randomness. Test it
  with plain inputs.
- Tests run without the film catalog and without the embedding model. Use the fixture in
  `fixtures/catalog/` and its committed vectors.
- A new behaviour gets a test that fails without the change.

## Commits and pull requests

- One logical change per commit. The subject line is an imperative sentence in plain English
  ("Fit the desktop header on one row"), and the body says what changed and why.
- The pre-commit hook runs the secret scan and the personal-data scan on staged files. Do not skip
  it. The personal-data scan rejects absolute home paths and email addresses other than GitHub
  noreply addresses.
- Never commit downloaded or derived data: the catalog, Wikipedia text, model weights, TMDB data or
  MovieLens data. That includes film images, the TMDB logo and screenshots with film images. They stay in the git-ignored `data/` and `.cache/` folders, and
  the logo in the git-ignored `public/tmdb-logo.svg`. Tests use drawn stand-ins and never call TMDB.
- Add a line to `CHANGELOG.md` under "Unreleased" when the change is visible to users.
- Fill in the pull request template, including the measured result for an engine change.

## Evaluation and the golden sets

The golden sets in `eval/golden/` measure the engine. They only stay useful if labels are honest.

- **Never label a film after you have seen the engine's picks for that request.** The relevance set
  and the mood set were labelled before any engine output. Keep it that way.
- New labels for the main set come from the blind pool: `npm run golden:label -- --auto-pool` lists
  the pooled top 10 of every system with the system names hidden.
- Label by Wikidata QID, never by title.
- An unlabelled pick counts as a miss. Read every score together with its coverage.
- An engine change reports Precision@5 on all three sets before and after
  (`npm run eval:golden`, `-- --set relevance`, `-- --set mood`). Keep a change only when neither
  the main set nor the newest set falls.

## Licence

By contributing, you agree that your contribution is licensed under the MIT licence in
[`LICENSE`](LICENSE). Data you add (labels, fixture synopses) must be your own writing or come
from a CC0 source.
