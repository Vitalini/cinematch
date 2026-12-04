---
title: Disclosure controls must name a mounted panel
module: onboarding
date: 2026-12-03
problem_type: logic_error
component: ui
severity: medium
symptoms:
  - "The closed About you disclosure referenced an element absent from the page"
root_cause: logic_error
resolution_type: code_fix
tags: [accessibility, disclosure, aria]
---

# Disclosure controls must name a mounted panel

**Lesson:** set `aria-controls` only while its target panel exists on the page.

## Cause
The About you disclosure referenced the extra-question panel while that panel was closed and absent from the page.

## Fix
`src/components/AboutYou.tsx` sets ``aria-controls={more ? `${id}-more` : undefined}``. The panel id comes from `useId`, with a `-more` suffix.

## Detect it again
Check the disclosure in both states. When closed, it has no `aria-controls`. When open, the attribute names the mounted panel.
