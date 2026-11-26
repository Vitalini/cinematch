---
title: Absolute cosine thresholds mean nothing; use catalog-percentile scales
module: engine
date: 2026-11-16
problem_type: logic_error
component: service_layer
severity: high
symptoms:
  - "The reason 'close to a film you loved' appeared on every card"
root_cause: logic_error
resolution_type: code_fix
tags: [cosine, thresholds, percentiles, explanations]
---

# Absolute cosine thresholds mean nothing; use catalog-percentile scales

**Lesson:** for this embedding model the cosine value has no absolute meaning. Turn every similarity into a position on the catalog's own distribution before comparing or thresholding it.

## Symptom
A fixed threshold of 0.62 put the "close to a film you loved" reason on every card.

## Cause
Pairwise cosines sit in a narrow band: p1 0.390, p50 0.504, p99 0.620. A value that looks high is ordinary for this model, and the band shifts when the text source changes (the lead-based band was p1 0.349, p50 0.457, p99 0.574).

## Fix
Each similarity term reads its cosine against that reference's own catalog scale (p50, p90, p99, p99.5, p99.9 and max of the catalog against that query, seed, taste profile or liked film). One SQL query returns all scales with the candidates. Reasons are shown only above a percentile.

## Detect it again
Print the percentiles of a sample of pairwise cosines after every embedding change. Test that an unrelated pair gets no reason.
