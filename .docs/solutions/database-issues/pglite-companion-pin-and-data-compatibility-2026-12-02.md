---
title: Check PGlite companion pins and existing data folders
module: db
date: 2026-12-02
problem_type: database_issue
component: database
severity: high
symptoms:
  - "An incompatible PGlite companion update broke npm ci"
  - "PGlite 0.6.0 could not open a data folder written by 0.5.x"
root_cause: dependency_version
resolution_type: environment_setup
tags: [pglite, dependencies, migration]
---

# Check PGlite companion pins and existing data folders

**Lesson:** check both the exact companion dependency and existing on-disk data. Passing in-memory tests does not prove a database update can open an installation.

## Cause
`pglite-pgvector` pins one exact PGlite version. Version 0.1.0 requires PGlite 0.6.0, so keeping the 0.5.x host with that companion broke `npm ci`.

PGlite 0.6.0 changes the underlying database from PostgreSQL 18 to 19. On a copy of the sample folder, 0.5.16 opened the data and 0.6.0 failed to initialize. The gate still passed because unit tests use in-memory databases.

## Fix
- Pair PGlite 0.5.17 with `pglite-pgvector` 0.0.18.
- Skip minor and major dependency updates for both packages; patch updates remain enabled.
- Verify the update against a copy of a real data folder. A 12,000-film folder written by 0.5.16 opened with this pair, with unchanged golden scores and passing age properties.

## Detect it again
Check `npm ci`, then open copied existing data before accepting a host or companion update. Moving to the incompatible database version needs a data migration path, not only a passing unit gate.
