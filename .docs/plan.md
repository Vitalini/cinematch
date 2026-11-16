# CineMatch — MVP plan

Date: 2026-11-15. Status: accepted. No code yet; the detailed plan is in `plans/`.

The service knows the user's taste, asks for the current mood and constraints, and returns 5 films
for tonight. Each card explains why the film is on the list.

## Key decisions

| Part | Decision |
|---|---|
| Data | Wikidata and English Wikipedia, no key needed. TMDB is optional and display-only. The catalog is stored locally. |
| Recommendations | Hybrid: vector retrieval, filters, ranking, diversification. The LLM does not pick films. |
| Stack | Next.js + TypeScript, Postgres + pgvector. The engine is a separate module. |
| Quality | The engine is measured before the UI exists: offline metrics, a golden query set, invariants. |

## Scenarios

| Scenario | Description |
|---|---|
| Onboarding | The user marks 10–15 films: "love it", "not for me", "haven't seen". The service builds a taste profile. |
| **Tonight's picks** (main) | Input: mood (buttons or free text), time ("under 100 min"), company (alone, as a couple, with kids). Output: 5 cards, each with a "why" line. |
| Feedback | "Add to list", "already seen" with a rating, "not this", "hide". The profile changes and the picks are rebuilt. |
| Similar to a film | "Like Arrival, but lighter and shorter". |
| Watchlist and history | What I want to watch, what I have watched, the ratings I gave. |

After MVP: picks for two people or a group, "where to watch", rating import from Letterboxd and IMDb, series.

## Film data source

| Source | What it gives | Limit | Decision |
|---|---|---|---|
| Wikidata | Ids, title, year, runtime, genres, people, links to other catalogs | CC0 | Catalog backbone |
| English Wikipedia | Lead and plot text for embeddings and mood axes | CC BY-SA: attribution, derived text is not committed | Model text |
| TMDB API | Posters, rating badge | The terms forbid using TMDB content for ML or AI and forbid derivatives. Non-commercial, attribution, 6-month cache limit. | Optional, display only, never an input to the model |
| MovieLens | Ratings from real viewers | Research licence only | Offline evaluation only |
| User export | A ready taste profile from Letterboxd or IMDb (CSV) | Needs title matching | After MVP |
| Scraping | Kinopoisk, IMDb, unofficial APIs | Breaks the services' terms | Not used |

Catalog: a local copy of the most notable feature films, rebuilt by one command. The licence facts
and their sources are in the detailed plan.

## Recommendation approach

```
Request → Parse → Candidates (~200) → Filters → Ranking → Diversity (MMR) → Top 5 with "why"
```

| Step | What it does |
|---|---|
| Request | Mood, time, company. |
| Parse | Buttons map directly. The LLM turns free text into a structure. |
| Candidates | About 200 films from pgvector: closeness to taste and mood. |
| Filters | Runtime, age rating, already seen, hidden. |
| Ranking | `score = w1·taste + w2·mood + w3·quality + w4·novelty` |
| Diversity | MMR: the list never holds five near-identical thrillers. |
| Top 5 with "why" | The LLM writes the explanation from the facts of the selection. |

- **Taste profile.** A vector: the weighted mean of the embeddings of liked films minus disliked ones. Updated after every reaction.
- **Mood.** A fixed list of about 12 moods. Each one is a point on 4 axes: tone (light — dark), pace, emotional load, complexity. Every catalog film gets values on the same axes once, in a batch.
- **Quality.** A Bayesian rating. A film with five votes and a 9.8 score does not reach the top.
- **LLM role.** Three narrow jobs: catalog tagging (offline), free-text parsing, the "why" line. The LLM never names a film itself; it only works on candidates. No invented titles, and the result is reproducible.
- **Deferred.** Collaborative filtering. Needed once the service has its own data or quality hits a ceiling.

## Stack

| Layer | Choice |
|---|---|
| Web | Next.js (App Router), TypeScript, Tailwind. Mobile-first PWA. |
| Database | Postgres + pgvector. PGlite locally (no Docker), managed Postgres in production. Drizzle ORM. |
| Engine | A pure TypeScript module with no dependency on the UI. Tested and measured on its own. |
| Data | TS scripts: catalog ingest, model text, embeddings, mood axes. One command runs them all. |
| Embeddings | A local open model, no key. Films are embedded offline; a free-text query is embedded at request time. |
| LLM | Optional. Claude Haiku can replace the default tagger, parser and "why" wording behind a flag. |
| Profile | Anonymous, by device cookie. Magic-link sign-in comes later. |
| Tests | Vitest for the engine and invariants. Playwright for 2–3 end-to-end flows. One gate script that prints PASS or FAIL. |
| Hosting | Vercel and managed Postgres. |

## MVP stages

Each stage is a separate PR with its own done criterion. Stages run in order.

| # | Stage | Content and done criterion |
|---|---|---|
| 1 | Foundation | Repository, DB schema, TMDB catalog ingest. Done: at least 20k films in the database, the reconcile script passes. |
| 2 | Tagging | Mood list, axes for every film, embeddings. Done: manual check of 50 films, at least 85% of values accepted. |
| 3 | Engine and evaluation harness | Candidates, filters, ranking, MMR, golden set, metrics. Done: the engine beats the baselines. No UI yet, quality is already measured. |
| 4 | UI | Onboarding, tonight's picks, cards. |
| 5 | Feedback | Reactions, watchlist, history, profile rebuild. |
| 6 | Free text and "why" | LLM request parsing, explanations on cards. |
| 7 | Tuning and release | Weight tuning, 10 evenings of personal testing, deploy. |

## Checking pick quality

| Check | How |
|---|---|
| Offline, taste | MovieLens: part of a viewer's high ratings is hidden and the engine must find them. Recall@20 and NDCG@10. Baselines: "most popular" and "genre only". |
| Golden set, mood | 40–60 queries such as "something light for two, under 100 min", hand-labelled "fits / misses". Precision@5. Works as a regression test when weights change. |
| Invariants, automated | No seen or hidden films. Filters hold. At most two films of one franchise or genre in the top 5. Same input gives same output. |
| LLM judge | Scores a "query — film" pair against a rubric. Calibrated on the hand labels. Used only when agreement with a human is at least 80%. |
| Online | Share of pick lists with an "add to list" or "watching" reaction. Share of "not this". Time to choose a film. |

**MVP readiness bar (proposal):** Precision@5 of at least 0.6 on the golden set. NDCG@10 above both
baselines. Personal test: on 7 evenings out of 10 the film is chosen from the first pick list.

## Risks

- **Licences.** TMDB and MovieLens forbid commercial use without an agreement, and TMDB forbids ML or AI use of its content. The project is non-commercial (decision 1) and keeps TMDB out of the model (decision 5); the licences must be reviewed before any commercial launch.
- **Mood tagging.** The whole product depends on it. That is why stage 2 includes a manual check.
- **Localization.** Non-English descriptions in TMDB are incomplete. The MVP uses English data only.
- **Cold start.** 10 ratings give a rough profile. Mood and quality weigh more at first; the taste weight grows with the number of reactions.

## Decisions

Taken on 2026-11-15.

| # | Question | Decision | Reason |
|---|---|---|---|
| 1 | Project goal | Non-commercial, for the owner and friends | The free TMDB and MovieLens terms fit. No legal review or paid agreements are needed. The architecture does not block a public product later: only the data licence changes. |
| 2 | Platform | Web PWA. The recommendation API is separate from the UI | Poster cards and rating-based onboarding fit a chat poorly. A separate API allows a Telegram bot later without touching the engine. |
| 3 | Language | Everything is in English: code, comments, documents, commit messages, the UI and the film data. UI strings live in a dictionary from day one | One language keeps the MVP small and matches a repository that will be public. English TMDB data is the most complete. The dictionary keeps other languages cheap to add. |
| 4 | Paid LLM | Optional, off by default. Claude Haiku behind a flag | The default path needs no key: mood axes and free text use the local embedding model, the "why" line uses templates. The LLM is an upgrade, not a dependency. |
| 5 | Model text source | Wikidata and English Wikipedia. TMDB is display-only | The TMDB terms forbid ML or AI use of TMDB content and derivatives of it. Open sources also remove the need for a key. |
| 6 | Zero keys by default | The app builds its data and runs with no key and no paid service | Anyone who clones the repository can run it. Keys only add posters (TMDB) or LLM wording (Anthropic). |

Also decided: films only, no series. "Where to watch" and group picks come after MVP.
The profile is anonymous.

## Needed from the owner

These are external accounts, keys and money.

Nothing is required to build and run the MVP locally. Optional:

- TMDB API token (free registration) — adds posters and a rating badge.
- Anthropic API key and consent to the spend — turns on the LLM tagger, parser and "why" wording.
- Vercel, managed Postgres — for a hosted release.

## Public repository: commit rules

The repository is private now and will be made public later. Its whole history becomes public with it,
so every commit, starting with the first, must be fit to publish.

| Rule | How it is kept |
|---|---|
| No secrets in git | `.env*` is in `.gitignore`; the repository holds only `.env.example` with empty values. A secret scan runs in pre-commit and in the gate script. |
| No personal data | No names, email addresses or absolute local paths in code, documents or commit messages. The commit author is a GitHub noreply address set in this repository's config. |
| No third-party data | TMDB dumps, MovieLens files and anything derived from them stay out of git unless the licence clearly allows it. The repository holds the scripts that rebuild the data. |
| No working notes | `journal.md` and `todo.md` are in `.gitignore`. `plan.md`, `plans/` and `solutions/` are committed. |
| Commit messages | In English, about the change only. No employer, client or ticket references, no notes on how the work was run. |
| Before going public | One full scan of the whole history: secrets, names, paths. Only the owner changes the visibility. |
