---
title: Freeze the one validation remedy
module: evaluation
date: 2026-12-04
problem_type: best_practice
component: testing_framework
severity: high
symptoms: []
root_cause: inadequate_documentation
resolution_type: test_fix
tags: [evaluation, validation, hashes]
---

# Freeze the one validation remedy

**Lesson:** fix the retry scope and verdict rules before retry tagging, then score the complete frozen outputs once.

## Practice
- The first intensity check failed: 19 of 300 films differed by two or more levels, against a limit of 15.
- The single remedy covered all 4,089 films initially marked unknown and all 150 corresponding sample films. It included 963 unchanged inputs, 31 in the sample.
- SHA-256 comparisons proved identical inputs for both taggers on all 150 films. Sample ids, original strata, rubric, model, thresholds and scoring code stayed fixed.
- Complete outputs were hashed before one merged scoring run. Every validation line bound the verdict, not just the previously failing intensity line.
- Counts accompany percentages. The retry passed exactly at the limit: 5.0%, or 15 of 300. A second failure would prevent shipping, not trigger another remedy.

## Detect it again
Require the scope, input comparison and output hashes before the verdict. Keep the unchanged-input sensitivity result report-only.

## See also
For label changes, see `respecify-labels-before-changing-product-rules-2026-12-03.md`.
