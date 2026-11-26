---
title: A latency assertion in a parallel test run measures the machine
module: tests
date: 2026-11-25
problem_type: developer_experience
component: testing_framework
severity: low
symptoms:
  - "The search speed test passed alone (about 6 ms) and failed under load (64 ms)"
root_cause: test_isolation
resolution_type: test_fix
tags: [tests, flaky, performance]
---

# A latency assertion in a parallel test run measures the machine

**Lesson:** a timing assertion inside a parallel run reports the load of the machine. Take the best of several runs, keep the threshold loose, and measure the real budget elsewhere.

## What was done
`src/server/__tests__/search.test.ts` takes the best of three runs per query, then checks the p95 over the queries is under 20 ms on 15,000 titles and 70,000 names. Other test files running beside it no longer decide the result.

## What stays weak
- The corpus is random and seldom matches, so the test covers little real work.
- The 150 ms full-catalog route budget is not asserted. It was measured by hand once.
- A very loaded machine can still fail it.

## Detect it again
A timing test that fails only in the full gate is the symptom. Run it alone to confirm.
