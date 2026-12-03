---
title: No picks must not claim a meaning match
module: server
date: 2026-12-03
problem_type: logic_error
component: service_layer
severity: medium
symptoms:
  - "Unread text returned no picks but still showed a meaning-match chip"
root_cause: logic_error
resolution_type: code_fix
tags: [parser, explanations, empty-state]
---

# No picks must not claim a meaning match

**Lesson:** unread text needs an honest empty answer. A no-picks state must not claim that words matched by meaning.

## Cause
Unread text previously returned five unrelated films. The manual run also found a contradictory meaning-match chip on the corrected empty state.

## Fix
Return "Not sure what you meant" with a search link for unread text. Show dropped phrases as notes beneath the chips.

`src/server/recommend-service.ts` omits `understood.semantic` for unread text, series notices and "Did you mean" answers. The chip list also hides that signal on no-picks answers.

## Detect it again
Check both the picks and the explanation in each no-picks state. Unread detection is not alternate-title support: the manual foreign-title request still returned unrelated titles.
