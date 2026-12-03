---
title: Negated genres are request exclusions
module: server
date: 2026-12-03
problem_type: logic_error
component: service_layer
severity: high
symptoms:
  - "Not a romcom returned romance and comedy films without a warning"
root_cause: logic_error
resolution_type: code_fix
tags: [parser, negation, filters]
---

# Negated genres are request exclusions

**Lesson:** a negated genre is a request exclusion, never a named genre or a positive filter.

## Cause
The manual request "something funny, not a romcom, under 100 minutes" respected runtime but returned romcoms. Its understood fields contained neither an exclusion nor a dropped warning.

## Fix
Read negations before other rules. Put negated genres in `withoutGenres` and show them in Without. Romcom forms exclude romance only. A genre also named positively produces a dropped `conflict`.

Both `src/server/parse-text.ts` and `src/llm/parse-query.ts` use this rule. A negated genre must not lift the profile's never genre. The optional model path still has a separate limitation: model-returned positive genres can lift never genres without explicit text evidence.

## Detect it again
Check the rules and optional model paths. Assert exclusions, positive genres and named genres separately; a passing runtime check says nothing about negation.
