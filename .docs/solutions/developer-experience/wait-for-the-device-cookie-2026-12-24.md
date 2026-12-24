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

**Lesson:** wait for the screen to finish its first requests before saving a reaction. A visible page is not proof that the browser has a profile.

## Cause
On a fresh visit to You, the test hid a film while the opening requests were still in flight. The hide went to one profile. A later answer set the device cookie for another, empty profile. The write succeeded, but the browser could no longer see it.

## Test fix
In `e2e/hidden-films.spec.ts`, `openYou()` visits `/you` and waits for the element with test id `you` to reach `data-state="ready"`. Only then does the test hide the film. A fixed delay would depend on the machine.

## Open risk
`src/server/session.ts` still starts a new profile for each session request without a cookie. Two such requests can race on a first visit. The wait orders the test, not the requests of a real visitor.
