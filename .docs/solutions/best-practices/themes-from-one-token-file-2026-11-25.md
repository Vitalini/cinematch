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
- An explicit System choice follows the OS with no script, through `color-scheme`.
- A three-state control (System, Light, Dark) built from native radios. A stored Light or Dark sets `data-theme` on `<html>`.
- An inline script in the head, before `<body>`, reads the stored choice and sets `data-theme` before the first paint. This avoids a flash. Without a stored choice the server sends dark, even with scripts blocked.
- Browsers without `light-dark()` ignore the declaration and lose every colour. A block under `@supports not (color: light-dark(#000, #fff))` repeats the tokens as plain light and dark values.

## Choose the look before building it
Build the page structure, controls and focus order with the existing tokens. None of them needs to wait for a colour choice. Render the same populated screen in a few styles and compare them at phone and laptop widths in both themes.

Choose one direction before styling every screen. The shared file made the later change of palette and type scale cheap: the cards and forms could keep using the same names. Check the few colours outside the stylesheet too, including the page background in the manifest.

## Pitfall
The fallback block is a second copy of the tokens. It drifts when a token changes. `src/styles/__tests__/tokens.test.ts` splits the file at the `@supports not` line and checks that both copies hold the same values.

## Check the theme the page used
Afterglow starts a new visitor in dark. Only an explicit System choice follows the device. The light checks in five spec files still set the device preference alone. They all ran on dark pages.

In `e2e/theme.ts`, `inTheme` writes `cinematch.theme` in an init script before navigation and checks `data-theme` on `html` after each test. Keep both halves. Remove the stored choice and the light check must fail even on a device that prefers light.

## Detect it again
Change one token and run the unit tests. A failure in the tokens test means the fallback was not updated.
