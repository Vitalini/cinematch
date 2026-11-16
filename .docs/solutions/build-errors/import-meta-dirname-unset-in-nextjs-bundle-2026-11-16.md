---
title: import.meta.dirname is unset inside the Next.js server bundle
module: paths
date: 2026-11-16
problem_type: build_error
component: infra
severity: medium
symptoms:
  - "Repository paths resolve to undefined in route handlers"
  - "drizzle-kit generate fails on import.meta.dirname under CJS"
root_cause: config_error
resolution_type: code_fix
tags: [nextjs, paths, esm, drizzle-kit]
---

# import.meta.dirname is unset inside the Next.js server bundle

**Lesson:** do not use `import.meta.dirname` in code that the server bundle or a CJS tool loads. Resolve repository paths in one helper (`src/paths.ts`) and import paths from there.

## Notes
- The helper also gives scripts and the server the same data folder, so the single-connection rule is easy to follow.
- A migration was written by hand once because `drizzle-kit generate` loaded a module that used `import.meta.dirname`. Keep path logic out of schema modules.
