---
title: Read the profile after the text
module: recommendations
date: 2026-12-24
problem_type: logic_error
component: service_layer
severity: medium
symptoms:
  - "A film disliked while the app read the request still appeared in its picks"
root_cause: logic_error
resolution_type: code_fix
tags: [ranking, concurrency, rebase]
---

# Read the profile after the text

**Lesson:** after resolving a conflict in shared code, compare the behaviour of untouched routes with the base branch, even when the tests pass.

## Cause
A hand-resolved rebase moved the app’s profile read ahead of the text read. Reading the text can take seconds. A dislike saved in that interval no longer affected the picks. The existing tests passed because the marks stayed still. Comparing the app route with the base exposed the change in read order.

## Fix
Pass a function to `recommendCore`, not a snapshot. Call it after reading the text. The app then reads the latest marks. The public caller returns its request profile. Read the app’s source and catalogue version through getters too: a refresh can replace both during the wait.

## Detect it again
In `src/server/__tests__/api.test.ts`, ask once and save the first film’s id. During the next text read, save a dislike for that id. Check that the write happened, that the answer has picks and that the film is absent. Put the write inside the slow operation rather than relying on a timer.
