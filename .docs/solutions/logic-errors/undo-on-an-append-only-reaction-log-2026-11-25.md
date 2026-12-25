---
title: Undo on an append-only reaction log must restore the kind
module: reactions
date: 2026-11-25
last_updated: 2026-12-25
problem_type: logic_error
component: service_layer
severity: high
symptoms:
  - "Undoing an un-mark brought a loved film back as plain 'seen' and the taste signal was lost"
  - "Undo of a rating on a listed film deleted the older rating under the list mark"
  - "An undo left a rating prompt open that could save a rating with no mark"
root_cause: logic_error
resolution_type: code_fix
tags: [undo, state, reactions, append-only]
---

# Undo on an append-only reaction log must restore the kind

**Lesson:** the Undo of an action that wrote a row deletes that row by its id, and nothing else. Only the Undo of a removal writes a row. That row must carry everything the earlier one had, not only the fields the screen showed.

## Cause
- The client knew `seen` and the rating. The undo of an un-mark posted `seen` with that rating. A film stored as `love` or `dislike` with no rating came back as `seen`, and the taste signal was lost.
- The undo of a new mark deleted all rows of its list, so an older rating of the film went with it.
- The undo of a first mark removed the mark but left the rating offer open. A rating chosen there was saved with no mark.

## Fix
- The state handed to the client carries `seenKind`, the kind of the latest reaction (`src/server/reactions.ts`). The undo posts it back.
- `POST /api/v1/reactions` answers with `reactionId`, and `DELETE` with that id removes the one row of that profile.
- A cleared rating of a film on the list goes back with `keepList`: one request that stores it just under the list mark. Two requests (rating, then list mark) gave the mark a new date and could be cut in the middle.
- Every reader takes the marks from `src/server/film-marks.ts`, so a rating also counts under a list mark.
- Undoing a first mark closes the rating offer, for films and series.

## Open
A `seen` post with no rating can overwrite an earlier rated `love`, for example from a stale second tab.

## Detect it again
Test the round trip: mark, un-mark, undo, then compare the latest row with the original, for every kind. Test it also with an older mark under the new one: `src/server/__tests__/film-marks.test.ts`.
