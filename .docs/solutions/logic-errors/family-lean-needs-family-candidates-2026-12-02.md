---
title: A family lean needs family candidates
module: engine
date: 2026-12-02
problem_type: logic_error
component: service_layer
severity: high
symptoms:
  - "The Kids lean needed family films in the bare-mood candidate and fit sets"
root_cause: logic_error
resolution_type: code_fix
tags: [ranking, candidates, personalisation]
---

# A family lean needs family candidates

**Lesson:** a soft ranking term needs suitable candidates and access to the well-fitting set. A score alone does not supply family films.

## Cause
The Kids change needed more than a company score. Bare-mood ranking chose from fit sets; the family films also had to reach those sets from retrieval.

## Fix
- When the Kids lean applies, request the normal candidates and the candidates from the same query with the kids filter.
- Apply never genres and the intensity ceiling to both queries.
- Add the best-fitting family films to the mood fit sets: 30, then 90, ordered by the same fit as the normal group.
- Use `aboutKids = 0.05` to choose between the groups. Without Kids or with empty answers, keep the existing path.

## Detect it again
Check family-film share and requested-mood fit together. The measured Kids-only family share rose from 0.13 to 0.70 while retaining 0.939 of the mood fit. The second query currently has no fallback: if it fails, the request fails.
