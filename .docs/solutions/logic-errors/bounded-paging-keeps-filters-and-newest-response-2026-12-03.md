---
title: Bounded paging keeps filters and the newest response
module: server
date: 2026-12-03
problem_type: logic_error
component: service_layer
severity: high
symptoms:
  - "Later pick pages need bounded exclusions and protection from late responses"
root_cause: logic_error
resolution_type: code_fix
tags: [paging, validation, requests]
---

# Bounded paging keeps filters and the newest response

**Lesson:** each page is the same filtered request with excluded ids. A late response must not replace a newer request.

## Cause
Five more carries previously shown ids instead of a server-side page chain. Long chains can exceed the API limit. An aborted request can still resolve while its body is read.

## Fix
`src/server/recommend-service.ts` accepts at most 100 excluded ids. Each id must match `Q` followed by digits and contain at most 16 characters. An empty list is ignored.

`src/components/pick-chain.ts` keeps the latest 100 ids, dropping the oldest. `src/components/usePicks.ts` aborts the previous request and checks the abort signal again after the response resolves.

## Detect it again
The manual With kids check returned five new titles on page 2, with no repeats and the family rule intact. Validate count and id length as well as filtering. The bounded list does not retain every id in an arbitrarily long chain.
