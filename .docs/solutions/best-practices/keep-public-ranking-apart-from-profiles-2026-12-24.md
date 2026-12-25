---
title: Keep public ranking apart from stored profiles
module: public-api
date: 2026-12-24
problem_type: best_practice
component: service_layer
severity: medium
applies_when: "Sharing a ranking engine between public and profile routes"
tags: [ranking, privacy, imports]
---

# Keep public ranking apart from stored profiles

**Lesson:** share the ranking code, not the functions that read a profile.

## Practice
`recommend-core.ts` takes catalogue functions and a profile reader. The app wrapper reads stored marks, adds watchlist state and writes the log. The public caller builds taste from the request alone. Only `public/runtime.ts` opens the app runtime for public handlers. Lint blocks direct imports of profile code. Walk value imports from every route file too: a helper can bring the same code back.

## Shared state to check
- `runtime.ts`: runtime promise, database handle and shutdown hook flag. The public path uses catalogue rows, version, revision, search index, backend choice and the uncached in-memory source.
- `model.ts`, `parse-text.ts`, `text-names.ts`: the embedder promise and its load state, fixed mood vectors by embedder and title and person lookups by index.
- `gate.ts`: maintenance flag, active count and drain waiters. `admin/peer.ts`: installation flag and process signing state.

Keep the database-backed candidate source and film scales separate. The app warms scales for liked films. Text and taste scales last one call. Never share stored answers. This separates data, not response times.

## Detect it again
In `separation.test.ts`, hold the day, catalogue and request fixed. Compare answer bytes on a busy install and one without profiles, before and after refresh. Equal answers cannot rule out a read. Drop the profile tables on both backends and inspect request SQL. Compare full rows after 100 calls: updating a timestamp changes no count.
