---
title: Freeze the ranking baseline before the engine change
module: engine
date: 2026-12-02
problem_type: best_practice
component: testing_framework
severity: high
symptoms: []
root_cause: inadequate_documentation
resolution_type: test_fix
tags: [ranking, snapshots, regression]
---

# Freeze the ranking baseline before the engine change

**Lesson:** capture the unchanged path before adding the engine feature, then keep that snapshot frozen.

## Practice
- `src/engine/__tests__/no-viewer-identity.test.ts` compares against a snapshot written before the age layer. It is never edited.
- `src/engine/__tests__/no-about-identity.test.ts` does the same for empty About you answers, including viewers with a birth year.
- Compare picks, scores, components and reasons. Both tests exclude the engine version and weights from the comparison; those may change.
- Cover moods, profiles with and without taste, company, seeds, genres, query vectors, axis targets and constraints. The About test includes birth years 1990 and 2016.

## When the baseline was rebuilt
The strict guard for arm D failed despite identical picks. The checksum includes row timestamps and appears in the top-20 file. A rebuild can change both without moving a score. The original folder was gone, so row equality was unknown.

Before measuring the admission floor or seeing any new pick, the plan recorded what D had to prove: the ranking must reproduce. Strict comparison stays the default in `src/eval/arms.ts`.

Run `npm run eval:arms -- --guard D --checksum-apart --dir data/fresh/cat-d`. Require identical picks and top 20 with scores. Only the checksum is reported separately. Never use this result as proof of identical data.

## Detect it again
Run both identity tests without regenerating their fixtures. The merged changes also left the empty-answer golden scores unchanged: main 0.642, relevance 0.560 and mood 0.433.
