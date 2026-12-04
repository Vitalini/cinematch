---
title: Reason assertions must ignore hidden prefixes
module: tests
date: 2026-12-03
problem_type: developer_experience
component: testing_framework
severity: medium
symptoms:
  - "The nonempty reason check passed even without a reason"
root_cause: test_isolation
resolution_type: test_fix
tags: [assertions, accessibility, reasons]
---

# Reason assertions must ignore hidden prefixes

**Lesson:** assert on the reason after its visually hidden prefix, not on all text in the element.

## Cause
The reason line always contained the hidden "Why this film: " prefix. A nonempty-text assertion passed even without a reason after it.

## What was done
`e2e/picks.spec.ts` and `e2e/feedback.spec.ts` now check the text after the prefix. The feedback check removes `t.card.whyIntro`, trims the result and rejects an empty string.

## Detect it again
An empty reason after the prefix must fail. The full browser run after the fix passed all 109 tests, with none failed or skipped.
