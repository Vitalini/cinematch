---
title: Re-specify labels before changing product rules
module: evaluation
date: 2026-12-03
problem_type: best_practice
component: testing_framework
severity: high
symptoms: []
root_cause: inadequate_documentation
resolution_type: test_fix
tags: [evaluation, labels, parser]
---

# Re-specify labels before changing product rules

**Lesson:** freeze parser labels before code changes. If the product rule changes, re-specify the label separately before implementing that rule.

## Practice
- Typed-request labels were committed before the parser changed.
- "not a comedy" initially expected an unsupported-phrase notice. The full run exposed the missing exclusion behavior.
- A separate commit changed that label to `without: comedy` and added five labels before the parser change.
- The pull request named the rule change and the label change. No other label line changed.

## Detect it again
Compare label changes with the stated product rule. A rule change must be explicit; it is not permission to relabel other parser outcomes.

## See also
For the general label discipline, see `golden-set-discipline-2026-11-16.md`. For unchanged ranking paths, see `freeze-ranking-baseline-before-engine-change-2026-12-02.md`.
