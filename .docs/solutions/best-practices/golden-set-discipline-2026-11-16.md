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

## Detect it again
Score drop plus a coverage drop means missing labels. Score drop with full coverage is a real regression.
