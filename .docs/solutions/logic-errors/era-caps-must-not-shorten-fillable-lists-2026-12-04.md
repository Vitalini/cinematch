---
title: Era caps must not shorten fillable lists
module: engine
date: 2026-12-04
problem_type: logic_error
component: service_layer
severity: medium
symptoms:
  - "The era cap returned short lists despite available candidates"
root_cause: logic_error
resolution_type: code_fix
tags: [ranking, quotas, regression]
---

# Era caps must not shorten fillable lists

**Lesson:** fill past the era cap when it alone leaves a list short, and prove that already full lists stay unchanged.

## Cause
The era cap left four engine queries at 4 of 5 picks. With-kids Funny returned 4 of 10 and Adrenaline 9 of 10. Candidate widening also kept the last result even when an earlier pool gave more picks.

## Fix
Fill with the best remaining films that preserve series and genre caps, using the original pool before the widest pool. Kids fill takes mood matches before close moods. Widening keeps the fullest result, preferring the wider pool on a tie.

## Detect it again
Compare full lists byte for byte. All 88 full engine lists and 10 full With-kids mood lists kept their picks and order; baselines stayed unchanged. Only the six short lists grew, with their earlier picks first.

## See also
For fixture-sized fill tests, see `../best-practices/pack-fill-rules-need-fixture-sized-gate-tests-2026-12-03.md`.
