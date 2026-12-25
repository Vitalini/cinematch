---
title: Wait for the device cookie before changing a profile
module: tests
date: 2026-12-24
problem_type: developer_experience
component: testing_framework
severity: medium
symptoms:
  - "A film hidden on a first visit was missing from Hidden films"
root_cause: test_isolation
resolution_type: test_fix
tags: [e2e, session, profiles]
---

# Wait for the device cookie before changing a profile

**Lesson:** a test that writes through `page.request` calls `startProfile(page)` first. A visible page is not proof that the browser has a profile: a profile starts with the first save, and no visit starts one.

## Cause
At the time, every request without a cookie started a profile. On a fresh visit to You, the test hid a film while the opening requests were still in flight. The hide went to one profile. A later answer set the device cookie for another, empty profile. The write succeeded, but the browser could no longer see it.

## Fix
Only `POST /api/v1/session` starts a profile now, and a write without one gets 409 `no_profile`. The page starts one profile for all its saves and repeats each refused save once (`src/components/api-client.ts`). In a test, `startProfile()` in `e2e/profile-helpers.ts` sends that one request and waits for its answer. The earlier wait for the opening requests of You is gone.

Call it also before a test that waits for the answer of the first save: without a profile that answer is the 409.

## What remains
Two tabs of a browser without Web Locks (an old browser, or plain http on a home network) can start two profiles, when both make their first save before the first start has answered. The saves that went to the first profile in that time are then missing. A browser with Web Locks starts one.
