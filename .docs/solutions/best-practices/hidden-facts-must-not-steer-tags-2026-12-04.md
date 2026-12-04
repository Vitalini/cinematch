---
title: Hidden facts must not steer tags
module: tagging
date: 2026-12-04
problem_type: best_practice
component: testing_framework
severity: high
symptoms: []
root_cause: inadequate_documentation
resolution_type: test_fix
tags: [tagging, validation, bias]
---

# Hidden facts must not steer tags

**Lesson:** comparisons with hidden facts belong in reports, not in rejection messages that steer tag content.

## Practice
- Rejections that named hidden rating ages changed subsequent tags. Five of seven affected batches lowered ages by 2 or 3 years toward the rating on an accepted retry.
- Checker version 2 rejects structure, coverage, rating-free drift and laziness. Rating comparisons only flag the journal.
- Structure errors identify the format problem. Statistical failures return only `REJECT statistics`; their detail stays in the journal and the batch goes to a different tagging session.
- The change reopened 28 batches exposed to earlier rejection feedback. The rubric and validation thresholds stayed unchanged.

## Detect it again
Check that no rejection reveals a rating or requests a content change toward it. Record the checker version on every journal line.
