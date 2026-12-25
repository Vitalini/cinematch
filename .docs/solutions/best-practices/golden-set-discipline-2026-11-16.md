---
title: Golden-set discipline for recommendation evaluation
module: evaluation
date: 2026-11-16
problem_type: best_practice
component: service_layer
severity: medium
applies_when: "Tuning or changing a ranking engine against labelled sets"
tags: [evaluation, labels, precision, coverage]
---

# Golden-set discipline for recommendation evaluation

**Lesson:** only labels written before seeing the engine's output are trustworthy. Treat everything else as a different kind of set and say so.

## Rules
1. Write fit/miss labels from the request, not from the engine's picks. Keep "blind" sets (labelled first) apart from sets labelled after the fact.
2. An unlabelled pick counts as a miss. Adding films to the catalog therefore lowers a score with no real regression: adding 653 films moved the main set from 0.642 to 0.596, with 21 of 27 unlabelled picks being new films.
3. Keep a coverage check (judged picks / all picks). The gate fails below 0.9 with "label more". Read a score together with its coverage.
4. Key labels by a stable id (the Wikidata QID), not by title.
5. Measure on the original set and on the newest set after every change; keep a change only if neither falls, and record the reverted tries with their numbers.
6. Evaluate with and without a profile.

## Check the catalogue first
A cache clean-up removed the local catalogue. With no films there were no unlabelled picks, so the gate printed "coverage: OK". It failed only because a precision of zero did not beat either baseline at zero.

A data folder that a check reads is not a cache. Keep it out of clean-up lists. Before looking for missing labels, `absentLabels()` in `src/eval/run.ts` now stops on an empty map with "the catalogue holds no films: run `npm run setup` first". The empty-map case in `src/eval/__tests__/fresh.test.ts` checks the message.

## Check the worktree that runs the gate
The catalogue was empty a second time, in a separate worktree. The full gate reported `FAIL: eval`, but scoring never ran. The browser step uses a fresh fixture catalogue. Its success says nothing about the local catalogue that evaluation opens.

Read `.gate-logs/eval.log` in that worktree first. If the catalogue holds no films, prepare the intended evaluation catalogue there before comparing scores. Report a missing input separately from a measured regression.

## Detect it again
Score drop plus a coverage drop means missing labels. Score drop with full coverage is a real regression.
