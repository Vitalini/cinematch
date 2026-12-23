---
title: Check linter peers before compiler upgrades
module: tooling
date: 2026-12-22
problem_type: build_error
component: tooling
severity: medium
symptoms:
  - "The linter peer range excluded TypeScript 7"
root_cause: dependency_conflict
resolution_type: dependency_update
tags: [typescript, eslint, dependencies]
---

# Check linter peers before compiler upgrades

**Lesson:** check the tools that read the compiler API before changing the compiler major.

## Cause
In `package-lock.json`, `typescript-eslint` 8.77.0 and its parser declare a TypeScript peer range of `>=4.8.4 <6.1.0`. TypeScript 6.0.3 fits. Version 7 does not.

## Fix
Check `npm outdated` against the pins in `package.json` and the resolved peers in the lock file. The in-range `npm update` changed only `package-lock.json`. Keep the compiler at 6.0.3.

Do not force installation or ignore peers. That would suppress the compatibility check without making the parser support the new compiler.

## Detect it again
Run `npm ls typescript typescript-eslint @typescript-eslint/parser`. Revisit the major when the declared ranges include it. Run `bash scripts/gate.sh` for type checking, lint and tests, then `npm run build` for the application.
