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

## Review every wider bound
List the old bound, the new one and what can now go wrong. Give each a verdict in the review. For Afterglow:
- Justified: the About you head may exceed the Taste head by the 112 px picture and one title line. Both additions are visible and the allowance ends there.
- Justified: at 390 × 844 the first-visit line leaves room for at least ten moods above the dock. A rated profile still needs all twelve.
- Justified: check the floating dock by its 10 px bottom gap and 70 px maximum height. Its old top edge did not constrain the gap. Check the header separately at 66 px on a phone and 90 px on a laptop.
- Weak: the minimum navigation type below laptop width fell from 14 to 12 px. A check that the words fit does not prove they are easy to read.
- Replacement, not extra room: the old 200 px limit on the start of a card always passes when the scene starts at zero. At 390 px, check a one-line title starts by 260 px and Add to list ends by 480 px. Require at least one such title. Check long titles against the dock separately.

## Detect it again
For the former compact cards the bounds were: at most 216 px per card and 1,130 px for five picks. The measured values were 202 px and 1,058 px. A measurement below the bound is not a new required exact value.

2026-12-25: The first look at the running app found the hidden shelf, not the suite. In `e2e/new-releases.spec.ts`, the mood test checks the entry button against the dock. After the jump, the heading only has to pass `toBeInViewport()`. One pixel counts, even behind the fixed bar. For a first-screen claim, measure before any scroll. Check both sides, the top and the bottom of the whole box. Its bottom must not pass the nearer of the viewport edge and the top of the dock. Repeat after the jump for the heading. Check Tonight with the first-visit line, after dismissal and with the taste line. Assert which line is present before measuring.

2026-12-25, first-screen fix: On a first visit to Tonight, the dock covered the New releases button at 390 px. At 1440 px the button fell below the fold. The suite passed. One pixel inside the viewport satisfied `toBeInViewport()`, even behind the dock. Before a request, the button now sits above “Pick a mood”.

In `e2e/new-releases.spec.ts`, `expectEntry` requires zero scroll and a height of at least 44 px. `expectWhollyOnScreen` checks all four edges. Below 1000 px, use the top of the dock as the bottom limit if it comes before the viewport edge. Check the centre and the midpoint of each side for anything that covers the button. Use the same box check on the heading after the jump. Push the button down once to prove the check fails.
