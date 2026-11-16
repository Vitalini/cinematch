---
title: Measure a plausible hypothesis before rebuilding data
module: evaluation
date: 2026-11-16
problem_type: best_practice
component: service_layer
severity: medium
applies_when: "A suspected cause would need a data rebuild to fix"
tags: [measurement, hypothesis, mood-axes]
---

# Measure a plausible hypothesis before rebuilding data

**Lesson:** write the expected values down, measure, and only then rebuild. A hypothesis that sounds right can be wrong, and a rebuild is expensive.

## Case
Hypothesis: mood axes (tone, pace, intensity, complexity) computed from plot text are worse than axes from lead text. Expected values for 40 films (39 in the catalog) were written before any stored value was read. Agreement within one step: 0.782 for lead-based axes, 0.788 for plot-based axes. Exact matches: 0.359 against 0.449. The hypothesis did not hold, and the axes were left alone.

## Practice
- Write labels first, in a file, then run the comparison.
- Report the measured numbers for both sides, including the "no effect" ones.
- The real cause of the bad mood picks was elsewhere (see the request-first note).
