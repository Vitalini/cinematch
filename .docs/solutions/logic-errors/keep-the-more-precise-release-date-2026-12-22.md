---
title: Keep the more precise release date
module: catalogue
date: 2026-12-22
problem_type: logic_error
component: service_layer
severity: medium
symptoms:
  - "A facts refresh silently removed the Fresh mark"
root_cause: logic_error
resolution_type: code_fix
tags: [dates, upsert, freshness]
---

# Keep the more precise release date

**Lesson:** when two sources describe the same year, never replace a precise day with a year alone.

## Cause
The fresh refresh found an exact day. The facts query represented a year as 1 January. A later upsert replaced the exact day with that placeholder. The fresh rule treats 1 January as year-only.

## Fix
In `src/data/wikidata/ingest.ts`, `upsertFilms` applies `keptReleaseDate` on conflict. Keep the stored date when the incoming value is 1 January of that same year.

Accept a corrected year or another precise day. Do not simply keep the later date.

## Detect it again
Run `npm test -- src/data/wikidata/__tests__/ingest.test.ts`. Starting with 2025-10-02, ignore 2025-01-01 but accept 2024-01-01 and 2025-09-12. Also check that a precise day replaces a year-only value.
