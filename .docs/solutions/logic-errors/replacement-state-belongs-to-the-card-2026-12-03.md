---
title: Replacement state belongs to the card
module: picks
date: 2026-12-03
problem_type: logic_error
component: ui
severity: medium
symptoms:
  - "Fast taps, page changes and replacement ratings used the wrong state"
root_cause: logic_error
resolution_type: code_fix
tags: [replacement, undo, requests]
---

# Replacement state belongs to the card

**Lesson:** lock replacement at the tap, restore only the correct page state, and save ratings with the card's request id.

## Cause
Two fast taps could leave a rejected film visible. Undo after "Back to the first five" or "Try again" could add a sixth card. Undo also cleared a replacement lock still in use. A replacement rating used the page's request id.

## Fix
- "Not this" and "Hide" lock every card from the tap, before the reaction is saved.
- `restoredItems()` in `src/components/pick-chain.ts` prevents Undo from adding a sixth card. Undo leaves a running replacement alone.
- `src/components/PickList.tsx` supplies each card's request id to `useRatings`.
- A replacement overtaken by a newer request keeps the saved reaction. Its Undo removes only that reaction.

## Detect it again
The restore rule has a test. Replacement checks kept the other four cards in place and focused the new heading. Undo restored the original slot without another picks request.

## See also
For page-response ordering, see `bounded-paging-keeps-filters-and-newest-response-2026-12-03.md`. For reaction restoration, see `undo-on-an-append-only-reaction-log-2026-11-25.md`.
