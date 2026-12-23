---
title: Cancel from the event, not the poll
module: tests
date: 2026-12-22
problem_type: developer_experience
component: testing_framework
severity: medium
symptoms:
  - "Under load the cancel test sometimes kept both films"
root_cause: test_isolation
resolution_type: test_fix
tags: [tests, cancellation, ordering]
---

# Cancel from the event, not the poll

**Lesson:** a test of event order must trigger the next action from the event itself.

## Cause
The command polled job status for the first write. By the time it saw the log line, the second write could be in progress. The job correctly finished that transaction before stopping.

## Fix
In `src/server/admin/__tests__/fresh-refresh.test.ts`, use one film per transaction. Forward each log line to the normal logger and then to the test hook.

Call `cancelJob` inside `onJobLog` at `fresh: 1/2`. Reset the hook before each test. No shorter poll interval can guarantee this order.

## Detect it again
Run `npm test -- fresh-refresh.test.ts`. Expect cancellation, one complete film and no second film. Resume and check that the second film appears.
