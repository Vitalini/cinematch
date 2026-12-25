---
title: Prove a layout shift check can fail
module: tests
date: 2026-12-24
problem_type: developer_experience
component: testing_framework
severity: medium
symptoms: []
root_cause: logic_error
resolution_type: test_fix
tags: [browser, layout, assertions]
---

# Prove a layout shift check can fail

**Lesson:** make a measuring helper return a bad value once. A row that stays still cannot distinguish a good observer from an empty list.

## Cause
`performance.getEntriesByType('layout-shift')` returned no entries. The sum was always zero, exactly the required value.

## Fix
`shiftInside` in `e2e/first-paint.spec.ts` uses a buffered `PerformanceObserver` so it sees shifts before the call too. Count a shift only if a source node belongs to the area under test. Keep the bound at zero for the scene, the notes and the rows of Taste and My list.

## Detect it again
After the zero check, set the top margin of the My list rows to 40 px. Poll the same helper for a positive sum. A broken observer or a selector that finds nothing now fails the spec.
