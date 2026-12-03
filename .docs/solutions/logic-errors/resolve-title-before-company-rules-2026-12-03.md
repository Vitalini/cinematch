---
title: Resolve the title before company rules
module: server
date: 2026-12-03
problem_type: logic_error
component: service_layer
severity: high
symptoms:
  - "A company word inside a film title disabled the kids filter"
root_cause: logic_error
resolution_type: code_fix
tags: [parser, titles, safety]
---

# Resolve the title before company rules

**Lesson:** resolve the catalog title span before interpreting its words as request constraints.

## Cause
The word "Alone" in "like Home Alone" read as a Solo request. It could override With kids and remove the family filter.

## Fix
`parseRules` in `src/server/parse-text.ts` finds the title span first. Runtime and company rules match only outside that span. The title remains a seed, not a company instruction.

## Detect it again
Check "like Home Alone" with With kids selected. A solo request can still return non-family films by plot similarity; that is not a filter violation.
