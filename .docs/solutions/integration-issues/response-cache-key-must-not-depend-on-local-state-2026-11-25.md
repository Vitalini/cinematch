---
title: A request-keyed response cache needs requests that ignore local state
module: ingest
date: 2026-11-25
problem_type: integration_issue
component: background_job
severity: medium
symptoms:
  - "A fresh copy of the database fetched every people lookup again although a cache folder existed"
root_cause: logic_error
resolution_type: code_fix
tags: [cache, wikidata, determinism]
---

# A request-keyed response cache needs requests that ignore local state

**Lesson:** a cache keyed by the request replays only when the same request is built again. If the request is built from what the local database lacks, a different local state builds a different request, and the cache misses.

## Cause
The series step asked for the names of people not stored yet (`missingIds` in `src/data/wikidata/series.ts`). A copy that already held some people sent a shorter id list than a fresh copy, so the fresh copy found no cached answer.

## Fix and rule
Build the request from the input data only, and filter against the database after the response. The same input then gives the same request on every copy.

## Detect it again
Run the step once on a populated copy and once on an empty one, both from the same cache folder. The second run should make no network calls.
