---
title: Compact cards keep details behind More
module: picks
date: 2026-12-03
problem_type: best_practice
component: ui
severity: medium
symptoms: []
root_cause: inadequate_documentation
resolution_type: code_fix
tags: [cards, layout, mobile]
---

# Compact cards keep details behind More

**Lesson:** keep the title, meta line and one film-led reason visible. Put the longer details behind "More" and measure the full five-card list.

## Practice
- `src/components/FilmCard.tsx` keeps a row of actions on the compact card.
- "More" opens all reason lines, the plot, sources, rating controls and "Hide" in place.
- The target allows 216 px per collapsed card and 1,130 px for five picks on a phone.
- The measured cards were 202 px each. Five picks took 1,058 px: about 1.25 screens at 390x844, instead of 4.4 screens.

## Detect it again
Measure both collapsed cards and the expanded details. The full capture run found no sideways scroll or controls below 44 px. Expanded details still require ordinary vertical scrolling.

## See also
For content above a list, see `../logic-errors/new-summary-must-preserve-first-screen-items-2026-12-02.md`.
