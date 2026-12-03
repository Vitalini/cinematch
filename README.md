<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.png">
    <img src=".github/assets/banner-light.png" alt="CineMatch: five picks for your taste and tonight's mood" width="800">
  </picture>
</p>

<p align="center">
  <b>An open film recommendation engine: five picks for your taste and tonight's mood.</b><br>
  Open data, runs on your machine, no tracking.
</p>

<p align="center">
  <a href="https://github.com/Vitalini/cinematch/actions/workflows/ci.yml"><img src="https://github.com/Vitalini/cinematch/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-a8321b" alt="Licence: MIT"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D22.13-1d1915?logo=node.js&logoColor=white" alt="Node.js 22.13 or newer">
  <img src="https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white" alt="TypeScript">
  <a href="https://www.wikidata.org/wiki/Wikidata:Licensing"><img src="https://img.shields.io/badge/data-Wikidata%20CC0-339966" alt="Data: Wikidata CC0"></a>
  <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/PRs-welcome-f2795a" alt="PRs welcome"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/hero-dark.webp">
    <img src=".github/assets/hero-light.webp" alt="The Tonight screen: twelve mood buttons and five picks, each with the reason it was chosen" width="900">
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
- **"Like this film, but…"** Similar finds films close to one you name, made lighter, darker,
  shorter or newer.
- **Search** every title by name, or a director or an actor. It ignores case and accents and
  tolerates a typo or two.
- **Three one-tap ratings** on cards, list rows and Taste tiles: Loved it, It was OK, Not for me.
  Tap the checked level to clear it. Rated films count as seen and leave the next picks.
- **Taste**: about 30 well-known films, title search and theme packs of up to 24 films. Every tap
  saves at once; Show my picks works at any count. Each theme has badges for 10 rated and 10 loved.
- **About you**: seven optional questions shape the first Taste films and mood picks. Skip saves
  nothing; a starting-point sentence on Taste and Stats links back to edit the answers.
- **Optional year of birth**: skip it, change it or remove it in About you or History. It enables
  suitability rules for minors and a mild age prior for generic mood requests.
- **Stats**: films and series seen, time watched, a three-way rating split, badges, most-loved
  genres, favourite genres, directors, actors and decades.
- **TV series**: mark a series seen in full or by seasons and rate it; watch time counts toward
  Stats.
- **Admin**: curate titles, add from Wikidata, run maintenance jobs, manage profiles and restore backups.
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
| Parse | Rules read the runtime ("under 2 hours"), the company, "like *film*" and words like "documentary". What is left is embedded locally and matched to the nearest mood only when it clearly beats the second best. | `src/server/parse-text.ts` |
| Candidate filter | Hard filters as SQL: runtime limit, company and viewer-age suitability, no films you saw, hid or disliked. | `src/server/candidates.ts`, `src/engine/filters.ts` |
| Semantic vectors | Every film's text (title, description, genres, directors, plot) is a 768-dimension vector from `bge-base-en-v1.5`, computed on your machine at setup. Retrieval uses pgvector inside PGlite. | `src/data/embed/`, `src/server/candidates.ts` |
| Mood fit | Each film has four mood axes (tone, pace, intensity, complexity) from a zero-shot tagger, and a fit to each of the 12 moods: half genre match, half embedding percentile. | `src/data/axes/`, `src/engine/moods.ts` |
| Taste vector | Loved films, legacy ratings of 8 or more and the watchlist add up to a taste vector; dislikes pull it away. It was OK excludes a film without tuning taste. Taste reaches half its weight at two ratings. | `src/server/profile.ts`, `src/engine/weights.ts` |
| Ranking | A weighted score of taste, mood, quality, popularity and content similarity, then maximal marginal relevance for variety, with at most two films per series or primary genre. | `src/engine/score.ts`, `src/engine/mmr.ts` |
| Reasons | Every pick carries structured reason facts ("close to a film you loved", "fits the mood: slow pace and layered", critic score). Templates turn them into English lines. | `src/engine/reasons.ts`, `src/server/reason-templates.ts` |

The engine in `src/engine/` is pure: no database, model, network, clock or randomness. The same
input gives the same five films. `src/server/recommend-service.ts` wires the parser, the
candidates and the engine together for the API.

**The age layer is optional.** With no year of birth, rankings and scores are unchanged.
For minors, suitability rules apply to every request, the default Taste grid and theme packs.
Below 13 the existing kids rule applies; from 13 to 17, known age ratings take priority over a
low-intensity, non-horror proxy for unrated films. Age uses the current UTC year minus the birth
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

Watch company adds a lean on generic requests with the default solo company. Partner leans
toward gentler tone and Friends toward pace, with weight 0.04; Alone adds no lean. Kids leans
toward family films: films that pass the kids rule and have a family-leaning genre. The 30 family
films that fit the mood best join the mood's 30 best fits, and every family film gets 0.05, or
0.025 when other company is chosen too: the mood still orders each group, and the lean chooses
between them. A pick it brought in says "You said you watch with kids". Neither lean fades. Kids
stays a soft lean: it does not enable the hard kids filter or change Tonight's company selection.
The optional year still controls the age rules described above.

**An explicit request wins.** A named topic disables the ceiling and stated score terms. A named
genre lifts its never filter and keeps films of that genre even if they also have another never
genre. A seed film lifts its own genres. Other never genres still apply, and the viewer's age
rules always hold. Without answers, scores and picks are unchanged. A stated reason appears
only when the loved-genre or era term brought the film into the picks.

**No LLM at run time.** The default path uses rules, local embeddings and templates. Two optional
layers exist and are **off by default**: an LLM that parses free text and rewords reasons, and
TMDB posters. TMDB data is display-only and never reaches the ranking.

## Quality

Precision@5 on three golden sets, against two baselines, on the 12,000-film catalog
(`catalogVersion wd-2026-11-16`):

| Set | Queries | CineMatch | Genre-only baseline | Most-popular baseline |
|---|---:|---:|---:|---:|
| Main set | 48 | **0.642** | 0.504 | 0.200 |
| Relevance set (blind) | 20 | **0.560** | 0.280 | 0.110 |
| Mood set (blind) | 24 | **0.433** | 0.375 | 0.125 |

Reproduce on your own catalog:

```bash
npm run eval:golden                       # main set
npm run eval:golden -- --set relevance    # relevance set
npm run eval:golden -- --set mood         # mood set
```

How to read it:

- The main-set labels come from a blind pool: the top 10 of every system, judged with the system
  names hidden. The relevance and mood sets were labelled before the engine's picks were seen.
- An unlabelled pick counts as a miss. The table gives the score; each run also prints coverage.
- **All labels are provisional and were written by one judge.** Treat the numbers as a regression
  signal, not as a benchmark. More judges are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md).
- `npm run gate:full` blocks a change when the engine stops beating both baselines on the main set.

### Age prior

Measured on the 12,000-film copy with `ageEra = 0.1`, `kidsMood = 0.05` and `kidsFamily = 0.25`,
as recorded in the [taste plan](.docs/plans/2026-11-29-taste-ratings-badges-age-plan.md#deviations).
The rules and queries were fixed before the picks were inspected.

| Birth year | Suitability | Family-leaning top 5 | Median release year: prior | Era weight 0, same viewer | No birth year | Explicit-request equality |
|---|---:|---:|---:|---:|---:|---:|
| 2016 | 100% (75/75) | 100% (60/60) | 1995 | 1978.5 | 1987 | 3/3 |
| 2011 | 100% (75/75) | — | 2004.5 | 1987.5 | 1987 | 3/3 |
| 2008 | 100% (75/75) | — | 2007 | 1992 | 1987 | 3/3 |
| 1990 | — | — | 2005 | 1987 | 1987 | 3/3 |
| 1960 | — | — | 1982 | 1987 | 1987 | 3/3 |

Suitability means passing the app's rule, not a human assessment of each film. The family-leaning
column counts a child's top-5 picks on the generic queries whose top 30 holds at least five
family-leaning films; each of those picks must have a family-leaning genre. The same-viewer
comparison holds the suitability filter constant and turns off only the era term. Explicit
requests keep the same ranking with and without the priors. Reproduce with
`npm run eval:age -- --dir <catalog-copy>`; the report is `eval/reports/age.json`.

### About you

Measured on the same 12,000-film catalog with `aboutGenre = 0.1`, `aboutEra = 0.1`,
`aboutCompany = 0.04`, `aboutKids = 0.05` and `aboutHalfRatings = 10`. The rules and numbers are recorded in the
[About you plan](.docs/plans/2026-12-02-about-you-plan.md#api-and-engine-as-built-part-a).

| Profile | Never pass | Explicit unchanged | Loved share: answers / empty | Ceiling pass | Loved share at 0 / 10 / 40 | Family-film share: answers / without Kids | Mood fit: answers / without Kids |
|---|---:|---:|---:|---:|---:|---:|---:|
| Empty | — | — | — | — | — | — | — |
| Couple | 93/93 | 7/7 | 0.78 / 0.52 | 60/60 | 0.78 / 0.77 / 0.68 | — | — |
| Family | 93/93 | 7/7 | 0.68 / 0.05 | 60/60 | 0.68 / 0.55 / 0.35 | 0.70 / 0.13 | 0.795 / 0.847 |
| Noir | 93/93 | 7/7 | 1.00 / 0.83 | — | 1.00 / 1.00 / 0.93 | — | — |
| Friends | 93/93 | 7/7 | 0.50 / 0.30 | — | 0.50 / 0.47 / 0.38 | — | — |
| Parents | — | 7/7 | — | — | — | 0.27 / 0.00 | 0.885 / 0.905 |
| Child | — | 7/7 | — | — | — | — | — |

Never and ceiling columns count picks that pass the rule, not human suitability assessments.
The child passes the age rule on 95/95 picks. Family watches only with kids; Parents are the
Couple answers with kids added. A1–A6 and A9–A13 pass and block the full gate: A10 needs at least
0.60 of the generic picks to be family films when Kids is the only company, A11 needs Kids beside
other company to raise that share, A12 allows the kids line only on family films (34/34 and
15/15), and A13 keeps the mean mood fit with Kids at 0.9 or more of the fit without Kids. A7 (era
shift) and A8 (company lean) are report-only. Empty answers keep the golden scores at
0.642 / 0.560 / 0.433. Reproduce with `npm run eval:about -- --dir <catalog-copy>`;
the report is `eval/reports/about.json`.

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
<summary><b>Optional layers: TMDB posters and the LLM</b></summary>

<br>

Copy `.env.example` to `.env`; each variable there has a comment. Without these variables the app
behaves exactly as with no keys, and each command prints `SKIP: <reason>` and exits 0.

| Layer | Turn it on | What it adds |
|---|---|---|
| Posters | `TMDB_API_TOKEN`, an approved TMDB logo saved as `public/tmdb-logo.svg`, then `npm run tmdb:enrich` | a poster and a TMDB rating badge on cards, with the TMDB credit |
| LLM wording | `ANTHROPIC_API_KEY` and `LLM_ENABLED=true` (`LLM_MODEL`, default `claude-haiku-5-5`; `LLM_DAILY_CALL_CAP`, default 300) | the server parses free text with the LLM and rewords the first reason line of each pick |
| LLM tagging | `ANTHROPIC_API_KEY` and `LLM_ENABLED=true` (`TAG_COST_CAP_USD`, default 10), then `npm run tag:haiku` | mood axes and mood fits from the Message Batches API instead of the zero-shot tagger |

- **Posters** are display-only: TMDB data never reaches the embeddings, the mood axes, the
  ranking, the reasons or an LLM prompt. A lint rule and a test enforce this. Rows older than six
  months are never shown; `npm run tmdb:purge` deletes all TMDB data. TMDB allows non-commercial
  use only.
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
| `POST /api/v1/recommend` | `{ moodId?, text?, maxRuntimeMin?, company?, seed?, k? }` → five picks with reason lines; `understood.without?` lists active never genres and `understood.ceiling?` reports the intensity ceiling |
| `GET /api/v1/search?q=&limit=` | films, series and the titles of matching people, with the profile's seen state and rating |
| `GET /api/v1/stats` | counts, time on films and series, ratings, favourites, decades and a 12-month timeline |
| `GET /api/v1/films/search?q=` | up to eight films by title, for the onboarding and seed pickers |
| `GET`/`POST /api/v1/onboarding` | films, ratings, minMarks, birthYear, about and ordered theme offers; `?pack=<themeId>` loads a pack without never genres; POST saves ratings |
| `GET /api/v1/badges` | rated and loved progress for each visible theme |
| `POST /api/v1/reactions` | `{ filmId, kind, rating?, requestId? }` with kind `watchlist`, `seen`, `not_this`, `hide`, `love` or `dislike`; the latest reaction per film wins |
| `DELETE /api/v1/reactions` | `{ filmId, list }` takes a film off `watchlist`, `history`, `hidden` or `not_this` |
| `PUT`/`DELETE /api/v1/series/watch` | marks a series seen in full or by seasons and rates it, or un-marks it |
| `GET /api/v1/profile/lists` | watchlist, history, hidden and "not this" films, and watched series |
| `GET`/`PATCH`/`DELETE /api/v1/profile` | GET returns summary, birthYear and about; PATCH replaces either or both (null clears); DELETE deletes the profile and clears the cookie |
| `GET /api/v1/health` | film and series counts and the language-model state |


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

## Admin

Open **More → Admin** or `/admin` on the machine running CineMatch. The admin changes the
running database; stop the server before using a terminal command that opens the same PGlite folder.

| Screen | What it does |
|---|---|
| Overview | Catalog and profile counts, field coverage, model state and the last job |
| Titles | Search and filter films and series; edit facts and film mood axes; hide, reset or delete a title |
| Add title | Preview a Wikidata name, Q-id or English Wikipedia link, then add a film or series |
| Jobs | Refresh series or film facts, grow the film catalog, recompute axes, embed pending titles and prune season items; show progress and logs, or cancel |
| Profiles | Rename, export or import marks, reset, delete and use a profile on this device |
| Backups | Create, download, delete and restore database copies; manage the folders kept before a restore |

Edits are overrides: source refreshes do not erase them. Hidden titles leave picks, onboarding
and public search but keep old marks. Titles used by evaluation sets cannot be deleted; hide
them instead. Only one job runs at a time. Adding a film without the local model still makes it
searchable; run **Embed pending titles** after the model is available to include it in picks.

### Access

Without `ADMIN_TOKEN`, the admin is in local mode: it opens only for local requests. It checks
the socket peer, Host and forwarding headers; non-local requests get 404. `npm run dev` has local
mode on. A production server (`npm run start`) has it only with `ADMIN_LOCAL=1`: a proxy on the
same machine, such as the nginx default `proxy_pass http://127.0.0.1:4310;`, sends a loopback Host
and no forwarding headers, so every request it passes on looks local. The Admin entry appears
under More only when this browser has access.

Set `ADMIN_TOKEN` to at least 24 characters on any deployment, and always when the app is
behind a proxy or tunnel. A shorter token turns the admin off for every request, and the server
logs a warning. Use HTTPS for remote access. With the token set, `/admin/login` is required even on
localhost. Login creates an httpOnly, SameSite=Strict cookie for 30 days; HTTPS also sets Secure.
Log out clears the cookie. Changing the token or `COOKIE_SECRET` invalidates existing sessions.
An admin API request that a page of another site starts (`Sec-Fetch-Site: cross-site`) gets 403,
also a GET.

| Variable | Default and purpose |
|---|---|
| `ADMIN_TOKEN` | Unset: local mode. Set a value of at least 24 characters to require login on every admin page and API call. |
| `ADMIN_LOCAL` | Unset, `0` or `false`: local mode in `npm run dev` only. `1` or `true`: also on a production server. Other values are a settings error. No effect when `ADMIN_TOKEN` is set. Never set it behind a proxy or tunnel. |
| `BACKUP_DIR` | The PGlite folder name plus `-backups`; stores database copies. |

A restore temporarily pauses database access, then resumes automatically. It keeps the replaced
PGlite folder as a pre-restore copy. Downloads are `.tar.gz` archives. PostgreSQL backup and
restore are not available here; use `pg_dump` and PostgreSQL restore tools.

### What stays in the terminal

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
    <td width="33%"><img src=".github/assets/picks-phone.webp" alt="Picks on a phone"></td>
    <td width="33%"><img src=".github/assets/rating-card.webp" alt="A cozy film pick with Loved it selected"></td>
    <td width="33%"><img src=".github/assets/phone-dark.webp" alt="Stats on a phone, dark theme"></td>
  </tr>
  <tr>
    <td align="center">Picks on a phone</td>
    <td align="center">A cozy pick rated Loved it</td>
    <td align="center">Stats on a phone, dark theme</td>
  </tr>
  <tr>
    <td colspan="2"><img src=".github/assets/search-dark.webp" alt="Search by a director's name, dark theme"></td>
    <td><img src=".github/assets/series-card.webp" alt="A TV series card with Loved it selected"></td>
  </tr>
  <tr>
    <td colspan="2" align="center">Search by title or by a director or an actor</td>
    <td align="center">TV series with seasons and watch time</td>
  </tr>
  <tr>
    <td colspan="3" align="center"><img src=".github/assets/about-phone.webp" width="390" alt="The About you screen on a phone"></td>
  </tr>
  <tr>
    <td colspan="3" align="center">Optional answers shape your starting point</td>
  </tr>
  <tr>
    <td colspan="3" align="center"><img src=".github/assets/taste-phone.webp" width="390" alt="Taste on a phone with the starting-point summary and first films"></td>
  </tr>
  <tr>
    <td colspan="3" align="center">Rate films and explore theme packs</td>
  </tr>
  <tr>
    <td colspan="3"><img src=".github/assets/stats.webp" alt="Stats with three rating levels and earned badges"></td>
  </tr>
  <tr>
    <td colspan="3" align="center">Rating levels and earned badges</td>
  </tr>
</table>

Screenshots come from a demo profile. Taste, rating, series and Stats images show the three-level
ratings and badges. Film covers without a poster are generated from each film's genre, tone and id.

## Data and licences

| Source | Used for | Licence | In this repository |
|---|---|---|---|
| [Wikidata](https://www.wikidata.org/wiki/Wikidata:Licensing) | films, series, people, genres, ids | CC0 1.0 | facts in the 48-film fixture only |
| [English Wikipedia](https://en.wikipedia.org/wiki/Wikipedia:Copyrights) | leads and plot sections for the model text; excerpts on cards, linked to the article | CC BY-SA 4.0 | no (built locally) |
| [`BAAI/bge-base-en-v1.5`](https://huggingface.co/BAAI/bge-base-en-v1.5) | text embeddings | MIT | no (downloaded at setup) |
| TMDB (optional) | posters and a rating badge, display only | TMDB API terms, non-commercial | never |
| MovieLens `ml-latest-small` (optional) | an extra offline check | GroupLens, research use | never |
| Fraunces, Inter (`@fontsource-variable`) | typefaces | SIL Open Font License 1.1 | via npm |
| Lucide (`lucide-react`) | icons | ISC | via npm |

The MIT licence covers the source code only, not data. Downloaded and derived data stay under
their own licences in the git-ignored `data/` and `.cache/` folders. The fixture in
`fixtures/catalog/` holds Wikidata facts, synopses written for this project and vectors computed
from them; `npm run fixture:check-copy` checks that no synopsis copies 8 words in a row from its
Wikipedia lead. When the TMDB layer is on, the About page shows: "This product uses TMDB and the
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
scripts/       the gate, the scans, the CLI and helpers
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

Run only the admin browser specs (including phone target checks):

```bash
bash scripts/e2e.sh 'admin-.*\.spec\.ts|tap-targets\.spec\.ts'
```

The e2e script builds fresh fixture databases and one production build. Playwright starts local
mode (`ADMIN_LOCAL=1`) on `PW_PORT` (default 4317) and token mode on `PW_PORT + 1`, with a public test token and
its own `data/pglite-e2e-token` folder. Existing specs run only in the local project. Both servers
use `ADMIN_TEST_JOBS=1` and `CINEMATCH_HTTP_FIXTURES=e2e/fixtures/admin-http.json`: Wikidata and
Wikipedia requests use recorded responses, and unknown requests fail instead of using the network.
The fixtures reuse the unit-test recordings with synthetic ids and titles to leave the public
fixture catalog unchanged. Rebuild them offline with
`node_modules/.bin/tsx e2e/fixtures/build-admin-http.ts`.

## Limitations

- **Age is not a parental control.** The year is self-reported and editable, with no lock or PIN.
  Search, title pages and History are not age-filtered. Series do not enter the picks.
- **Suitability data are incomplete.** MPA ratings cover 30.5% of the measured film catalog,
  mainly recent US films. The kids rule passes 914 films. Among MPA-rated films that pass the
  teen proxy alone, 42% are R or NC-17: the proxy is weak. Known ratings always take priority.
- **About you answers are recommendation inputs, not a parental control.** Never genres and
  intensity do not filter search, title pages, History or My list.
- **The About you answers and year of birth stay on this machine**, in the local profile row.
  They are not in browser storage, cookies, recommendation logs or the marks export, and are not
  sent to the optional LLM. The admin profile list shows an age band and whether answers are
  filled, not their values. An admin backup download contains the About you answers and year of
  birth. Clearing answers or the year, resetting or deleting the profile removes the corresponding
  data from the live profile; existing backups keep their snapshot.

- **Mood fit is generous.** A mood button admits films that fit only part of the mood; the mood
  set's 0.433 shows the gap.
- **"Similar to a film" is weak.** It ranks by the similarity of the film texts, so picks can
  share a topic with the seed and still miss its feel.
- **Few animated films.** The catalog takes Wikidata items typed "film"; most animated features
  are typed "animated film" or "anime film" instead, so the catalog holds only 79 of them.
  Adding those classes is blocked on more golden labels.
- **Series are not in the picks.** They appear in search, History and Stats only.
- **Episode runtime is estimated for about half of the series**: Wikidata has no runtime for
  about 46% of them, so the app uses a genre default and labels the time "about".
- English only, one device profile per browser, labels from one judge.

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
