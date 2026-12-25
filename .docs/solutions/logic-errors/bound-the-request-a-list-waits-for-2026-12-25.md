---
title: Bound the request a list waits for
module: picks
date: 2026-12-25
problem_type: logic_error
component: ui
severity: medium
symptoms:
  - "New releases kept loading when the profile never answered"
root_cause: logic_error
resolution_type: code_fix
tags: [requests, timeout, releases]
---

# Bound the request a list waits for

**Lesson:** a time limit on the list does not help if the list request never starts.

## Cause
Tonight waits for the profile before asking for new releases. Two requests together on a first visit could start two profiles. A profile request that never settled left the shelf waiting forever.

## Fix
Give `tonightProfile()` the same 10 s limit as the lists. The client aborts the call and reports `timeout`. In `Tonight.tsx`, release the wait in `finally` so both success and failure let the shelf ask.

## Detect it again
In `tonight-request.test.ts`, make the request wait until its signal aborts. Advance the clock by `LOAD_LIMIT_MS`. Require the timeout, not a promise still waiting. Also delay a Kids profile by three seconds. No list request should leave early.
