---
title: A test owns its clock
module: tests
date: 2026-12-22
problem_type: developer_experience
component: testing_framework
severity: medium
symptoms:
  - "The tagging test started failing on main without a code change"
root_cause: test_isolation
resolution_type: test_fix
tags: [tests, clock, expiry]
---

# A test owns its clock

**Lesson:** when testing expiry, put every operation and every file timestamp on the same clock.

## Cause
The test claimed batches on 2026-12-06 but later called `claimNext` with the real time. Once the clock passed the expiry of batch 3, the test could reclaim a batch it expected to stay busy.

## Fix
In `src/data/axes/tagfile/__tests__/run.test.ts`, pass `now` to every call to `claimNext`, `saveBatch` and `reopenBatches`.

Start at `t0`. Advance by `STALE_MS + 1000` to expire the first claims. Set both output files' times with `utimesSync` at this point. Advance by `BUSY_MS + 1000` to reopen a batch while the later claims still hold.

## Detect it again
Run `npm test -- src/data/axes/tagfile/__tests__/run.test.ts`. Check that an immediate reopen fails and the later one succeeds without sleeping.
