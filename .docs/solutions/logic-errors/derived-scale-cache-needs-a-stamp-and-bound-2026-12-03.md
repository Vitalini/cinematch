---
title: A derived scale cache needs a source stamp and a bound
module: server
date: 2026-12-03
problem_type: logic_error
component: service_layer
severity: medium
symptoms:
  - "A late re-embed could leave cached scales stale, and entries had no cap"
root_cause: logic_error
resolution_type: code_fix
tags: [cache, invalidation, performance]
---

# A derived scale cache needs a source stamp and a bound

**Lesson:** stamp the source table before each lookup and bound the cache. A row count and maximum row version are not enough.

## Cause
The stamp used `count(*)` and `max(xmin)`. With several writers, a re-embed committed after a newer transaction can leave both unchanged. The cache also had no entry limit.

## Fix
`src/server/scale-cache.ts` adds `sum(xmin::text::bigint)` to the stamp of `film_embedding`. A changed stamp clears every entry. `SCALE_CACHE_MAX_ENTRIES` caps the cache at 50,000 entries, with the least recently used removed first.

## Detect it again
The stamp and bound have tests. The top 5 of 92 frozen queries stayed byte-identical with the cache off, cold and warm. The proof covers both memory and SQL scales. A warm request with 30 ratings measured about 165 ms, down from 2,932 ms.

## See also
For the frozen baseline discipline, see `../best-practices/freeze-ranking-baseline-before-engine-change-2026-12-02.md`.
