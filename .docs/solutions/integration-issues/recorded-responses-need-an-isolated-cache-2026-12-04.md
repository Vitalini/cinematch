---
title: Recorded responses need an isolated cache
module: data
date: 2026-12-04
problem_type: logic_error
component: service_layer
severity: high
symptoms:
  - "Recorded browser-test responses entered the real answer cache"
root_cause: logic_error
resolution_type: code_fix
tags: [cache, fixtures, isolation]
---

# Recorded responses need an isolated cache

**Lesson:** recorded network responses must use a separate cache; catalogue builds need a clean cache root.

## Cause
A browser test wrote recorded HTTP answers into the real response cache, including a genre tree with only 11 genres.

## Fix
Recorded-answer mode uses a separate cache folder. Catalogue builds reject trees with fewer than 200 genres and entries containing ids from the recorded test range. Builds and measurements used a clean copy of the live cache through `CINEMATCH_CACHE_ROOT`.

## Detect it again
Check both the tree-size guard and recorded-id guard before building from cached responses. A cache hit alone does not establish that the response belongs to the real catalogue.
