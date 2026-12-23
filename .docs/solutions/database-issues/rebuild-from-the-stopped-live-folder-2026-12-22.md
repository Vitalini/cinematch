---
title: Rebuild from the stopped live folder before a swap
module: db
date: 2026-12-22
problem_type: database_issue
component: database
severity: medium
symptoms:
  - "The user-table check refused a catalogue built from an application backup"
root_cause: data_mismatch
resolution_type: environment_setup
tags: [pglite, rollout, backup]
---

# Rebuild from the stopped live folder before a swap

**Lesson:** use a backup for rehearsal, but build the replacement from the exact stopped database.

## Cause
The backup job updates its own `admin_job` row. The snapshot and live folder therefore differ even if nobody changes a rating. Do not exempt the table.

## Fix
Rehearse on a backup. Stop the server and confirm the port is free. Start again with a copy of the stopped live folder in `data/pglite-next`. Replay the evaluated day from the recorded cache:

```bash
CINEMATCH_CACHE_ROOT=data/fresh/cache npm run fresh:refresh -- --dir data/pglite-next --day 2026-12-23
DATABASE_URL=pglite:data/pglite-next npm run setup -- --only tags
DATABASE_URL=pglite:data/pglite-next npm run setup -- --only derive
```

## Detect it again
Check for 12,584 films. Compare film IDs and catalogue values with `data/fresh/cat-e`, excluding write times. A count alone cannot prove equality. Check picks and scores with `npm run eval:arms -- --guard E --checksum-apart --dir data/pglite-next`.

Require `SWAP OK` from `npm run swap:check -- --live "$LIVE/data/pglite" --next data/pglite-next`. On a difference, stop and recopy. Otherwise keep the old folder for rollback and move the replacement into place.
