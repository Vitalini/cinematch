---
title: Light and dark themes from one token file with light-dark()
module: ui
date: 2026-11-25
problem_type: best_practice
component: frontend_stimulus
severity: medium
symptoms:
  - "A theme flash on first paint"
  - "Browsers without light-dark() show unstyled colours"
root_cause: inadequate_documentation
resolution_type: code_fix
tags: [css, theming, light-dark, fallback]
---

# Light and dark themes from one token file with light-dark()

**Lesson:** keep each colour once, as `light-dark(light, dark)` in `src/styles/tokens.css`. Add three things around it: a stored-choice override, an inline script before first paint, and a tested fallback.

## Pieces
- System follows the OS with no script, through `color-scheme`.
- A three-state control (System, Light, Dark) built from native radios. A stored Light or Dark sets `data-theme` on `<html>`.
- An inline script in the head, before `<body>`, reads the stored choice and sets `data-theme` before the first paint. This avoids a flash. The page renders dark with every JavaScript bundle blocked.
- Browsers without `light-dark()` ignore the declaration and lose every colour. A block under `@supports not (color: light-dark(#000, #fff))` repeats the tokens as plain light and dark values.

## Pitfall
The fallback block is a second copy of the tokens. It drifts when a token changes. `src/styles/__tests__/tokens.test.ts` splits the file at the `@supports not` line and checks that both copies hold the same values.

## Detect it again
Change one token and run the unit tests. A failure in the tokens test means the fallback was not updated.
