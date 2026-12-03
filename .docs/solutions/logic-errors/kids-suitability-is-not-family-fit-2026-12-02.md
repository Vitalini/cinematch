---
title: Kids suitability is not family fit
module: engine
date: 2026-12-02
problem_type: logic_error
component: service_layer
severity: high
symptoms:
  - "An adult PG drama received the kids reason line"
root_cause: logic_error
resolution_type: code_fix
tags: [ranking, suitability, reasons]
---

# Kids suitability is not family fit

**Lesson:** a family film must pass the kids rule and have a family-leaning genre. Neither signal is sufficient alone.

## Cause
The kids rule alone gave In the Mood for Love (PG) the kids line. Genre alone kept R-rated films such as Sideways and The Full Monty, because comedy is a family-leaning genre.

## Fix
`familyFilm` in `src/engine/filters.ts` combines `kidsOk` and `familyLeaning`. The genre signal includes family, animation, comedy, adventure, fantasy and music.

The `with_kids` reason requires a positive term and a counterfactual ranking that leaves the pick out when the Kids weight and family group are removed. The line can therefore appear only on family films.

## Detect it again
About property A12 checks that every pick with the kids line is a family film, for generic and explicit requests.
