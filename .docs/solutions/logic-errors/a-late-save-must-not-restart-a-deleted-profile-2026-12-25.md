---
title: A late save must not restart a deleted profile
module: profile
date: 2026-12-25
problem_type: logic_error
component: ui
severity: high
symptoms:
  - 'A save that waited in line started a new profile after "Reset profile"'
root_cause: logic_error
resolution_type: code_fix
tags: [profile, concurrency, privacy]
---

# A late save must not restart a deleted profile

**Lesson:** a save belongs to the profile of its tap. Take a mark at the tap, and compare it again before each step that can write.

## Cause
A refused first save starts a profile and sends itself again. A save can also wait: for the save before it, for another tab, or for the start of a profile. When the person deleted the profile during that wait, the late save looked like a first save and started a new one.

## Fix
`noteDeletion` in `src/components/visitor.ts` stores a new value each time a page asks to delete the profile. A save reads it with `lastDeletion` at the tap. `assertNotDeletedSince` in `src/components/api-client.ts` compares the two after every wait, not only before the first request. A tap that saves several things checks before each one: the About you form, and in `src/components/useRatings.ts` the Undo that puts back a rating and the list mark over it.

When the server refuses the deletion, the old mark comes back, so the saves that wait are still sent.

## Detect it again
In `e2e/profile-start.spec.ts`, hold a save on its way, delete the profile, then let the save go. It must fail, and no profile may start. "Try again" is a new tap, so it does start one.
