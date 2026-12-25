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
- TMDB is optional enrichment for display only (poster, rating badge, attribution), enabled only when a token is set. Cached rows expire before 6 months.
- Wikipedia text and anything computed from it stay out of git; the UI credits each source it shows.
- Enforce it with a lint rule and a test, not by memory.

Clause numbers, URLs and verification status: `.docs/plans/2026-11-15-cinematch-mvp-plan.md`, section "Licence and source facts".

2026-12-25: Trace what supplies or words a pick each time that path changes. Review found six gaps in the import ban: profile, search, themes, text and the two readers for facts and articles. Update the lint scope and the source checks in `enrich.test.ts` together. Test a forbidden import in each group. Scan ranking code for table and field names too: a direct read needs no import. The lists are explicit, not automatic. Keep TMDB data for display only. Public comments about the terms do not change them or grant approval for this application.
