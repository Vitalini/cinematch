---
title: Animation display is not primary genre
module: ui
date: 2026-12-04
problem_type: logic_error
component: service_layer
severity: medium
symptoms:
  - "Animated film cards displayed Music or Crime instead of Animation"
root_cause: logic_error
resolution_type: code_fix
tags: [animation, display, ranking]
---

# Animation display is not primary genre

**Lesson:** derive the display label from the format flag without changing the ranking field.

## Cause
Cards used the primary genre. After animation became a format flag, animated films could have primary genres such as Music or Crime. The label was present but did not communicate the format.

## Fix
`cardGenre` in `src/components/film-label.ts` returns animation when the film has that flag, otherwise its primary genre. Pick cards and Taste tiles use the display rule. Primary genres, rating packs, filters and ranking stay unchanged.

## Detect it again
Check animated cards with non-animation primary genres. After the display and bare-title fixes, the frozen picks and top 20 stayed identical.
