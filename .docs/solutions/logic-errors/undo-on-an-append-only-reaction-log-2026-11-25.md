---
title: Undo on an append-only reaction log must restore the kind
module: reactions
date: 2026-11-25
problem_type: logic_error
component: service_layer
severity: high
symptoms:
  - "Undoing an un-mark brought a loved film back as plain 'seen' and the taste signal was lost"
  - "An undo left a rating prompt open that could save a rating with no mark"
root_cause: logic_error
resolution_type: code_fix
tags: [undo, state, reactions, append-only]
---

# Undo on an append-only reaction log must restore the kind

**Lesson:** when the latest row per film wins, an undo is a new row. It must carry everything the earlier row had, not only the fields the screen showed.

## Cause
- The client knew `seen` and the rating. The undo of an un-mark posted `seen` with that rating. A film stored as `love` or `dislike` with no rating came back as `seen`, and the taste signal was lost.
- The undo of a first mark removed the mark but left the rating offer open. A rating chosen there was saved with no mark.

## Fix
- The state handed to the client carries `seenKind`, the kind of the latest reaction (`src/server/reactions.ts`). The undo posts it back.
- Undoing a first mark closes the rating offer, for films and series.

## Open
A `seen` post with no rating can overwrite an earlier rated `love`, for example from a stale second tab.

## Detect it again
Test the round trip: mark, un-mark, undo, then compare the latest row with the original, for every kind.
