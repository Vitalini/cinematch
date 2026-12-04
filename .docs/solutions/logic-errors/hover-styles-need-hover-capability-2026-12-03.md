---
title: Hover styles need a device that can hover
module: styles
date: 2026-12-03
problem_type: logic_error
component: ui
severity: medium
symptoms:
  - "A replacement card kept the hover tone under the finger"
root_cause: logic_error
resolution_type: code_fix
tags: [css, touch, hover]
---

# Hover styles need a device that can hover

**Lesson:** keep hover styles inside `@media (hover: hover)`.

## Cause
After an in-place replacement, the new card's "Not this" control showed a hover tone under the finger on a touch screen.

## Fix
Nineteen hover rules in the product styles now sit inside `@media (hover: hover)`. The change excludes the admin stylesheet.

## Detect it again
The phone reported `hover: none`. After replacement, "Not this" under the finger had the same colors as at rest.
