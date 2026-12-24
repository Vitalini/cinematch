---
title: Scripted scrolling must respect reduced motion
module: ui
date: 2026-12-24
problem_type: logic_error
component: ui
severity: medium
symptoms:
  - "Results still scrolled smoothly with reduced motion on"
root_cause: logic_error
resolution_type: code_fix
tags: [accessibility, scrolling, css]
---

# Scripted scrolling must respect reduced motion

**Lesson:** let the stylesheet decide how the page scrolls. The script only needs to say where to stop.

## Cause
`src/styles/base.css` sets `scroll-behavior: auto` for reduced motion. Three calls to `scrollIntoView()` explicitly asked for smooth motion. That option overrides the stylesheet even when the rule uses `!important`.

## Fix
The fix removed `behavior: 'smooth'` from `Tonight.tsx`, `SimilarFilms.tsx` and `PickList.tsx`. Later changes removed the first two calls. Paging in `PickList.tsx` still uses `scrollIntoView({ block: 'start' })`: it sets the destination without forcing motion.

## Detect it again
Turn on reduced motion. Change the page of picks. The list heading must receive focus and come into view without animation. Search scripts as well as stylesheets for `smooth`.
