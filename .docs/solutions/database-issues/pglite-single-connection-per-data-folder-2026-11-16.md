---
title: PGlite allows one process per data folder
module: db
date: 2026-11-16
problem_type: database_issue
component: database
severity: high
symptoms:
  - "A second client or script opening the same data folder fails or corrupts state"
root_cause: concurrency
resolution_type: environment_setup
tags: [pglite, nextjs, globalThis, e2e]
---

# PGlite allows one process per data folder

**Lesson:** one exclusive connection per folder. Design the app, the scripts and the tests around that.

## Practice
- One client per server process, kept on `globalThis`, so dev reloads and separate route bundles share it.
- Route handlers run in the Node runtime and are always dynamic, so `next build` never opens the database.
- Open the database (and load the model) in the instrumentation hook at server start.
- No script touches the folder while a server holds it. Stop the server before setup, evaluation or the full gate.
- End-to-end tests build a fresh folder of their own and run on their own port; a taken port stops the run with a clear message.
- Tests use the in-memory URL (`memory:`).
