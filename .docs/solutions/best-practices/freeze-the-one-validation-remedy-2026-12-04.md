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

## When the remedy fails too
Before seeing picks, the fresh-film plan fixed the mood P@5 limit, a paired 95% bootstrap interval (10,000 resamples, seed 46) and one remedy.
- Reserving a top-two place for a fresh film gave F minus D of -0.025. The lower bound was -0.058, below the blocking limit of -0.050. The mean was not the test.
- Catalogue-only arm E matched D on mood precision. Raising the minimum fit to the median excluded good matches. The lower bound fell to -0.083 and matching replacements fell from 17/21 to 11/17.
- Remove the rule, not just its default. Keep the frozen results, not a switch. Do not re-judge one arm, change the seed or narrow the interval.

Check both G4 results in `.docs/plans/2026-12-22-fresh-films-plan.md`. Guard E with and without `--day 2026-12-23`: none of the 92 queries changed with the date.

## A separate test of second place
Arm G kept all five ranked films and inserted a marked fresh film second. That made six cards, not six places in the test. The fifth ranked film moved out of the first five. The ranked items themselves matched G0 on all 116 requests and all 48 checks for children and teenagers.

On the new mood set, precision of the first five fell from 0.908 to 0.842. The lower bound of the paired difference was -0.108 against -0.050. All 12 bare moods had a fresh film in the first two places. Only 8 had one that fit, against 10 required.

Both the kept place and the marked second place failed. Keep fresh films on the New releases shelf. Do not reserve a place in the five. The verdict and both missed gates are in `eval/arms/g-result.json`.

## Detect it again
Require the scope, input comparison and output hashes before the verdict. Keep the unchanged-input sensitivity result report-only.

## See also
For label changes, see `respecify-labels-before-changing-product-rules-2026-12-03.md`.
