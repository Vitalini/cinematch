---
title: A new summary must preserve first-screen items
module: onboarding
date: 2026-12-02
problem_type: logic_error
component: ui
severity: medium
symptoms:
  - "The new starting-point block left only two whole films on the first phone screen"
root_cause: logic_error
resolution_type: code_fix
tags: [layout, mobile, accessibility]
---

# A new summary must preserve first-screen items

**Lesson:** keep the whole-item browser check when adding content above a list. Fix the layout rather than reducing the check.

## Cause
The starting-point block used about 125 px between the Taste head and theme chips. At 390x844 the first tile started at 525 px, leaving only one complete row of two films above the bar.

## Fix
- Below 640 px, hide the grid hero's lead visually but keep it readable to screen readers.
- Use the compact summary: text and action on one row, two visible text lines, and 8 px padding above and below. Keep the whole sentence accessible.
- Give the invitation the same compact layout. Stats keeps the roomy block.
- Keep actions at least 44 px. Theme chips already use a single horizontally scrolling row, with focused chips fully visible.

## Detect it again
The phone browser check covers summary and invitation in both themes. At 390x844 the first tile moved to 408 px and four whole films fit above the bar, with no page overflow or controls below 44 px.
