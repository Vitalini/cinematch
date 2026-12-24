---
title: Await the property check even for a synchronous property
module: tests
date: 2026-12-24
problem_type: developer_experience
component: testing_framework
severity: medium
symptoms:
  - "A test could finish before a failing property reported its counterexample"
root_cause: logic_error
resolution_type: test_fix
tags: [tests, properties, promises]
---

# Await the property check even for a synchronous property

**Lesson:** the test must wait for the assertion, not just for the code inside the property.

## Cause
In `fast-check` 5, `fc.assert()` returns a promise even for `fc.property()`. A test that starts the check and returns can pass before the promise rejects. The missing default export is easy to spot. The missing wait is not.

## Fix
Use `import * as fc from 'fast-check'`. Make the test callback async and use `await fc.assert(...)`. Await `fc.sample(...)` too, before using the generated data.

The search found four files: `invariants.test.ts`, `search.test.ts`, `stats.test.ts` and `marks-io.test.ts`. The last already awaited its assertion and needed only the import change.

## Detect it again
Search for the package import across all test folders, including Admin. Temporarily make a property return false. The test itself must fail with a counterexample.
