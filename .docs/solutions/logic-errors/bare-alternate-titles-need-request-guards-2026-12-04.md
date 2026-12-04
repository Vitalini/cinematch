---
title: Bare alternate titles need request guards
module: server
date: 2026-12-04
problem_type: logic_error
component: service_layer
severity: medium
symptoms:
  - "An original title typed alone matched only by meaning"
  - "Everyday alternate-title words could become unintended films"
root_cause: logic_error
resolution_type: code_fix
tags: [parser, titles, search]
---

# Bare alternate titles need request guards

**Lesson:** prefer an exact whole alternate title over another title's prefix, but keep ordinary requests out of bare-title resolution.

## Cause
Bare original titles were not recognized even when the same titles worked after "like". Alternate keys also contained everyday words such as "system", "victory" and "grave".

## Fix
Bare alternate-title matching requires two or more words, or one word of at least two characters with a non-Latin letter. A phrase remains a request when parsing finds mood, genre, era, person, company, length or negation. Explicit "like X" handling stays unchanged.

## Detect it again
Test exact alternate titles against competing prefixes, Latin-script single words, request phrases and non-Latin titles. Typed-alone checks found 4 of 5 titles, no wrong titles and 0 false titles in 6 negative cases. A missing romanised key still misses; "merry christmas" still identifies a film.

## See also
For constraint parsing around a title span, see `resolve-title-before-company-rules-2026-12-03.md`.
