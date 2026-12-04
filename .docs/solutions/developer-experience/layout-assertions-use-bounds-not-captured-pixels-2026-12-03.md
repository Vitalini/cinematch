---
title: Layout assertions use bounds rather than captured pixels
module: tests
date: 2026-12-03
problem_type: developer_experience
component: testing_framework
severity: medium
symptoms:
  - "Browser specs required exact positions and ratios instead of layout bounds"
root_cause: test_isolation
resolution_type: test_fix
tags: [layout, assertions, portability]
---

# Layout assertions use bounds rather than captured pixels

**Lesson:** assert the permitted layout bound, not the exact value from one capture.

## Cause
The specs used tile positions at 601 px, a filters-row height of exactly 51 px and an exact floating-point ratio for the lead. These values over-specified the layout.

## What was done
The fixes changed `e2e/lighter.spec.ts` and `e2e/about-you.spec.ts`. The tile check uses an upper bound of 771 px. The filters row permits 44–56 px instead of exactly 51 px.

## Detect it again
Keep the compact-card bounds: at most 216 px per card and 1,130 px for five picks. The measured values were 202 px and 1,058 px. A measurement below the bound is not a new required exact value.
