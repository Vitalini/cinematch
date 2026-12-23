---
title: Bound live refresh transactions
module: db
date: 2026-12-22
problem_type: database_issue
component: database
severity: medium
symptoms:
  - "Requests waited while the refresh wrote 50 films"
root_cause: concurrency
resolution_type: code_fix
tags: [pglite, transactions, admin]
---

# Bound live refresh transactions

**Lesson:** limit the work inside each transaction when a background job shares the only connection with requests.

## Cause
The refresh held the PGlite connection for the plots, vectors and tags of 50 films at once. Yielding to the event loop cannot make a connection available while the transaction still owns it.

## Fix
In `src/server/admin/job-kinds.ts`, pass `LIVE_CHUNK` (10 films) to `refreshFresh`. End the transaction after each chunk and call `ctx.yieldToLoop()` between chunks. Requests can then use the connection.

Keep this limit on the live job. A network batch and a database transaction need not have the same size.

## Detect it again
Run `npm test -- fresh-refresh.test.ts`. In `src/server/admin/__tests__/fresh-refresh.test.ts`, capture `opts.chunk` before the test substitutes one film per chunk. Assert the actual job requested at most ten.
