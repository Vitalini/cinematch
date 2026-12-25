---
title: Start the profile a spec writes to
module: tests
date: 2026-12-25
problem_type: developer_experience
component: testing_framework
severity: medium
symptoms:
  - "Specs of unrelated screens failed on a refused save"
root_cause: test_isolation
resolution_type: test_fix
tags: [tests, profile, setup]
---

# Start the profile a spec writes to

**Lesson:** a spec that is not about the first save starts its profile first. Otherwise it fails, or passes, for a reason it does not name.

## Cause
A visit used to start a profile, so every spec could write at once. Now only `POST /api/v1/session` starts one, and a write without a profile gets 409 `no_profile`. A page recovers by itself: it starts a profile and sends the save again. A request that the spec sends itself does not. The page's extra refused request also changes any count of requests and leaves a line in the console.

## Fix
Call `startProfile` of `e2e/profile-helpers.ts` before the first write, and check the answer of every request the spec sends. Leave it out only where the first save is the subject.

## Detect it again
Count the profiles, not only the saves. Where a spec allows the refused first save, as `e2e/no-keys.spec.ts` does, allow exactly one.
