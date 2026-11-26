---
title: An e2e build overwrites the build folder a running server serves
module: tooling
date: 2026-11-25
problem_type: build_error
component: tooling
severity: high
symptoms:
  - "A live `next start` serves broken pages or 500s after an e2e run"
root_cause: config_error
resolution_type: config_change
tags: [nextjs, e2e, build, dist-dir]
---

# An e2e build overwrites the build folder a running server serves

**Lesson:** `next build` writes into `.next`, the same folder a running `next start` reads. An e2e run that builds first replaces the files under a live server. Give the e2e build its own folder.

## Fix
- `next.config.ts` sets `distDir` from `NEXT_DIST_DIR`, default `.next`.
- `scripts/e2e.sh` and the Playwright web server export `NEXT_DIST_DIR=.next-e2e`, then build and serve from it.
- The new folder is added to `.gitignore`, the secret scan ignore list, the eslint ignores and the TypeScript include list.

## Detect it again
Any script that runs `next build` while a server runs from the same checkout must set its own `NEXT_DIST_DIR`. A new tool that scans the tree needs the new folder in its ignore list, or it scans build output.
