---
title: TMDB is display-only; model inputs are Wikidata and Wikipedia
module: data-sources
date: 2026-11-16
problem_type: convention
component: infra
severity: high
applies_when: "Choosing a data source for embeddings, ranking or prompts"
tags: [licence, tmdb, wikidata, wikipedia]
---

# TMDB is display-only; model inputs are Wikidata and Wikipedia

**Lesson:** the TMDB API terms bar using TMDB content for ML or AI (including training and validating) and bar derivatives. TMDB content must never reach embeddings, mood axes, quality, ranking or any model prompt.

## Convention
- Model inputs: Wikidata (CC0) and English Wikipedia (CC BY-SA 4.0).
- TMDB is optional enrichment for display only (poster, backdrop, rating, attribution), enabled only when a token is set. Cached rows expire before 6 months.
- Image files are used for at most 150 days, then the next clean-up deletes them. They are on the disk of the server, never in git. This replaces the first rule, that no poster file is stored.
- Wikipedia text and anything computed from it stay out of git; the UI credits each source it shows.
- Enforce it with a lint rule and a test, not by memory.

Clause numbers, URLs and verification status: `.docs/plans/2026-11-15-cinematch-mvp-plan.md`, section "Licence and source facts".

2026-12-25: Trace what supplies or words a pick each time that path changes. Review found six gaps in the import ban: profile, search, themes, text and the two readers for facts and articles. Update the lint scope and the source checks in `enrich.test.ts` together. Test a forbidden import in each group. Scan ranking code for table and field names too: a direct read needs no import. The lists are explicit, not automatic. Keep TMDB data for display only. Public comments about the terms do not change them or grant approval for this application.

2026-12-25, film images: two points are our reading of the terms, not an answer from TMDB. First, a file on the server for at most 150 days is a cache within the six months that the terms allow. Second, a picture that is shown and never read by a model is not use "in connection with" machine learning. TMDB has not approved this application. If TMDB says otherwise, `FILM_IMAGES=off` stops the downloads and `npm run tmdb:purge` deletes the rows and the files. The credit stands on each page with film pictures, because the terms ask for a prominent place and outrank the shorter text of the FAQ. No capture for the README is made with the layer on.

2026-12-25, where to watch: the services of a film come from JustWatch through TMDB and are under the same ban (`tmdb_watch`, `src/data/tmdb/watch.ts`, `src/server/watch.ts`). They show for 30 days, not six months, because services change their films. A missing part in an answer is not "no service": it writes no row. The names of the services are shown as text with the credit to JustWatch, and no logo is stored. A server module of the layer outside `film-images/` needs its own pattern in the ban, because the pattern matches the path as the import writes it (`./watch.ts`).
