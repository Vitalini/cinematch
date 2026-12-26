# Development

[Front page](../README.md) · [All documentation](README.md) · [Contributing](../CONTRIBUTING.md)

Find the code and run the checks before contributing.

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
npm run links       # only the links and anchors of the Markdown files
```

The gate runs the secret scan over the tree and the whole git history, the personal-data scan,
the link check of the Markdown files, the type check, the linter and the unit tests. It needs no network and no catalog, and CI runs it
on every pull request ([workflow](../.github/workflows/ci.yml)). `gate:full` adds the evaluation gate on your local catalog and the e2e
specs on a fresh fixture catalog (`npx playwright install chromium` once first).

The Admin jobs browser spec needs the embedding model. Run `npm run model:fetch` once
in this checkout before running that spec or the full gate.

### Browser specs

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
SHOTS_DIR=data/shots npm run shots                       # all of them; git ignores data/
SHOTS_DIR=data/shots npm run shots -- --grep search      # only the states of Search
npm run shots -- readme                                  # the pictures of the README and the guide, in .github/assets
```

Without `SHOTS_DIR` they go to `cinematch-shots` in the temporary folder of the system, never into the
repository. The script uses the build, the fixture catalogue and the ports of the e2e specs, so it runs
beside a server of yours, but not beside the specs. A new state is one entry in `e2e/screens.capture.ts`.

The pictures of the front page and the guide come from `e2e/readme.capture.ts`. They show the small fixture
catalogue, a demo profile and a fixed day. A typed request needs the local model: run `npm run model:fetch` once.
The run uses one server with no TMDB token and film images off. It fails when a page asks another host for
anything, when a picture is no drawn scene, when the edge cuts a control, when a caption is no longer true, or when a
file is over its size limit. `hero-phone` and `stats-phone` are the views for screens up to 640 px.
