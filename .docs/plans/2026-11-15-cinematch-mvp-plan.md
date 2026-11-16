---
title: CineMatch MVP - Plan
type: feat
date: 2026-11-15
origin: .docs/plan.md
artifact_contract: ce-unified-plan/v1
product_contract_source: legacy-requirements
execution: code
---

# CineMatch MVP - Plan

---

## Goal Capsule

- **Objective:** a user opens the app on a phone, picks a mood, a time limit and the company (or types a request), and gets 5 films for tonight with a reason on each card. The app runs on a laptop with no API keys, no Docker and no hosted services.
- **Means:** a key-free catalog built from Wikidata and English Wikipedia, local embeddings, zero-shot mood axes, and a pure TypeScript engine (vector retrieval, filters, weighted ranking, MMR) behind a separate HTTP API (KTD1, KTD3, KTD6).
- **Authority hierarchy:** owner decisions (Key Decisions D1–D3 and the "Decisions" table in `.docs/plan.md`) > Product Contract (R-IDs) > Planning Contract (KTD-IDs) > unit Approach text. "Licence and source facts" binds every layer.
- **Build profile:** 7 stacked PRs, each with at most 3 units. PR N branches from PR N−1. Nothing merges into `main` before review.
- **Build rules:**
  - A secret-scan or personal-data-scan finding stops the commit. It is never bypassed.
  - Where a requirement leaves a choice open, the option this plan names as the default applies.
- **Shipping:** each PR is opened as a draft and reviewed before it merges. Hosting and making the repository public come after the MVP.

---

## Product Contract

### Summary

CineMatch builds a local catalog of about 12,000 films from Wikidata (CC0) and English Wikipedia leads (CC BY-SA). It embeds each film's text with a local model and derives 4 mood axes and 12 mood fits from embedding similarity and genre priors, with no LLM. A request (mood button or free text, runtime limit, company, optional seed film) goes through the engine, which returns 5 diverse films with structured reasons. Templates turn those reasons into English text. The UI is an English, mobile-first PWA with an anonymous device-cookie profile. TMDB posters and an LLM (Claude Haiku) are optional add-ons behind environment flags. Neither one is needed, and neither one feeds the ranking.

### Problem Frame

Genre filters and popularity lists do not answer "what fits tonight". The owner wants picks that combine taste, mood and hard constraints, with quality measured. `.docs/plan.md` settles the scenarios. This plan builds them with zero keys and no hosted services (D2, D3).

### Requirements

**Catalog and data**
- R1. `npm run setup` builds a local catalog of the target size (default 12,000, minimum 8,000 films, no series) from Wikidata and English Wikipedia with no key. The step is resumable and has a `--limit` option.
- R2. No TMDB content reaches embeddings, mood axes, quality, ranking or any LLM prompt (D1).
- R3. Every film shown has an English title, year, runtime, genres and a short description. A film with no poster gets a typographic card.

**Recommendation behaviour**
- R4. Tonight's picks: given a mood (one of 12, or none), a max runtime, the company (solo, couple, kids) and the profile, the API returns up to 5 films with structured reasons.
- R5. Free text: a typed request becomes an engine request by rule-based constraint extraction plus a runtime query embedding from the same local model. No LLM is needed.
- R6. Similar-to-film: a seed film plus modifiers (lighter, darker, shorter, faster) returns films close to the seed and shifted on the named axes.
- R7. Results never contain films the profile marked seen, hidden or disliked. Results always respect the runtime and company filters.
- R8. The top 5 holds at most 2 films of one franchise or series, and at most 2 of one primary genre.
- R9. The same input and the same catalog version give byte-identical output.
- R10. When the optional LLM is enabled, it never introduces a film. LLM output that names a film outside the engine's result is discarded.

**Profile and feedback**
- R11. A profile is anonymous. It is bound to a signed device cookie and created on the first visit.
- R12. Onboarding lets the user mark 10–15 films as love, not for me, or not seen.
- R13. Reactions (add to list, watching now, seen with a rating, not this, hide) update the profile and the next pick list.
- R14. The user sees a watchlist and a history with ratings.

**UI**
- R15. The UI is in English. Every UI string comes from one dictionary module.
- R16. The UI shows attribution for each source it displays: Wikipedia (CC BY-SA, with a link to the article), Wikidata (CC0 credit), and TMDB (logo plus notice) only when TMDB data is shown.

**Quality gates**
- R17. Before any UI PR, the engine beats both baselines on golden-set Precision@5, and on MovieLens NDCG@10 when that optional step ran. This rule lives in "Evaluation harness".
- R18. The release bar from `.docs/plan.md` is Precision@5 ≥ 0.6, NDCG@10 above both baselines, and 7 of 10 test evenings. In the MVP it is reported, not enforced, because the golden labels are provisional. It becomes a hard gate after the owner's label review ("After the MVP").

**Public repository**
- R19. Every commit is fit to publish: no secrets, no personal data, no third-party data. This rule lives in "Public-repo hygiene".

### Key Decisions

All are final and are not revisited here.

- **D1 Data.** The backbone is Wikidata plus English Wikipedia: ids, title, year, runtime, genres, people and model text. TMDB is an optional, display-only enrichment (poster, rating badge, attribution) that runs only when `TMDB_API_TOKEN` is set. The quality signal never uses TMDB. Governs R1, R2, R3, R16.
- **D2 Zero keys, zero infrastructure.** PGlite with pgvector through Drizzle, and no Docker. A zero-shot embedding tagger instead of an LLM. Runtime query embedding plus rules for free text. Template "why" lines. The LLM, and a Haiku batch tagger, sit behind flags with mocked tests and are not run in the MVP. Node 26 and npm only. Governs R1, R5, R10.
- **D3 MVP delivery.** At most 7 stacked PRs, each with ≤ 3 units. Scripted acceptance checks. One `npm run setup`. A committed fixture catalog for network-free tests. Provisional golden labels and one automated tuning pass. MovieLens is optional. Governs R1, R17, R18.
- **Non-commercial, owner and friends only.** Governs R19.
- **Mobile-first web PWA. The recommendation API is separate from the UI.** Governs R4, R11.
- **Everything is in English: UI, data, moods, golden set, reasons.** Governs R3, R15.
- **Engine and evaluation land before the UI.** Governs R17.

### Scope Boundaries

- Not built in the MVP: see "After the MVP".
- Deferred past MVP: translations (a `film_translation` table and a second dictionary), "where to watch", group picks, Letterboxd/IMDb import, collaborative filtering, series, magic-link sign-in, the Telegram bot, the Wikipedia pageviews signal.
- Outside the product: scraping; ads, paid tiers or affiliate links.

---

## Planning Contract

### Licence and source facts

All pages were read on 2026-11-15. VERIFIED means the stated clause was read on the official page. UNVERIFIED means the page does not state it.

**Sources the app depends on**

| ID | Fact | Source | Status | Design consequence |
|---|---|---|---|---|
| W1 | Wikidata structured data is CC0. | https://www.wikidata.org/wiki/Wikidata:Licensing | VERIFIED | Catalog facts, ids and Wikidata descriptions may be stored, displayed and committed. |
| W2 | WDQS endpoint is `https://query.wikidata.org/sparql`. The query deadline is 60 s. Each client (User-Agent plus IP) gets 60 s of processing per 60 s and 30 error queries per minute. The limit is 5 parallel queries per IP. Over a limit the server returns HTTP 429 with `Retry-After`, and clients that keep sending may be banned. Clients must send a good User-Agent. | https://www.mediawiki.org/wiki/Wikidata_Query_Service/User_Manual | VERIFIED | Ingest runs serial queries split by release year and by batches of QIDs, honours `Retry-After`, and stops after 3 consecutive 429s (U3). |
| W3 | Wikimedia User-Agent: `<client>/<version> (<contact>) <library>/<version>`. A website is enough as contact. Generic agents may get HTTP 403. | https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy | VERIFIED | User-Agent `CineMatch/<version> (<repo URL>)`, with the URL taken from `package.json` `repository`. No personal contact. |
| W4 | Wikipedia text is CC BY-SA 4.0 (and GFDL). Reuse needs credit, share-alike, a change notice and a licence notice. | https://en.wikipedia.org/wiki/Wikipedia:Copyrights | VERIFIED | Cards that show a lead excerpt link to the article and name CC BY-SA 4.0. Wikipedia text and anything computed from it stay out of git. |
| W5 | TextExtracts `prop=extracts`: `exintro` returns the content before the first section, `explaintext` returns plain text, and `exlimit` is 1–20, "multiple extracts can only be returned if exintro is set". Plaintext may keep citations. The extension is under code stewardship review and not actively maintained. | https://www.mediawiki.org/wiki/Extension:TextExtracts | VERIFIED | The text step requests leads only, 20 titles per request (U4). A full plot section would cost one request per film and break the 60-minute budget, so it is out of scope. |
| W6 | API etiquette: send requests in series, not in parallel. Use `maxlag` for non-interactive tasks. On a `ratelimited` error, retry with exponential back-off. The page states no numeric limit. | https://www.mediawiki.org/wiki/API:Etiquette | VERIFIED | Serial requests with `maxlag=5` and back-off (U4). |
| W7 | Wikidata properties used: P444 "review score" (qualifier P447 "review score by"), P1657 "MPA film rating" (G, PG, PG-13, R, NC-17 …), P2047 "duration", P4947 "TMDB movie ID". | https://www.wikidata.org/wiki/Property:P444 ; https://www.wikidata.org/wiki/Property:P1657 ; https://www.wikidata.org/wiki/Property:P2047 ; https://www.wikidata.org/wiki/Property:P4947 | VERIFIED | Quality, the kids filter, runtime and the optional TMDB link. Other properties (P31, P577, P136, P57, P161, P179, P8345, P345, P166, P1411) are standard. U3 confirms them with a live query and fails loudly if one returns nothing. |
| W8 | Wikimedia Analytics API (pageviews): a User-Agent is required, and the page gives no numeric rate limit. It recommends sequential requests and dumps for bulk use. | https://doc.wikimedia.org/generated-data-platform/aqs/analytics-api/documentation/access-policy.html | VERIFIED (policy); the per-article endpoint path is UNVERIFIED | Pageviews are not in the build: 12k serial calls would break the time budget. Sitelinks stand in for popularity. |
| L1 | PGlite runs in Node, Bun, Deno and the browser. It "only has a single exclusive connection to the database". In Node it persists with `new PGlite('./path/to/datadir/')`. | https://pglite.dev/docs/ ; https://pglite.dev/docs/filesystems | VERIFIED | One process opens the data dir at a time: setup and the dev server never run together. Tests use in-memory PGlite (KTD2). |
| L2 | pgvector for PGlite ships as a separate package, `@electric-sql/pglite-pgvector`: `import { vector } from '@electric-sql/pglite-pgvector'`, then `new PGlite({ extensions: { vector } })` and `CREATE EXTENSION IF NOT EXISTS vector`. `pg_trgm` is in the main package (`@electric-sql/pglite/contrib/pg_trgm`). | https://pglite.dev/extensions/ | VERIFIED | U2 installs both. If the installed PGlite exports the vector extension from another path, use that path. The U2 test proves `CREATE EXTENSION vector` works. |
| L3 | Drizzle connects with `import { drizzle } from 'drizzle-orm/pglite'`, persisting with `drizzle('path-to-dir')` or `drizzle({ client })`. The docs install `drizzle-orm@rc` and `drizzle-kit@rc`. drizzle-kit config accepts `driver: "pglite"` with `dbCredentials.url` set to a folder. Drizzle has a `vector({ dimensions })` column, `cosineDistance()`, and HNSW indexes with `vector_cosine_ops`. | https://orm.drizzle.team/docs/connect-pglite ; https://orm.drizzle.team/docs/drizzle-config-file ; https://orm.drizzle.team/docs/extensions/pg | VERIFIED | Drizzle schema and migrations run on PGlite. `DATABASE_URL` picks PGlite (`pglite:<dir>`) or a real Postgres (`postgres://…`) in `src/db/client.ts`. |
| L4 | Transformers.js runs server-side in Node with `@huggingface/transformers` (ESM). Prerequisites are Node 20+ and npm 10+. Load the pipeline once (singleton). Use `env.cacheDir` for the model cache and `env.allowRemoteModels = false` to force local files. | https://huggingface.co/docs/transformers.js/en/tutorials/node | VERIFIED; Node 26 specifically is UNVERIFIED | Fallbacks in "Local runtime stack". |
| L5 | `Xenova/bge-base-en-v1.5` ships ONNX weights for Transformers.js, including `model_quantized.onnx` (110 MB) and `model.onnx` (436 MB). `Xenova/bge-small-en-v1.5` gives 384-d vectors. | https://huggingface.co/Xenova/bge-base-en-v1.5/tree/main/onnx ; https://huggingface.co/Xenova/bge-small-en-v1.5 | VERIFIED | The 110 MB quantized weights are the default (`dtype: 'q8'`). bge-small is the speed fallback. |
| L6 | secretlint has an MIT licence and needs Node 22+. Install with `npm install secretlint --save-dev`. Config is `.secretlintrc.json` with `@secretlint/secretlint-rule-preset-recommend` (built in, no extra install). Usage is `npx secretlint "**/*"`. Exit codes: 0 means clean, 1 means secrets found, 2 means a fatal error. Stdin works with `--stdinFileName`. Use `--no-glob` for literal paths. | https://github.com/secretlint/secretlint | VERIFIED | The pre-commit hook and the gate step use secretlint (U1). |
| M1 | MovieLens ml-latest-small has 100,836 ratings and 9,742 movies from 610 users (2018), about 1 MB. It "is a development dataset ... not an appropriate dataset for shared research results". Licence: research purposes, no implied endorsement, acknowledge in publications (Harper and Konstan 2015, doi 10.1145/2827872), redistribution only under the same conditions, no commercial or revenue-bearing use. `links.csv` has `movieId,imdbId,tmdbId`. | https://files.grouplens.org/datasets/movielens/ml-latest-small-README.html ; https://grouplens.org/datasets/movielens/ | VERIFIED (clauses); treating offline evaluation of a non-commercial recommender as research is an interpretation | An optional step joins on `imdbId` to Wikidata P345 (not on `tmdbId`, per D1). It is skipped cleanly when the download fails. Files are not committed. |
| M2 | MovieLens's `links.csv` notes that "use of the resources listed above is subject to the terms of each provider". | same README | VERIFIED | Only the IMDb id column is used, as a join key. |

**TMDB, the optional display-only enrichment**

| ID | Fact | Source | Status | Design consequence |
|---|---|---|---|---|
| T1 | No commercial use without a written agreement (§1.A, §2.A). The FAQ says the API is free for non-commercial use with attribution. | https://www.themoviedb.org/api-terms-of-use ; https://developer.themoviedb.org/docs/faq | VERIFIED | No ads, no paid tier, no affiliate links. |
| T2 | Attribution: the TMDB logo, less prominent than the app's own marks, plus the notice "This [product] uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB" (§3). The FAQ says to place it in About or Credits and not to modify the logo. | https://www.themoviedb.org/api-terms-of-use ; https://www.themoviedb.org/about/logos-attribution | VERIFIED | The logo and notice render only when `tmdb_display` has rows (U19). |
| T3 | Do not cache any TMDB information for longer than 6 months (§1.C). On termination, purge all of it (§1.D). | https://www.themoviedb.org/api-terms-of-use | VERIFIED | `tmdb_display.fetched_at`. Enrichment deletes rows older than 150 days. A `tmdb:purge` script exists. |
| T4 | The rate limit is about 40 requests per second. Respect HTTP 429. | https://developer.themoviedb.org/docs/rate-limiting | VERIFIED | Client limiter at 20 requests per second. |
| T5 | §1.C bars using TMDB content "in connection with, including for training," ML/AI applications, and bars making derivatives. §2.A lists LLM chatbots and the training or validating of ML systems as commercial use. | https://www.themoviedb.org/api-terms-of-use | VERIFIED | The reason for D1: TMDB data never reaches embeddings, axes, ranking or LLM prompts. A lint rule and a test enforce this (U19). |
| T6 | Rules on hotlinking posters from `image.tmdb.org`. | https://developer.themoviedb.org/docs/image-basics | UNVERIFIED (the page is silent) | Store `poster_path` only. The UI loads posters from the TMDB CDN. No poster files are stored. |
| T7 | The terms were last updated 2023-10-20. | https://www.themoviedb.org/api-terms-of-use | VERIFIED | Re-read before enabling the enrichment. |

### Key Technical Decisions

- KTD1. **The engine is a pure module with an injected candidate source.** `src/engine/` imports nothing from Next.js, React, Drizzle, PGlite, Transformers.js or the network. An ESLint `no-restricted-imports` rule enforces this. `rank()` is synchronous and pure. `recommend()` awaits a `CandidateSource`.
- KTD2. **PGlite is the default database, and one process owns it.** `DATABASE_URL=pglite:data/pglite` (default) or `postgres://…`. Setup, tests and the dev server never share a data dir. Tests use in-memory PGlite. e2e uses `data/pglite-fixture`. In Next.js the client is a `globalThis` singleton, and the PGlite and Transformers.js packages are listed in `serverExternalPackages`.
- KTD3. **Vector retrieval is an exact scan.** 12k × 768 floats is small. An exact cosine scan is deterministic (R9). The fallback `VECTOR_BACKEND=memory` loads all vectors into one `Float32Array` at server start and scans them in TypeScript. It is used if pgvector on PGlite fails or is slower than 150 ms p95.
- KTD4. **The embedding model is loaded once per process.** The `getEmbedder()` singleton sets `env.cacheDir = '.cache/models'`. After `npm run model:fetch`, the gate sets `env.allowRemoteModels = false`, so tests never touch the network.
- KTD5. **The zero-shot tagger is the default. Haiku is an optional upgrade.** `film_mood.method` is `zero_shot` or `haiku`. The engine reads either one.
- KTD6. **A separate HTTP API lives under `/api/v1/*`.** The UI calls it with `fetch`, as a future bot would. The profile id comes from a signed cookie (`COOKIE_SECRET`; a random per-install secret is generated into `data/secret` when the variable is unset, so no key is needed).
- KTD7. **Weights are versioned data.** `src/engine/weights.ts` holds the defaults and `ENGINE_VERSION`. `src/engine/weights.tuned.json` holds the tuned values (U12). Every result echoes both.
- KTD8. **One quiet gate.** `scripts/gate.sh` runs named steps, writes logs to `.gate-logs/<step>.log`, and prints only `PASS` or `FAIL: <step> (<log>)`. `npm run gate` needs no network and no catalog. `npm run gate:full` adds e2e and the evaluation, which need local data and Chromium.
- KTD9. **Git hooks need no extra framework.** `npm run prepare` sets `git config core.hooksPath scripts/hooks`.
- KTD10. **Reasons are facts first.** The engine emits typed `ReasonFact`s and English templates render them. The optional LLM may only rephrase facts, and a check enforces that (R10).
- KTD11. **Stacked branches share one worktree.** One worktree at `.worktrees/mvp` (gitignored) moves along the branches `mvp/01-foundation` … `mvp/07-optional-layers`. Gitignored `data/`, `.cache/` and `node_modules/` survive branch switches, so the data and dependencies are built once.

### High-Level Technical Design

```mermaid
flowchart TB
  subgraph Setup["npm run setup (offline batch, no keys)"]
    WDQS[Wikidata Query Service] --> ING[ingest U3]
    WP[Wikipedia leads] --> TXT[text U4]
    ING --> DB[(PGlite + pgvector)]
    TXT --> DB
    DB --> EMB[embed U5]
    EMB --> AX[zero-shot axes U6]
    AX --> DB
    EMB --> DB
  end
  subgraph Runtime
    UI[Next.js PWA] --> API["API /api/v1"]
    API --> FT[rules + query embedding]
    API --> SVC[recommend service]
    SVC --> CS[candidate source]
    CS --> DB
    SVC --> ENG[engine: filters, score, MMR, reasons]
    API -. TMDB_API_TOKEN .-> TD[poster badge only]
    API -. LLM_ENABLED .-> LLM[Haiku wording]
  end
  ML[MovieLens small, optional] --> EVAL[eval U10-U12]
  EVAL --> ENG
```

### Local runtime stack

- Node 26 and npm. pnpm is not used. `package.json` sets `"engines": { "node": ">=22" }` and `"type": "module"`.
- PGlite plus pgvector plus pg_trgm per L1–L3. **Fallback A** if pgvector does not load in PGlite: keep PGlite for relational data and use `VECTOR_BACKEND=memory` (KTD3), with vectors stored as `real[]`. **Fallback B** if PGlite itself fails: the local Homebrew PostgreSQL 16 through `DATABASE_URL=postgres://localhost/cinematch` (pgvector presence unknown, so pair it with fallback A).
- Transformers.js per L4–L5 on Node 26 (UNVERIFIED). **Fallback 1:** `device: 'wasm'` (onnxruntime-web inside Node; UNVERIFIED). **Fallback 2:** run the model steps under `npx -y node@22`, which downloads a Node 22 binary through npm with no owner action. **Fallback 3:** `Xenova/bge-small-en-v1.5` (384-d) when throughput is too low. The vector dimension is a constant next to the model id, and the migration takes it from that constant.
- Playwright: PR5 runs `npx playwright install chromium` only.

### Data build and wall time

`npm run setup [-- --limit <n>] [-- --target <n>] [-- --from <step>]` runs these steps in order: `model:fetch` → `ingest` → `text` → `embed` → `axes` → `derive`. Each step records its status and a cursor in `setup_step`, skips finished work by content hash, and prints the measured rate and the ETA after its first 200 items. `--limit 300` builds a fast sample. `npm run setup -- --status` prints one line per step.

**Catalog size: 12,000 films.** The pool is films (P31 = film) with an English Wikipedia article, duration 60–300 min, and a release year from 1920 on. The 12,000 with the most sitelinks are kept, and ties are broken by QID. Before the full build, a `--limit 300` run measures the request rate. If the projected total is over 55 min, the build uses `--target 8000`.

| Step | Work for 12,000 films | Expected wall time (UNVERIFIED, measured by `--limit 300`) |
|---|---|---|
| `model:fetch` | download the 110 MB quantized bge-base once | 1–3 min |
| `ingest` | about 107 per-year SPARQL queries plus about 100 detail and label queries (batches of 500 QIDs), serial | 10–20 min |
| `text` | about 600 TextExtracts requests of 20 titles, serial, `maxlag=5` | 3–8 min |
| `embed` | 12,000 texts ≤ 512 tokens, q8, laptop CPU | 6–15 min |
| `axes` | about 90 prompt embeddings plus 12,000 × 90 dot products | < 1 min |
| `derive` | percentiles, quality, mood centroids | < 1 min |
| **Total** | | **21–48 min** |

### Embedding model

- **Choice: `BAAI/bge-base-en-v1.5`**, run through Transformers.js with `Xenova/bge-base-en-v1.5` quantized weights (`dtype: 'q8'`). MIT licence, 768 dimensions, 512-token input, MTEB average 63.55. It needs no paid key and has no runtime dependency beyond the cached weights. Reasons: it is strong on English, our texts fit in 512 tokens, documents need no prefix, and it runs inside the TypeScript toolchain. Short queries use the card's instruction prefix "Represent this sentence for searching relevant passages: " (runtime free text only).
- **Fallback: `Xenova/bge-small-en-v1.5`** (384 dimensions, about 3× less compute) when speed or Node compatibility fails.
- Sources: https://huggingface.co/BAAI/bge-base-en-v1.5 (the card covers the MIT licence of the FlagEmbedding models), L5.
- Document text template: `"{title} ({year}). {wikidata description}. Genres: {genre labels}. Directed by {director labels}. {wikipedia lead}"`, truncated to 512 tokens.

### Mood taxonomy and zero-shot tagger

Four axes on an integer scale of 1–5. The engine normalises a value to [0,1] as `(v − 1) / 4`.

| Axis | 1 | 5 |
|---|---|---|
| `tone` | light, upbeat | dark, bleak |
| `pace` | slow, contemplative | fast, kinetic |
| `intensity` (emotional load) | easy, low stakes | heavy, draining |
| `complexity` | simple, straightforward | demanding, puzzle-like |

Twelve moods are defined once in `src/engine/moods.ts`. Each has a target point (tone, pace, intensity, complexity) and 3 prompt phrasings written by us.

| id | Label | tone | pace | intensity | complexity |
|---|---|---|---|---|---|
| `cozy` | Cozy | 1 | 2 | 1 | 1 |
| `funny` | Make me laugh | 1 | 4 | 1 | 1 |
| `feel_good` | Feel good | 1 | 3 | 2 | 2 |
| `romantic` | Romantic | 2 | 2 | 3 | 2 |
| `adrenaline` | Adrenaline | 3 | 5 | 4 | 2 |
| `tense` | Edge of the seat | 4 | 3 | 4 | 3 |
| `scary` | Scary | 5 | 3 | 5 | 2 |
| `mind_bending` | Make me think | 3 | 3 | 3 | 5 |
| `moving` | Have a good cry | 3 | 2 | 5 | 3 |
| `dark_gritty` | Dark and gritty | 5 | 3 | 4 | 3 |
| `epic` | Epic adventure | 2 | 4 | 3 | 3 |
| `calm_beautiful` | Calm and beautiful | 2 | 1 | 2 | 3 |

**Zero-shot axes (default, no LLM).**
1. Each axis pole has 3 prompt phrasings, for example tone-low "a cheerful, lighthearted, upbeat film" and tone-high "a bleak, dark, disturbing film". Pole vector = the normalised mean of its prompt embeddings.
2. `raw(film, axis) = cos(e_film, pole_high) − cos(e_film, pole_low)`, then a z-score across the catalog.
3. Genre prior: `src/data/axes/genre-priors.ts` maps about 20 genre buckets to an offset in [−1, 1] per axis (for example horror tone +1.0 and intensity +0.8, comedy tone −0.8, action pace +0.8, mystery complexity +0.6). The film's prior is the mean over its buckets.
4. `z = 0.7 · raw_z + 0.3 · prior`. The axis value is the catalog quintile of `z` (1–5).
5. Mood fit: `fit(film, mood) = 0.5 · pct(cos(e_film, moodPromptVector)) + 0.5 · (1 − Σ|a_film − a_mood| / 4)`, using normalised axes. Up to 3 moods with fit ≥ 0.6 are stored, rounded to 0.01.
6. `family_ok` is true when the MPA rating is G or PG, or when the genre buckets include family, animation or children's. It is false when the buckets include horror or war, or when tone ≥ 4 or intensity ≥ 4.

**Output format per film** (one shape for both taggers; validated with zod in `src/data/axes/schema.ts`):

```json
{
  "film_id": "Q0000000",
  "axes": { "tone": 4, "pace": 5, "intensity": 4, "complexity": 4 },
  "moods": [ { "id": "adrenaline", "fit": 0.91 }, { "id": "mind_bending", "fit": 0.72 } ],
  "family_ok": false,
  "method": "zero_shot",
  "method_version": "zs-1"
}
```

The optional Haiku tagger (U21) adds `confidence` and `evidence` and writes `method: "haiku"`.

### Quality and popularity signals

These have no TMDB input (D1). All are computed in `derive`.

- Notability: `pct_sl = pct(log(1 + sitelinks))`.
- Acclaim: `pct_aw = pct(log(1 + wins + 0.3 · nominations))`, where wins count P166 (award received) and nominations count P1411 (nominated for).
- Prior: `p = 0.6 · pct_sl + 0.4 · pct_aw`.
- Critic scores: values of P444 whose P447 is Rotten Tomatoes or Metacritic, normalised to [0,1] (`"93%"` → 0.93, `"85/100"` → 0.85). U3 resolves the two reviewer items by an English-label query. `n` is the number of such scores (0–2).
- **Bayesian quality:** `quality = (Σ s_i + m · p) / (n + m)` with `m = 1`. With no critic score, quality equals the prior. A single critic score moves it halfway. `quality_pct = pct(quality)`.
- Popularity: `pop_pct = pct_sl`. Novelty: `1 − pop_pct`.

### Database schema

The Drizzle schema lives in `src/db/schema.ts` and migrations in `drizzle/`. The extensions are `vector` and `pg_trgm`. Film ids are Wikidata QIDs (`text`).

| Table | Key columns | Indexes / notes |
|---|---|---|
| `film` | `id text PK` (QID), `title`, `description`, `enwiki_title`, `year smallint`, `release_date date`, `runtime_min smallint`, `genre_qids text[]`, `genre_buckets text[]`, `primary_genre text`, `director_qids text[]`, `cast_qids text[]` (up to 8), `series_qid text null`, `franchise_qid text null`, `mpa_rating text null`, `min_age smallint null`, `imdb_id text null`, `tmdb_id int null` (link from P4947, used only by U19), `sitelinks int`, `award_wins int`, `award_noms int`, `critic_scores jsonb`, `quality real`, `quality_pct real`, `pop_pct real`, `wd_revid bigint`, `fetched_at timestamptz`, `catalog_version text` | btree on `runtime_min`, `min_age`, `series_qid`, `franchise_qid`; GIN on `genre_buckets`; GIN `gin_trgm_ops` on `title` |
| `person` | `id text PK`, `name text` | director and cast labels |
| `genre` | `id text PK` (QID), `label`, `bucket` | mapping from the subclass closure of about 20 root genres |
| `film_text` | `film_id PK`, `text_en`, `lead_excerpt` (first 2 sentences, for display), `word_count`, `text_quality` (`full` ≥ 60 words, `thin`, `none`), `wp_revid bigint`, `text_hash`, `fetched_at` | model input |
| `film_embedding` | `film_id PK`, `model text`, `embedding vector(768)`, `text_hash` | exact scan (KTD3) |
| `film_mood` | `film_id PK`, `tone`, `pace`, `intensity`, `complexity` (smallint 1–5), `moods jsonb`, `family_ok bool`, `method`, `method_version`, `text_hash`, `tagged_at` | axes as 4 columns, mood fits as jsonb |
| `mood_centroid` | `mood_id PK`, `embedding vector(768)`, `n_films` | mean embedding of films with fit ≥ 0.8 |
| `tmdb_display` | `film_id PK`, `tmdb_id`, `poster_path`, `vote_average`, `vote_count`, `fetched_at` | optional (U19). Never read by the engine or by candidate SQL. |
| `profile` | `id uuid PK`, `created_at`, `last_seen_at` | anonymous |
| `reaction` | `id bigserial PK`, `profile_id`, `film_id`, `kind` (`love`, `dislike`, `not_seen`, `watchlist`, `watch_now`, `seen`, `not_this`, `hide`), `rating smallint null` (1–10), `request_id uuid null`, `created_at` | btree `(profile_id, film_id, created_at desc)`; latest reaction wins |
| `profile_taste` | `profile_id PK`, `taste vector(768) null`, `n_rated int`, `updated_at` | rebuilt after every reaction |
| `recommendation_log` | `id uuid PK`, `profile_id`, `request jsonb`, `engine_version`, `weights jsonb`, `film_ids text[]`, `llm_used bool`, `created_at` | online metrics, reproducibility |
| `setup_step` | `name PK`, `status`, `cursor jsonb`, `counts jsonb`, `updated_at` | resumable setup |

`min_age`: G → 0, PG → 8, PG-13 → 13, R → 17, NC-17 → 18. A missing rating stays null (unknown).

### Engine contract

Types live in `src/engine/types.ts`.

```ts
type MoodId = 'cozy' | 'funny' | 'feel_good' | 'romantic' | 'adrenaline' | 'tense'
  | 'scary' | 'mind_bending' | 'moving' | 'dark_gritty' | 'epic' | 'calm_beautiful';
type Axes = { tone: number; pace: number; intensity: number; complexity: number }; // [0,1]
type Company = 'solo' | 'couple' | 'kids';
type SeedModifier = 'lighter' | 'darker' | 'shorter' | 'faster';

interface RecommendInput {
  request: {
    moodId?: MoodId;
    queryVector?: Float32Array;      // free text, embedded by the server
    maxRuntimeMin?: number;
    company: Company;
    seed?: { filmId: string; modifiers: SeedModifier[] };
    k?: number;                      // default 5
  };
  profile: {
    taste: Float32Array | null;
    ratedCount: number;
    excludeIds: ReadonlySet<string>; // seen, hidden, disliked
    notThisIds: ReadonlySet<string>;
    likedIds: ReadonlySet<string>;
  };
  catalogVersion: string;
}

type ReasonFact =
  | { kind: 'similar_to_liked'; filmIds: string[] }
  | { kind: 'similar_to_seed'; filmId: string }
  | { kind: 'mood_match'; moodId: MoodId; axes: Axes }
  | { kind: 'matches_request'; similarity: number }
  | { kind: 'acclaim'; criticScore?: number; awardWins: number }
  | { kind: 'runtime_fit'; minutes: number; limit: number }
  | { kind: 'hidden_gem'; popPct: number };

interface RecommendResult {
  items: Array<{ filmId: string; score: number;
    components: { taste: number; mood: number; quality: number; novelty: number };
    reasons: ReasonFact[] }>;
  engineVersion: string; weights: Weights; catalogVersion: string; inputHash: string;
}

function rank(candidates: Candidate[], input: RecommendInput, weights: Weights): RecommendResult; // pure
function recommend(input: RecommendInput, deps: { source: CandidateSource; weights?: Weights }): Promise<RecommendResult>;
```

**Candidates.** The union of (a) the 200 nearest films by cosine to the query vector and (b) the 200 best films by mood-axis match, both with SQL filters applied and deduplicated. The query vector is the seed embedding when there is a seed. Otherwise it is `normalize(α·taste + (1−α)·intent)`, where `intent` is `queryVector` when free text is present and otherwise the mood centroid. With no mood and no text it is the taste vector alone.

**Filters (hard, R7).**
- Runtime: `runtime_min ≤ maxRuntimeMin`. With the `shorter` modifier the limit is `≤ seed runtime − 10`.
- Seed modifiers: `lighter` keeps films whose tone is at least one step lighter than the seed's, `darker` at least one step darker, `faster` at least one step faster in pace, and `newer` films released after the seed.
- Company `kids`: `min_age ≤ 8`, or `min_age` is null and `family_ok`.
- `excludeIds` are removed.
- When a mood is given, the film needs a `film_mood` row.

**Components (each in [0,1]).**
- `taste = (cos(e_film, taste) + 1) / 2`. It is 0.5 when there is no profile.
- `mood`:
  - with `moodId`: `0.6 · (1 − Σ|a_film − a_target| / 4) + 0.4 · fit(film, moodId)`.
  - with `queryVector` and no `moodId`: `(cos(e_film, queryVector) + 1) / 2`.
  - with a seed: `a_target` is the seed's axes shifted by the modifiers (lighter: tone −0.25 and intensity −0.25; darker: tone +0.25; faster: pace +0.25), clamped to [0,1].
- `quality = quality_pct`. `novelty = 1 − pop_pct`.

**Score.** `score = w_t·taste + w_m·mood + w_q·quality + w_n·novelty − 0.2·[film ∈ notThisIds]`.
- Base weights: `w_t 0.40, w_m 0.35, w_q 0.15, w_n 0.10`.
- Cold start: `α = min(1, ratedCount / 30)` and `w_t = 0.40·α`. The other three weights are scaled up proportionally so that all four sum to 1.
- No mood and no text: `w_m = 0`, and the others rescale in the same way.
- At `ratedCount = 0` with a mood: `w_m ≈ 0.583, w_q = 0.25, w_n ≈ 0.167`.

**MMR.** Take the top N = 50 by score. Select greedily `argmax λ·score − (1 − λ)·max_j cos(e_i, e_j)` with λ = 0.7. Before accepting an item, enforce the caps: ≤ 2 per series or franchise (`series_qid`, else `franchise_qid`) and ≤ 2 per `primary_genre`. Return fewer than k rather than break a cap.

**Determinism.** Scores are rounded to 1e-6 before comparison. Ties are broken by the QID's numeric part, ascending. Retrieval is an exact scan. `inputHash` is the SHA-256 of the canonical input JSON.

**Invariants** (`src/engine/__tests__/invariants.test.ts`, property tests with `fast-check`, ≥ 500 runs each):
1. No item is in `excludeIds`.
2. Every item meets the runtime and company filters.
3. ≤ 2 items per series or franchise, and ≤ 2 per primary genre.
4. The same input gives a deep-equal output, independent of the candidate order.
5. `items.length = min(k, eligible)`. Components and the pre-penalty score are in [0,1].
6. Every item comes from the candidates. Reason `filmIds` are in `likedIds` or are the seed.
7. The weights sum to 1 ± 1e-9 for every `ratedCount` and every mood or text combination.
8. `src/engine/**` imports no UI, DB, model or network module (lint).
9. Filling or emptying `tmdb_display` does not change any result (U19).

**Relevance changes (PR9, `engine-2`).** These replace the bullets above where they disagree.
- **Text and vectors.** The model text is the fact line plus the first 250 words of the Wikipedia plot section, else the lead. A text over 512 tokens is cut before the model sees it; the pipeline's own truncation dropped the end token and collapsed long texts onto one vector.
- **Similarity scales.** Every similarity term reads a cosine against its reference's own catalog scale (the p50, p90, p99, p99.5, p99.9 and max cosine of the catalog to that query, seed, taste or liked film): `sim = clamp((cos − p50) / (max − p50), 0, 1)`. No fixed cosine floors remain. The candidate source returns the scales in one SQL query; the engine falls back to the candidates when it has none.
- **Focus.** A request is `content` when it has a seed, genre or topic words, or free text with no mood and no named axes; otherwise `mood`. For `content` the mood term weighs 0.6 and taste 0.05·α, so taste only breaks ties; the retrieval vector is the request's own vector, never mixed with taste, and no taste pick is forced into the list. A bare mood keeps the base weights and the taste pick.
- **Seeds.** `mood = 0.2 · axis match + 0.8 · sim(seed)`. Picks come from the seed's closest 1% of the catalog (p99), widened to 10% (p90) and then to all candidates only when the narrower set yields fewer than k picks. Modifiers stay hard filters inside that neighbourhood. The candidate query for a seed has no axis half.
- **Reasons.** `similar_to_liked` names one liked film: the one whose p99.5 the pick passes by the widest margin, and only when it passes. `similar_to_seed` and the plain `matches_request` need the pick at or above the reference's p99. A free-text reason with axes needs an axis match ≥ 0.75, as a mood reason does.
- **Free-text axes.** Feel words set axes by rule (gritty, dark, bleak → dark tone; sad → tone 0.75 and high intensity; slow / fast → pace; tired, easy, relaxing → low intensity and low complexity; "makes me think", clever, twist → high complexity). The axes named in the text override the mood's target on those axes. Text without such words gets no axis target.

**Mood fit (PR11).** These replace the bullets above where they disagree.
- **Bare mood.** The retrieval vector is the mood centroid or the text vector alone, never mixed with taste. The engine ranks only the 30 films with the best `fitScore` (the score without the taste term, rescaled: how well a film fits the request alone), ties included; the set widens to 90 and then to all candidates only when the caps leave fewer than k picks. Taste weighs `moodTaste = 0.1·α` inside that set, so it orders films that fit and never brings one in. `taste = 0.35·α` stays for a request with no mood, text or seed.
- **Taste pick.** The forced pick close to a liked film comes only from that same well-fitting set; with none there, no pick is forced.
- **Unclear text.** Free text alone (no mood button, no seed) from which the parser reads no word, whose best film stands less than 0.25 above the catalog median cosine, and none of whose words occurs in any film's text, returns no films and `understood.unclear`; the page says it could not understand and gives a hint.
- **Mood golden set.** `eval/golden/mood-*.jsonl`: two mood-button queries per mood (no profile, then a profile), labelled with 40 or more films per mood written before any engine output; a pick off the list is a miss. Reported by `eval:gate` next to the relevance set.

### Free text and reasons

**Free text, default (no LLM).** `src/server/parse-text.ts`:
- Rules extract `maxRuntimeMin` ("under 100 min", "less than 2 hours", "short" → 100), `company` ("with kids" or "family" → kids; "for two", "date" or "couple" → couple; "alone" → solo), the seed ("like <title>" or "similar to <title>", resolved by trigram title match with similarity ≥ 0.4) and the modifiers ("lighter", "darker", "shorter", "faster").
- The rest of the text is embedded with the query prefix into `queryVector`.
- `moodId` is set to the nearest mood prompt vector when its cosine beats the second-best mood by ≥ 0.02. Otherwise the request carries only `queryVector`.

**Reasons, default.** `src/server/reason-templates.ts` renders each `ReasonFact` through dictionary strings in `src/i18n/en.ts`, for example "Close to Arrival, which you loved", "Fits 'Cozy': light tone, slow pace", "93% critic score, 4 award wins", "94 min, inside your 100-minute limit", "A lesser-known pick".

### Evaluation harness

**Golden set (always available, no network).**
- `eval/golden/queries.jsonl` holds 48 English queries, committed: 24 mood-button requests, 12 free-text requests, 6 seed-film requests, and 6 kids or runtime-constrained requests. Format:

```json
{"id":"q01","text":"something light for two, under 100 minutes","request":{"moodId":"feel_good","maxRuntimeMin":100,"company":"couple"},"profile":"none"}
```

- `eval/golden/labels.jsonl` is committed. Ids are Wikidata QIDs (CC0) and the judgments are ours:

```json
{"query_id":"q01","film_id":"Q0000000","label":"fit","provisional":true}
```

- Labelling (U10): `npm run golden:label -- --auto-pool` writes `data/golden/pool.jsonl` with the pooled top 10 of the engine and both baselines per query, shuffled, with the system names hidden. Each film shows title, year, runtime, genres, description and lead excerpt. Each pair is labelled `fit` or `miss` with this rubric: it matches the mood, every constraint holds, and it is a reasonable choice for that evening. Every label has `provisional: true`. The owner reviews them after the MVP.
- Precision@5 = the mean over queries of (fit count in top 5) / 5. An unlabelled film counts as a miss. Judged coverage of the top-5 items must be ≥ 0.9. When it is lower, the gate fails with "label more", and one relabel pass is allowed.

**Baselines (also run on the golden set).**
- Most popular: the films that pass the filters, ordered by `pop_pct`.
- Genre only: the films that pass the filters, ordered by the overlap between their genre buckets and the mood's genre buckets (or the seed's), with ties broken by `quality`.

**MovieLens holdout (optional, never blocks).** `npm run eval:movielens`:
- It downloads `ml-latest-small.zip` (fact M1) to `data/movielens/`. On any download or parse failure it prints `SKIP movielens: <reason>` and exits 0.
- Join: `imdbId` → `tt` plus 7 digits → Wikidata P345 → `film.id`.
- Users with ≥ 10 positive ratings (≥ 4.0) on catalog films are kept. The last 20% of each user's positives by timestamp are the holdout, and the earlier ratings are the history (≥ 4.0 → love, ≤ 2.0 → dislike).
- The engine runs with no mood, company solo and k = 20, with history excluded. Metrics are Recall@20 and NDCG@10 (binary), with 95% bootstrap intervals.

**Gates.**

| Gate | Threshold | MVP |
|---|---|---|
| Golden Precision@5, engine vs baselines | engine > both baselines | hard (`eval:gate`) |
| Golden judged coverage | ≥ 0.9 | hard |
| MovieLens NDCG@10, engine vs baselines | engine > both baselines | hard only when the step ran |
| Golden Precision@5 absolute | ≥ 0.6 | reported; hard after the owner's label review |
| Zero-shot axes vs fixture labels | ≥ 75% of values within ±1 | hard (U6) |
| Owner's 50-film tag review | ≥ 85% accepted | after the MVP |
| LLM judge | used only when agreement ≥ 80% | after the MVP |
| Personal test | 7 of 10 evenings | after the MVP |

**Weight tuning (one automated pass, U12).**
- Grid: `w_t, w_m, w_q, w_n` in steps of 0.1 that sum to 1 (286 sets) × λ ∈ {0.6, 0.7, 0.8}.
- Candidates are cached per golden query, so only `rank()` re-runs.
- Objective: golden Precision@5, with "beats both baselines" as a constraint.
- `weights.tuned.json` is written only when Precision@5 improves by ≥ 0.02 over the defaults. Otherwise the defaults stay.

### LLM cost estimate (optional layer, not run in the MVP)

Prices from https://platform.claude.com/docs/en/about-claude/pricing and https://platform.claude.com/docs/en/models/overview, read 2026-11-15, all VERIFIED. Model: `claude-haiku-5-5`.

| Item | Price |
|---|---|
| Haiku 5.5, prompts up to 100k tokens: input / output | $0.10 / $0.50 per MTok |
| Batch API (50% off): input / output | $0.05 / $0.25 per MTok |
| Cache hits / 5-minute cache writes | $0.01 / $0.125 per MTok |
| Tool-use system overhead, `tool_choice` any/tool | 406 tokens per request |

Token assumptions (estimates): the tagging system prompt is 1,800 tokens, the tool overhead 406 and one film's input 450. Output is 150 JSON tokens plus up to 200 thinking tokens at `effort: low`.
- **Optional Haiku tagging of 12,000 films (Batch API):** input 12,000 × 2,656 ≈ 31.9 MTok × $0.05 = $1.59, plus output 12,000 × 350 = 4.2 MTok × $0.25 = $1.05, ≈ **$2.64 total**. Suggested cap: $10.
- **Optional runtime LLM, per pick request:**
  - Parse: 1,966 input tokens → $0.00020, plus 220 output tokens → $0.00011.
  - "Why" wording for 5 cards: 2,136 input tokens → $0.00021, plus 325 output tokens → $0.00016.
  - Together ≈ **$0.0007 per request**, about $1.40 for 2,000 requests a month. `LLM_DAILY_CALL_CAP` (default 300) falls back to the templates.
- Prompts contain only user text, mood ids and Wikidata or Wikipedia-derived facts. They contain no TMDB data (D1).

### Public-repo hygiene

The repository will become public with its whole history. The rules hold from the first commit (R19) and land in PR1, U1. `main` already holds one commit (the plan and the ignore rules). U1 scans that commit as well.

**`.gitignore`.** The existing file already covers `.env*` (except `.env.example`), `node_modules/`, `.next/`, `data/`, `.data/`, `.docs/journal.md`, `.docs/todo.md`, `.worktrees/`, `.claude/`, `.compound-engineering/` (and with it `config.local.yaml`), `.DS_Store`, `playwright-report/` and `test-results/`. U1 adds `.cache/`, `.gate-logs/`, `eval/reports/`, `.pii-denylist`, `.vscode/`, `.idea/`, `*.dump`.

**Secrets.** Secrets come only from environment variables, validated in `src/config/env.ts` (zod). Every variable is optional. `.env.example` lists the names with empty values: `DATABASE_URL`, `VECTOR_BACKEND`, `COOKIE_SECRET`, `TMDB_API_TOKEN`, `ANTHROPIC_API_KEY`, `LLM_ENABLED`, `LLM_DAILY_CALL_CAP`.

**Secret scan (secretlint, L6).**
- Pre-commit: `git diff --cached --name-only -z --diff-filter=ACM | xargs -0 npx secretlint --no-glob`.
- Gate step `secrets`: `npx secretlint "**/*"`, with ignored paths taken from `.secretlintignore` (`node_modules`, `data`, `.cache`, `.next`).
- Gate step `secrets-history`: `git log -p --all | npx secretlint --stdinFileName=history.patch`.
- Acceptance: each command exits 0.

**Personal-data scan.** `scripts/scan-pii.sh [--staged]` checks tracked (or staged) files for:
- absolute home paths, with the regex `(^|[^A-Za-z0-9_.-])/(Users|home)/[^/[:space:]]+`
- email addresses, with the regex `[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}`
- personal names, as fixed strings from the untracked `.pii-denylist`. When the file is absent, the script prints a one-line notice and checks the other patterns.
- Allowed patterns live in a tracked `.pii-allow`. The script prints `file:line` only and exits 1 on any hit. It runs in pre-commit and as gate step `pii`, and it also scans `git log --format=%an%n%ae%n%B` for commit metadata.

**Commit identity.** U1 sets the repository-local git author name to `CineMatch` and the email to the GitHub noreply form of the repo's account (read from `gh api user`). It never writes a real address. When `gh` is not authenticated, it uses `cinematch` with the domain `users.noreply.github.com`.

**Licence consequences of a public repo.**

| ID | Question | Answer | Source | Status | Decision |
|---|---|---|---|---|---|
| P1 | TMDB metadata or posters? | The licence is non-sublicensable. Sharing cached data sets counts as commercial use. | https://www.themoviedb.org/api-terms-of-use | VERIFIED | Not committed. |
| P2 | Anything computed from TMDB? | Derivatives are prohibited. | same | VERIFIED | Not committed, and not computed for ML (D1). |
| P3 | MovieLens files or derived files? | Redistribution is allowed only under the same research-only terms. | M1 | VERIFIED | Not committed. |
| P4 | Wikipedia text, or the embeddings and axes computed from it? | The text is CC BY-SA 4.0 share-alike. Whether vectors are adaptations is not stated. | W4 | VERIFIED (text); UNVERIFIED (vectors) | Not committed. Rebuilt by `npm run setup`. |
| P5 | Wikidata facts and QIDs? | CC0. | W1 | VERIFIED | Committed where useful: fixture facts, golden labels. |
| P6 | The fixture catalog? | Public facts (title, year, runtime, genres, rating, QID) plus synopses we wrote ourselves, ≤ 40 words, with no copied sentences. | own work | VERIFIED (ours) | Committed together with its embeddings, which are computed from our own text. |
| P7 | Model weights? | MIT, but large and rebuildable. | https://huggingface.co/BAAI/bge-base-en-v1.5 | VERIFIED | Not committed. They go to `.cache/models/`. |

**README requirements (U1 writes, later PRs extend).**
- Attribution: Wikipedia (CC BY-SA 4.0, with article links on cards), Wikidata (CC0), MovieLens (citation, only when the optional step is documented), and TMDB (the approved logo and the exact §3 notice, "This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB", stated as applying only when the poster enrichment is enabled).
- A data-licence section that says the code licence does not cover data.
- Keys: none needed. Optional: a TMDB API Read Access Token from TMDB account settings (posters), and an Anthropic API key (LLM wording).
- How to rebuild: `npm ci`, `npm run setup` (or `npm run setup -- --limit 300`), `npm run dev`.
- Prerequisites: Node ≥ 22 and npm. No Docker.
- **Source licence: MIT.** It is permissive and compatible with all main dependencies (PGlite, Drizzle, Transformers.js, secretlint). The data licences stay separate.

### Delivery: stacked PRs

- Worktree: `git worktree add .worktrees/mvp -b mvp/01-foundation main`. The work happens in `.worktrees/mvp`. PR N starts with `git switch -c mvp/0N-<name>` on top of PR N−1.
- Each PR is pushed and opened as a draft with `gh pr create --draft --base <previous branch>` (PR1 uses `--base main`). The PR body states the PR's goal, its units and the output of its acceptance checks. If push or `gh` fails, the branch stays local and the next PR continues on top. The manual test guide lists the branches.
- Nothing is merged. The plan file is committed in PR1.
- Parallelism: none. Every PR builds on the previous one, and all of them share `package.json`, `scripts/gate.sh` and one PGlite data dir (KTD2).

### Assumptions

- About 12,000 Wikidata films meet the pool rules, with at least 85% of them having a usable English lead (`text_quality = full`). U3 and U4 measure this.
- The 21–48 minute build estimate holds on a recent laptop. `--limit 300` measures it first.

---

## Implementation Units

### Unit index

| U-ID | Title | Key files | Depends on |
|---|---|---|---|
| U1 | Repo skeleton, hygiene, gate | `package.json`, `scripts/gate.sh`, `scripts/scan-pii.sh` | — |
| U2 | Schema, PGlite client, fixture catalog | `src/db/schema.ts`, `fixtures/catalog/films.jsonl` | U1 |
| U3 | Wikidata ingest and reconcile | `src/data/wikidata/*` | U2 |
| U4 | Wikipedia lead text | `src/data/wikipedia/*` | U3 |
| U5 | Embeddings and embedder singleton | `src/data/embed/*` | U4 |
| U6 | Zero-shot axes, derive, `setup` | `src/data/axes/*`, `src/data/setup.ts` | U5 |
| U7 | Engine scoring core | `src/engine/score.ts` | U2 |
| U8 | MMR, caps, reasons, recommend | `src/engine/mmr.ts` | U7 |
| U9 | Candidate source, taste profile, CLI | `src/server/candidates.ts` | U8, U6 |
| U10 | Golden set and provisional labels | `eval/golden/*`, `src/eval/golden.ts` | U9 |
| U11 | Baselines, metrics, MovieLens optional | `src/eval/baselines.ts`, `src/eval/movielens.ts` | U10 |
| U12 | Eval gate and one tuning pass | `src/eval/gate.ts`, `src/eval/tune.ts` | U11 |
| U13 | Next.js shell, dictionary, PWA, attribution | `src/app/layout.tsx`, `src/i18n/en.ts` | U12 |
| U14 | API v1, cookie profile, free-text parse | `src/app/api/v1/*`, `src/server/parse-text.ts` | U13 |
| U15 | Onboarding, picks, cards, e2e | `src/app/(pages)/*`, `e2e/picks.spec.ts` | U14 |
| U16 | Reactions and profile rebuild | `src/app/api/v1/reactions/route.ts` | U15 |
| U17 | Watchlist, history, similar-to-film | `src/app/(pages)/list/*` | U16 |
| U18 | Feedback e2e | `e2e/feedback.spec.ts` | U17 |
| U19 | Optional TMDB display enrichment | `src/data/tmdb/*` | U18 |
| U20 | Optional LLM wording and parser | `src/llm/*` | U18 |
| U21 | Optional Haiku tagger, final full gate | `src/data/axes/haiku/*` | U20 |

### PR1: Foundation

Branch `mvp/01-foundation`, base `main`. Waits on: nothing.

### U1. Repo skeleton, public-repo hygiene, quiet gate

- **Goal:** a TypeScript repo whose hooks and gate block secrets and personal data from this commit on.
- **Requirements:** R15 (the dictionary lint is wired in U13), R19.
- **Files:** `.gitignore` (additions), `.env.example`, `.secretlintrc.json`, `.secretlintignore`, `.pii-allow`, `package.json`, `package-lock.json`, `tsconfig.json`, `eslint.config.mjs`, `vitest.config.ts`, `scripts/gate.sh`, `scripts/scan-pii.sh`, `scripts/hooks/pre-commit`, `src/config/env.ts`, `README.md`, `LICENSE` (MIT), `.docs/plans/2026-11-15-cinematch-mvp-plan.md` (this file, committed).
- **Approach:** create the worktree per "Delivery". Set the commit identity per "Public-repo hygiene". Install `typescript`, `tsx`, `vitest`, `eslint`, `typescript-eslint`, `zod` and `secretlint` with npm. `npm run prepare` sets the hooks path (KTD9). Gate steps: `secrets`, `secrets-history`, `pii`, `typecheck`, `lint`, `unit`.
- **Test scenarios:** a staged file with a fake AWS-style key makes the hook exit 1. A staged file with a home-path or an address pattern makes `scan-pii.sh --staged` exit 1. A clean tree gives `PASS`.
- **Verification:** `npx secretlint "**/*"` exits 0; `git log -p --all | npx secretlint --stdinFileName=history.patch` exits 0; `scripts/scan-pii.sh` exits 0; `npm run gate` prints exactly `PASS`.

### U2. Schema, PGlite client and fixture catalog

- **Goal:** the full schema runs on PGlite, and a committed 48-film fixture loads with no network.
- **Requirements:** R3, R11, R13.
- **Files:** `drizzle.config.ts` (`driver: "pglite"`), `src/db/schema.ts`, `src/db/client.ts` (PGlite or Postgres by `DATABASE_URL`, vector and pg_trgm extensions), `drizzle/0000_init.sql`, `fixtures/catalog/films.jsonl`, `src/db/load-fixture.ts`, `src/db/__tests__/schema.test.ts`.
- **Approach:** the tables come from "Database schema", and the vector dimension comes from the model constant. The fixture has 48 real films, 4 per mood. Each carries public facts, a synopsis of ≤ 40 words that we wrote from general knowledge, and our own `axes_expected` and `moods_expected`. `npm run setup:fixture` loads it into `data/pglite-fixture`.
- **Test scenarios:** migration on in-memory PGlite; a `vector(768)` insert and a `cosineDistance` order; a trigram title match; the fixture loads 48 rows; a fixture synopsis has no 8-word run copied from its lead text (checked in `gate:full` once the leads exist).
- **Verification:** `npm run test -- src/db` passes; `npm run setup:fixture && npm run db:count -- --dir data/pglite-fixture` prints `film 48`.

### U3. Wikidata catalog ingest and reconcile

- **Goal:** about 12,000 films with every display, filter and quality field, from WDQS only.
- **Requirements:** R1, R2, R3; facts W1, W2, W3, W7.
- **Files:** `src/data/wikidata/client.ts` (serial requests, User-Agent, `Retry-After`, stop after 3 consecutive 429s), `src/data/wikidata/queries.ts` (per-year pool query; detail queries for people, genres, series, franchise, MPA rating, ids, awards and reviews in 500-QID batches; label query), `src/data/wikidata/genres.ts` (subclass closure of about 20 root genres into buckets), `src/data/wikidata/ingest.ts`, `src/data/wikidata/reconcile.ts`, `src/data/wikidata/__tests__/*.test.ts` (recorded SPARQL JSON fixtures).
- **Approach:** pool rules and the top-N selection follow "Data build and wall time". Duration is in minutes, and rows outside 60–300 are dropped. The step is resumable through `setup_step`.
- **Test scenarios:** a 429 with `Retry-After` waits; parsing the recorded responses fills every column; `"93%"` and `"85/100"` normalise; the series cap key falls back from series to franchise.
- **Verification:** `npm run setup -- --limit 300 --only ingest` exits 0. After the full run, `npm run catalog:reconcile` prints `films >= 8000: OK`, `runtime present: 100%`, `genre_buckets present >= 95%: OK` and exits 0.

### PR2: Data build

Branch `mvp/02-data-build`, base `mvp/01-foundation`. Waits on: PR1 branch.

### U4. Wikipedia lead text

- **Goal:** each film has an English model text and a short display excerpt.
- **Requirements:** R1, R3; facts W4, W5, W6.
- **Files:** `src/data/wikipedia/client.ts` (`action=query&prop=extracts&exintro=1&explaintext=1&exlimit=20&redirects=1&maxlag=5&format=json&formatversion=2`, 20 titles per request, serial), `src/data/wikipedia/text.ts` (template from "Embedding model", citation stripping, `text_quality`), `src/data/wikipedia/__tests__/text.test.ts`.
- **Approach:** it maps redirects back to the QID's `enwiki_title`, and a film with no lead gets `thin` text built from Wikidata fields.
- **Test scenarios:** a recorded response with 20 pages and 1 redirect maps to the right QIDs; `[1]` citation markers are removed; an unchanged lead keeps its `text_hash`.
- **Verification:** `npm run text:report` prints `full >= 85%: OK` and exits 0.

### U5. Embeddings and embedder singleton

- **Goal:** every film with text has a unit vector, and the server can embed a query.
- **Requirements:** R5, R6.
- **Files:** `src/data/embed/model.ts` (model id, dimension, dtype, `getEmbedder()` singleton, KTD4), `src/data/embed/embed.ts` (batches of 32, resume by `text_hash`), `scripts/model-fetch.ts`, `fixtures/catalog/embeddings.json` (48 vectors from our synopses, committed), `src/data/embed/__tests__/embed.test.ts`.
- **Approach:** fallbacks per "Local runtime stack". `npm run fixture:embed` regenerates the fixture vectors.
- **Test scenarios:** norm 1 ± 1e-4; the same text twice gives the same vector; the test runs with `allowRemoteModels = false` against the cache; fixture vectors match the regeneration within 1e-5.
- **Verification:** `npm run embed:report` prints `embedded = films with text: OK` and `rate <n>/s`.

### U6. Zero-shot axes, derive and the `setup` command

- **Goal:** one resumable command builds the whole catalog with mood data.
- **Requirements:** R1, R4; "Mood taxonomy and zero-shot tagger"; "Quality and popularity signals".
- **Files:** `src/engine/moods.ts`, `src/data/axes/prompts.ts`, `src/data/axes/genre-priors.ts`, `src/data/axes/zero-shot.ts`, `src/data/axes/schema.ts`, `src/data/derive.ts` (percentiles, quality, mood centroids), `src/data/setup.ts` (steps, `--limit`, `--target`, `--from`, `--only`, `--status`), `src/data/axes/__tests__/zero-shot.test.ts`.
- **Approach:** the fixture check uses the committed fixture embeddings and labels.
- **Test scenarios:** on the fixture, ≥ 75% of axis values are within ±1 of `axes_expected`; every fixture film's top mood is in `moods_expected` for ≥ 60% of the films; on the full catalog, mean horror tone > mean family tone; `quality` equals the prior when there are no critic scores.
- **Verification:** `npm run test -- src/data/axes` passes; `npm run setup` completes with every step `done` in `npm run setup -- --status`; the total wall time is printed.

### PR3: Engine

Branch `mvp/03-engine`, base `mvp/02-data-build`. Waits on: PR2 branch with the setup done.

### U7. Engine types, weights, filters and scoring

- **Goal:** a pure scorer that follows the contract.
- **Requirements:** R4, R7, R9.
- **Files:** `src/engine/types.ts`, `src/engine/weights.ts`, `src/engine/filters.ts`, `src/engine/score.ts`, `src/engine/__tests__/score.test.ts`, `src/engine/__tests__/fixture-source.ts` (reads the fixture JSON and vectors).
- **Approach:** formulas per "Engine contract", plus the ESLint boundary rule (KTD1).
- **Test scenarios:** cold-start weights at `ratedCount` 0, 15, 30 and 60; the rescaling with no mood; the kids filter with an unknown rating; the not-this penalty.
- **Verification:** `npm run test -- src/engine` passes; `npm run lint` passes with the boundary rule.

### U8. MMR, caps, reason facts and recommend

- **Goal:** the full engine on any candidate source.
- **Requirements:** R4, R6, R7, R8, R9.
- **Files:** `src/engine/mmr.ts`, `src/engine/reasons.ts`, `src/engine/recommend.ts`, `src/engine/memory-source.ts`, `src/engine/index.ts`, `src/engine/__tests__/invariants.test.ts`.
- **Approach:** invariants 1–8 as property tests over the fixture.
- **Test scenarios:** cap starvation returns fewer than 5; a seed with `shorter` drops longer films; candidate order does not matter.
- **Verification:** `npm run test -- src/engine` passes with `numRuns ≥ 500`.

### U9. Candidate source, taste profile and CLI

- **Goal:** the engine runs on the real catalog from the command line.
- **Requirements:** R4, R5, R6, R13.
- **Files:** `src/server/candidates.ts` (pgvector exact scan; `VECTOR_BACKEND=memory` alternative), `src/server/profile.ts` (taste weights: love 1.0, seen with rating ≥ 8 0.8, watchlist 0.3, dislike −0.5, then normalised), `src/server/parse-text.ts` (rules plus query embedding), `scripts/recommend-cli.ts`, `src/server/__tests__/candidates.test.ts`.
- **Approach:** the SQL filters mirror the engine filters. The CLI prints the p95 retrieval time.
- **Test scenarios:** SQL and engine filters agree on the fixture DB; the parser extracts "under 90 minutes with kids like Paddington" into runtime, company and seed.
- **Verification:** `npm run recommend -- --mood cozy --max-runtime 100 --company couple` prints 5 films and `p95 retrieval ms < 150`, with identical output on a second run; `npm run recommend -- --text "dark thriller under 2 hours"` prints 5 films.

### PR4: Evaluation

Branch `mvp/04-evaluation`, base `mvp/03-engine`. Waits on: PR3 branch.

### U10. Golden set and provisional labels

- **Goal:** 48 committed queries with judged pools.
- **Requirements:** R17.
- **Files:** `eval/golden/queries.jsonl`, `eval/golden/labels.jsonl`, `src/eval/golden.ts` (validation, Precision@5, coverage), `src/eval/label-cli.ts` (`--auto-pool` writes the blind pool; `--apply <file>` merges labels), `src/eval/__tests__/golden.test.ts`.
- **Approach:** labelling per "Evaluation harness". All labels carry `provisional: true`.
- **Test scenarios:** a malformed query line fails; coverage < 0.9 fails with "label more"; a label for an unknown QID fails.
- **Verification:** `npm run golden:check` prints `queries 48, coverage >= 0.9: OK`.

### U11. Baselines, metrics and optional MovieLens

- **Goal:** engine and baselines measured on the same inputs.
- **Requirements:** R17, R18.
- **Files:** `src/eval/baselines.ts`, `src/eval/metrics.ts` (Precision@K, Recall@K, NDCG@K, bootstrap), `src/eval/movielens.ts` (download, P345 join, temporal split, clean `SKIP`), `src/eval/run.ts`, `src/eval/__tests__/metrics.test.ts`.
- **Approach:** reports go to `eval/reports/` (gitignored).
- **Test scenarios:** the metrics match hand-computed toy values; with the network blocked, `eval:movielens` prints `SKIP` and exits 0.
- **Verification:** `npm run eval:golden` prints one row per system; `npm run eval:movielens` exits 0 and prints either a metrics table or a `SKIP` line.

### U12. Eval gate and one automated tuning pass

- **Goal:** one command decides whether the UI may start, with tuned weights when they help.
- **Requirements:** R17, R18.
- **Files:** `src/eval/gate.ts`, `src/eval/tune.ts`, `src/engine/weights.tuned.json` (only when written).
- **Approach:** gates and tuning rule per "Evaluation harness". The gate step `eval` joins `gate:full`. After tuning, one relabel pass covers new top-5 films, then the final gate runs.
- **Test scenarios:** the grid enumerates only sums of 1; a tie keeps the defaults.
- **Verification:** `npm run eval:gate` prints `golden P@5 engine > baselines: OK`, `coverage: OK`, `P@5 = <x> (target 0.6, provisional)`, and either the MovieLens line or `SKIP`, then exits 0.

### PR5: API and UI

Branch `mvp/05-api-ui`, base `mvp/04-evaluation`. Waits on: PR4 branch with `eval:gate` passing.

### U13. Next.js shell, English dictionary, PWA and attribution

- **Goal:** an installable mobile-first shell with source attribution.
- **Requirements:** R15, R16.
- **Files:** `next.config.ts` (`serverExternalPackages` for PGlite, the pgvector package and Transformers.js), `src/app/layout.tsx`, `src/app/about/page.tsx`, `src/i18n/en.ts`, `src/i18n/index.ts`, `src/components/FilmCard.tsx` (typographic card: title, year and runtime on a genre-coloured block), `public/manifest.webmanifest`, `public/icons/*`.
- **Approach:** an ESLint rule bans JSX string literals in `src/app/**` and `src/components/**` outside `src/i18n/`. The About page credits Wikipedia and Wikidata, and adds the TMDB block only when `tmdb_display` is non-empty.
- **Test scenarios:** lint fails on a raw string; the About page has no TMDB notice when the table is empty.
- **Verification:** `npm run lint` passes; `npm run build` succeeds.

### U14. API v1, device profile and free-text parse

- **Goal:** the HTTP API a UI or a bot can call, with no key.
- **Requirements:** R4, R5, R6, R11.
- **Files:** `src/app/api/v1/recommend/route.ts`, `src/app/api/v1/films/search/route.ts`, `src/app/api/v1/onboarding/route.ts`, `src/app/api/v1/health/route.ts`, `src/server/session.ts`, `src/server/recommend-service.ts`, `src/server/__tests__/api.test.ts`.
- **Approach:** KTD6. Bodies are validated with zod. Every call writes `recommendation_log`. The embedder warms up at the first request.
- **Test scenarios:** the first call sets a cookie; a tampered cookie gives a new profile; an invalid body gives 400; a text request returns 5 items.
- **Verification:** with `npm run dev` running, `curl -s -X POST localhost:4310/api/v1/recommend -H 'content-type: application/json' -d '{"moodId":"cozy","company":"solo"}' | jq '.items | length'` prints 5.

### U15. Onboarding, tonight's picks, cards and e2e

- **Goal:** on a phone viewport, a user completes onboarding and gets 5 cards with reasons.
- **Requirements:** R3, R4, R5, R12.
- **Files:** `src/app/(pages)/onboarding/page.tsx`, `src/app/(pages)/page.tsx`, `src/components/MoodPicker.tsx`, `src/components/FreeTextInput.tsx`, `src/server/reason-templates.ts`, `playwright.config.ts` (web server on `data/pglite-fixture`, port from `PW_PORT`), `e2e/picks.spec.ts`.
- **Approach:** run `npx playwright install chromium` once. Onboarding shows the top `pop_pct` film per mood plus a search box.
- **Test scenarios:** at 390×844, onboarding → mood → 5 cards, each with a reason line and a typographic card.
- **Verification:** `npx playwright test e2e/picks.spec.ts --reporter=line` passes.

### PR6: Feedback

Branch `mvp/06-feedback`, base `mvp/05-api-ui`. Waits on: PR5 branch.

### U16. Reactions and profile rebuild

- **Goal:** reactions change the next pick list.
- **Requirements:** R7, R13.
- **Files:** `src/app/api/v1/reactions/route.ts`, `src/server/reactions.ts`, `src/server/__tests__/reactions.test.ts`.
- **Approach:** the latest reaction per film wins. `profile_taste` is rebuilt synchronously.
- **Test scenarios:** hide removes a film from the next list; love moves the taste vector toward the film.
- **Verification:** `npm run test -- src/server` passes.

### U17. Watchlist, history and similar-to-film

- **Goal:** lists, and "like this, but lighter or shorter".
- **Requirements:** R6, R14.
- **Files:** `src/app/(pages)/list/page.tsx`, `src/app/(pages)/history/page.tsx`, `src/components/SeedModifiers.tsx`, `src/app/api/v1/profile/route.ts`.
- **Approach:** seed search uses the trigram index. The modifiers are buttons.
- **Test scenarios:** a seen film with a rating appears in history; seed plus `shorter` returns shorter films.
- **Verification:** `npm run build` succeeds; U18's e2e covers the screens.

### U18. Feedback e2e and no-key e2e

- **Goal:** the feedback loop and the zero-key mode are proven in a browser.
- **Requirements:** R10, R13, R14.
- **Files:** `e2e/feedback.spec.ts`, `e2e/no-keys.spec.ts`.
- **Approach:** the feedback spec runs picks → "not this" and "hide" → a re-pick without the hidden film → add to list → the list shows it → seed "lighter". The no-key spec runs with `TMDB_API_TOKEN` and `ANTHROPIC_API_KEY` unset: free text works, the reasons are templates, there is no TMDB logo, and no console errors appear.
- **Verification:** `npx playwright test e2e/feedback.spec.ts e2e/no-keys.spec.ts --reporter=line` passes.

### PR7: Optional layers

Branch `mvp/07-optional-layers`, base `mvp/06-feedback`. Waits on: PR6 branch. Nothing in this PR runs against a live service. All tests are mocked.

### U19. Optional TMDB display enrichment

- **Goal:** when a token is set, cards show a poster and a TMDB rating badge. Ranking does not change.
- **Requirements:** R2, R3, R16; facts T1–T7.
- **Files:** `src/data/tmdb/client.ts` (20 requests per second, 429 back-off), `src/data/tmdb/enrich.ts` (QID → `tmdb_id` from P4947 → `poster_path`, vote fields; deletes rows older than 150 days), `src/data/tmdb/purge.ts`, `src/data/tmdb/__tests__/enrich.test.ts`, `public/tmdb-logo.svg` (an approved logo from the TMDB logos page).
- **Approach:** without a token, `npm run tmdb:enrich` prints `SKIP: TMDB_API_TOKEN not set` and exits 0. A lint rule bans importing `tmdb_display` or `src/data/tmdb` from `src/engine/**`, `src/server/candidates.ts`, `src/data/axes/**`, `src/data/embed/**` and `src/llm/**`.
- **Test scenarios:** mocked responses fill `tmdb_display`; invariant 9 holds; the card shows the poster when a row exists and the typographic card otherwise.
- **Verification:** `npm run tmdb:enrich` exits 0 with `SKIP`; `npm run test -- src/data/tmdb src/engine` passes.

### U20. Optional LLM parser and "why" wording

- **Goal:** with `LLM_ENABLED=true` and a key, Haiku parses free text and rewords reasons. Otherwise nothing changes.
- **Requirements:** R5, R10.
- **Files:** `src/llm/client.ts` (flag, key check, daily cap, 4 s timeout → fallback), `src/llm/parse-query.ts`, `src/llm/explain.ts`, `src/llm/fact-check.ts`, `src/llm/__tests__/*.test.ts` (recorded responses, network disabled).
- **Approach:** a forced tool call returns the same request shape as `parse-text.ts`. The fact check rejects any line that names a title outside the result and reason films. Prompts carry no TMDB fields.
- **Test scenarios:** no key → fallback with no network call; cap reached → fallback; an injected foreign title → template.
- **Verification:** `npm run test -- src/llm` passes with the network disabled.

### U21. Optional Haiku batch tagger and final full gate

- **Goal:** an LLM tagging upgrade exists and is tested but is not run. The full stack passes every offline check.
- **Requirements:** R1; "LLM cost estimate".
- **Files:** `src/data/axes/haiku/prompt.ts`, `src/data/axes/haiku/batch.ts` (Message Batches, chunks of 5,000, resume, `TAG_COST_CAP_USD` default 10), `src/data/axes/haiku/__tests__/batch.test.ts`.
- **Approach:** without a key, `npm run tag:haiku` prints `SKIP: ANTHROPIC_API_KEY not set` and exits 0. When it runs, it writes `film_mood` rows with `method: "haiku"`.
- **Test scenarios:** a mocked batch with one invalid item retries once, then marks it failed; the cost projection from mocked usage.
- **Verification:** `npm run gate` prints `PASS`; `npm run gate:full` prints `PASS`.

---

## Verification Contract

| Check | Command | When |
|---|---|---|
| Quiet gate (no network, no catalog) | `npm run gate` → `PASS` | every PR |
| Full gate (adds e2e and eval) | `npm run gate:full` → `PASS` | PR5 on, nothing else running |
| Secrets | `npx secretlint "**/*"` and the history pipe exit 0 | every commit and gate |
| Personal data | `scripts/scan-pii.sh` exits 0 | every commit and gate |
| Data build | `npm run setup -- --status` shows all steps `done` | PR2 on |
| Catalog | `npm run catalog:reconcile` exits 0 | PR1, PR2 |
| Engine invariants | `npm run test -- src/engine` | PR3 on |
| Quality | `npm run eval:gate` | PR4 on |
| E2E | `npx playwright test --reporter=line` | PR5 on |

Logs are read with `grep -nE "✘|Error|expected" <log> | head -40`, not in full.

---

## Definition of Done

- Global: all 7 branches exist and stack in order; `npm run gate` and `npm run gate:full` print `PASS` on the tip branch; `git ls-files data .cache` prints nothing; no abandoned-attempt code is left in any diff.
- Per unit: its Verification command gives the stated readback.
- MVP done: the manual test guide works as written on `mvp/07-optional-layers` with no keys set.

---

## Optional items

The MVP needs none of these. Every item below is optional or comes after the MVP.

| Item | Cost | Needed for |
|---|---|---|
| TMDB API Read Access Token | free | optional posters (U19) |
| Anthropic API key and approval of spend | about $2.6 one-off tagging (cap $10); about $0.0007 per request | optional Haiku tagging and LLM wording (U20, U21) |
| A written permission request to TMDB about AI/ML use | free | optional follow-up; TMDB stays display-only either way |
| Vercel account and managed Postgres with pgvector | free tiers expected | production release |
| Visibility change to public | free | owner only |

---

## After the MVP

Not built or run in the MVP:
- Production release: hosting, managed Postgres, an access code for friends, data sync.
- The owner's review of the provisional golden labels, after which the Precision@5 ≥ 0.6 gate becomes hard.
- The owner's 50-film review of the mood axes (≥ 85% accepted).
- 10 personal-test evenings (7 of 10 chosen from the first list), read back from `recommendation_log`.
- The optional LLM judge (used only with ≥ 80% agreement).
- The Haiku tagging run (U21 code exists).

---

## Open risks

- Zero-shot axes may be too coarse for some moods. Only the owner's 50-film review measures this.
- The provisional golden labels come from one judge who also built the engine, so they may favour it. The blind pooling reduces this but does not remove it.
- Wikipedia leads often describe production more than plot, which weakens mood signals for some films.
- Wikidata coverage of MPA ratings is partial, so kids mode may be thin. It falls back to family genres.
- Wikidata review scores (P444) are sparse and uneven, so quality leans on sitelinks and awards.
- Node 26 support for onnxruntime-node and PGlite is unverified. The fallbacks cost time if needed.
- WDQS may throttle or ban on heavy use. The ingest stops after 3 consecutive 429s, and the setup resumes later.
- TextExtracts is not actively maintained and may change.
- PGlite allows one process per data dir, so a running dev server blocks `setup` and `eval`.
- Whether embeddings from CC BY-SA text are adaptations is unverified. They stay out of git.
- A scan miss in early history would need a history rewrite before the repository goes public.
- `.docs/` documents become public with the repository.
- Others who deploy the public repository are bound by the data terms. The README states them but cannot enforce them.
- The 21–48 minute build estimate is unmeasured until `--limit 300` runs.

---

## Manual test guide

Run from the tip branch:

```bash
cd .worktrees/mvp
git switch mvp/07-optional-layers
git log --oneline main..HEAD          # 7 PRs worth of commits
npm ci                                # only if node_modules is missing
npm run setup -- --status             # every step: done
npm run gate                          # PASS
npm run eval:gate                     # engine beats baselines; P@5 printed
npm run dev                           # then open http://localhost:4310 on the phone (same Wi-Fi: http://<laptop-ip>:4310)
```

Stop `npm run dev` before running `setup`, `eval` or `gate:full` again (PGlite allows one process).

Manual test script (no keys set):
1. Open the app in a fresh browser profile. The onboarding screen shows 15 films with love, not for me and not seen buttons.
2. Mark at least 10 films, including 3 you love, then continue. The home screen shows the mood buttons, the runtime limit and the company.
3. Tap "Cozy", set "under 100 min" and "as a couple". 5 cards appear, each with a reason line. None is longer than 100 min, and no two are from one series.
4. Switch the company to "with kids". Every card is a G, PG or family film.
5. Type "a dark thriller under two hours" into the text box. 5 cards appear, and no film runs longer than 120 min.
6. Type "like Arrival but lighter and shorter". The cards are close to Arrival, shorter than it, and lighter in tone. A reason mentions Arrival.
7. On one card tap "hide", on another "not this", then refresh the picks. The hidden film is gone, and the "not this" film moved down or is gone.
8. Tap "add to list" on a card and "seen" with a rating of 9 on another. The watchlist shows the first. The history shows the second with its rating.
9. Repeat step 3. The list changes, and a reason may now say "close to <a film you loved>".
10. Open About. Wikipedia and Wikidata credits are present and no TMDB logo shows (no token). Add the app to the home screen: it opens as a standalone PWA.

---

## Appendix

Sources read on 2026-11-15:
- Wikidata licensing: https://www.wikidata.org/wiki/Wikidata:Licensing
- WDQS user manual and limits: https://www.mediawiki.org/wiki/Wikidata_Query_Service/User_Manual
- Wikimedia User-Agent policy: https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy
- Wikipedia copyrights: https://en.wikipedia.org/wiki/Wikipedia:Copyrights
- TextExtracts: https://www.mediawiki.org/wiki/Extension:TextExtracts
- MediaWiki API etiquette: https://www.mediawiki.org/wiki/API:Etiquette
- Wikimedia Analytics API access policy: https://doc.wikimedia.org/generated-data-platform/aqs/analytics-api/documentation/access-policy.html
- Wikidata properties: https://www.wikidata.org/wiki/Property:P444 , https://www.wikidata.org/wiki/Property:P1657 , https://www.wikidata.org/wiki/Property:P2047 , https://www.wikidata.org/wiki/Property:P4947
- PGlite: https://pglite.dev/docs/ , https://pglite.dev/docs/filesystems , https://pglite.dev/extensions/
- Drizzle: https://orm.drizzle.team/docs/connect-pglite , https://orm.drizzle.team/docs/drizzle-config-file , https://orm.drizzle.team/docs/extensions/pg
- Transformers.js in Node: https://huggingface.co/docs/transformers.js/en/tutorials/node
- Models: https://huggingface.co/BAAI/bge-base-en-v1.5 , https://huggingface.co/Xenova/bge-base-en-v1.5/tree/main/onnx , https://huggingface.co/Xenova/bge-small-en-v1.5
- secretlint: https://github.com/secretlint/secretlint
- MovieLens: https://grouplens.org/datasets/movielens/ , https://files.grouplens.org/datasets/movielens/ml-latest-small-README.html
- TMDB: https://www.themoviedb.org/api-terms-of-use , https://developer.themoviedb.org/docs/faq , https://www.themoviedb.org/about/logos-attribution , https://developer.themoviedb.org/docs/rate-limiting , https://developer.themoviedb.org/docs/image-basics
- Anthropic: https://platform.claude.com/docs/en/about-claude/pricing , https://platform.claude.com/docs/en/models/overview
