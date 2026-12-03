---
title: Like as a verb is not a seed
module: server
date: 2026-12-03
problem_type: logic_error
component: service_layer
severity: medium
symptoms:
  - "A request for a genre became a film seed"
root_cause: logic_error
resolution_type: code_fix
tags: [parser, titles, genres]
---

# Like as a verb is not a seed

**Lesson:** the word "like" does not always introduce a similar-title request.

## Cause
"I'd like a romance" expresses a preference. "something like a western" names a genre, not a film title.

## Fix
`SEED_RE` in `src/server/parse-text.ts` excludes verbal contexts such as "I'd like" and "I feel like". Genre requests must also remain genre requests through title resolution.

## Detect it again
`src/server/__tests__/parse-text.test.ts` covers both phrases, plus "I would like a western" and "like a cozy film". The manual API run read "I'd like a romance" as romantic mood and romance genre, without a seed.
