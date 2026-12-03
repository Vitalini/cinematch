---
title: One strict family signal for every kids path
module: engine
date: 2026-12-03
problem_type: logic_error
component: service_layer
severity: high
symptoms:
  - "The previous kids rule admitted films without the strict family signal"
root_cause: logic_error
resolution_type: code_fix
tags: [suitability, filters, reasons]
---

# One strict family signal for every kids path

**Lesson:** G or PG alone is not the family rule. Use one strict signal for the chip, child profile, lean and reason line.

## Cause
The previous kids rule admitted 914 films; the strict signal admitted 381. With kids returned only 11 of 60 measured picks with that signal.

## Fix
`familyFilm` in `src/engine/filters.ts` requires family or animation, or a G rating. It rejects horror, war and ratings above PG. A mood row must have tone and intensity below level 4.

With kids and profiles under 13 use this signal as a hard filter. The soft kids lean and its reason use the same signal.

## Detect it again
Check all picks against the signal, not the rating alone. G-rated classics remain valid; the rule does not require a film made specifically for children.

## See also
The earlier suitability-versus-genre distinction is in `kids-suitability-is-not-family-fit-2026-12-02.md`; this stricter rule replaces its broader family-leaning genre test.
