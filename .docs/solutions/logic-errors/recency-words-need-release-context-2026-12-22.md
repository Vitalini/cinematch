---
title: Recency words need release context
module: server
date: 2026-12-22
problem_type: logic_error
component: service_layer
severity: medium
symptoms:
  - "Refusing a year selected it, while new French comedy lost its release bound"
root_cause: logic_error
resolution_type: code_fix
tags: [parser, recency, negation]
---

# Recency words need release context

**Lesson:** commit examples of both requested and unwanted bounds before changing the parser.

## Cause
Matching a year or the word “new” alone confused refusals, settings and titles with release dates. Requiring the genre immediately after “new” missed adjectives.

## Fix
Commit the expected fields in `eval/text/phrases.jsonl` first. The first 23 cases exposed 13 failures. Add counterexamples before each repair to `readRecency` in `src/server/parse-text.ts`.
- Drop “no films from 2025” and “up to 2000” as unsupported. Never select that single year.
- Set no release bound for “nothing new”, “set during 1944”, “The New World” or “New York, New York”.
- Read across modifiers in “new French comedy” and “a new, funny film”. Apply `withReleaseBound` using the request day.

## Detect it again
Run `npm run eval:text` on the evaluated catalogue. Check parsed fields and actual picks: 77/77 phrases, 181/181 picks across 38 bound cases and 35/35 unchanged cases.
