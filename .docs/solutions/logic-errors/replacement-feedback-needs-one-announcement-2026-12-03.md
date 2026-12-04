---
title: Replacement feedback needs one announcement in the right slot
module: picks
date: 2026-12-03
problem_type: logic_error
component: ui
severity: medium
symptoms:
  - "A replacement could be announced twice, while an empty-slot note was below the phone viewport"
root_cause: logic_error
resolution_type: code_fix
tags: [accessibility, replacement, live-region]
---

# Replacement feedback needs one announcement in the right slot

**Lesson:** let the status line announce the action once. Put the no-replacement note in the slot that became empty.

## Cause
The outer live region could read the new card as well as the toast. The no-replacement note sat below the list, outside the phone viewport.

## Fix
In `src/components/PickList.tsx`, replaced and restored card slots carry `aria-live="off"`. The status line alone names the change. The no-replacement note becomes a list item in the empty slot and scrolls into view. The list keeps focus.

## Detect it again
After replacement, the card slots had live values `[null, "off", null, null, null]`. A unit test covers this state. The empty-slot note measured y 419–475 on an 844 px screen, above navigation at y 779. That case used a simulated empty response.
