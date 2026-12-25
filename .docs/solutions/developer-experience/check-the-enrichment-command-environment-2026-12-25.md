---
title: Check which process runs film enrichment
module: film-images
date: 2026-12-25
problem_type: developer_experience
component: service_layer
severity: medium
symptoms:
  - "The command can print SKIP and store no rows"
root_cause: inadequate_documentation
resolution_type: documentation_update
tags: [cli, environment, enrichment]
---

# Check which process runs film enrichment

**Lesson:** set the token in the process that does the work. A normal exit does not mean the command stored rows.

## Cause
The enrichment command in `package.json` does not load `.env.local`. In `src/config/env.ts`, `loadEnv` reads `process.env` by default. If the token is only in the file, a local run can miss it. When `skipReason` reports a missing token, `enrichCommand` prints `SKIP` and returns before it opens the database.

## Fix
Check whether `runOnLiveServer` handed the job to the running server. If so, check the server settings and job log. Otherwise, supply the token in the shell environment before starting the command. Do not print the token.

## Detect it again
Run locally without a token against a new data folder. Require a skip message and no new folder. For a positive check, use one film with a known match and no stored row. Check the stored count, not only the exit status.
