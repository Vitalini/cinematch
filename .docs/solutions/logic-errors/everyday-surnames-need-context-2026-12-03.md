---
title: Everyday surname words need stronger context
module: server
date: 2026-12-03
problem_type: logic_error
component: service_layer
severity: high
symptoms:
  - "Everyday words in requests resolved to people"
root_cause: logic_error
resolution_type: code_fix
tags: [parser, names, ambiguity]
---

# Everyday surname words need stronger context

**Lesson:** an everyday word needs stronger name evidence than a rare surname. A sentence-initial capital is not enough.

## Cause
Words such as "king", "wise" and "black" can also be catalog surnames. A capital on the first word occurs in ordinary requests too.

## Fix
`COMMON_WORDS` in `src/server/text-names.ts` separates everyday words from other surnames. The surname rule requires one leftover word and evidence that it names a person.

An everyday word counts as a name only as the whole request or after "by" or "from". Other surnames can also count with a capital or a following film noun.

## Detect it again
"a film about a king", "king movies" and "Black comedy" must name no person. The manual API run confirmed no false person for the first and third requests.
