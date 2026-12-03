---
title: A possessive age is not a release decade
module: server
date: 2026-12-03
problem_type: logic_error
component: service_layer
severity: medium
symptoms:
  - "A character in her 30s imposed a 1930s release filter"
root_cause: logic_error
resolution_type: code_fix
tags: [parser, age, era]
---

# A possessive age is not a release decade

**Lesson:** interpret "in her 30s" as an age phrase, not a release decade.

## Cause
The two-digit decade pattern also matched an age in a narrative request. It turned "a woman in her 30s finds herself" into a request for 1930s films.

## Fix
`ERA_RE` and `readEra` in `src/server/parse-text.ts` exclude decade matches after "her", "his", "my", "their", "your" and "our". Era words otherwise remain in the embedded text.

## Detect it again
The manual API response for the narrative request had no era filter. Its picks only partly matched the age premise: removing a false filter does not establish exact age matching.
