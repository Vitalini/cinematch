---
title: Check Node APIs against the minimum version the project promises
module: tests
date: 2026-12-27
problem_type: developer_experience
component: testing_framework
severity: medium
symptoms:
  - "options.exclude must be of type function"
  - "A test passed on the newest Node.js and failed in CI on the minimum version"
root_cause: config_error
resolution_type: test_fix
tags: [node, versions, ci, glob]
---

# Check Node APIs against the minimum version the project promises

**Lesson:** a passing run on a new Node.js says nothing about the oldest version that `package.json` and the README promise.

## Cause
A test in `src/server/public/__tests__/access.test.ts` passed `exclude` to `globSync` as an array. The newest Node.js accepts it. Node.js 22.13, the minimum, accepts only a function there. Local runs used a newer version, so only the CI job on the minimum showed the failure.

## Fix
Filter the result of `globSync` with `.filter()` and drop the `exclude` option. This works on both versions.

## Rule
Check every Node.js API used in code or tests against the minimum version. The CI job on that version is the proof. When that job has not run, for example before the repository's CI works, the claim of support is unproven.

## Detect it again
`.github/workflows/ci.yml` runs the gate on 22.13 and on 26. Confirm that both jobs ran and passed. To check before a push, run `bash scripts/gate.sh` under Node.js 22.13. Keep the matrix in step with `engines` in `package.json`.
