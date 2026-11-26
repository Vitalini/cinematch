---
title: Wikidata film selection misses animated features
module: ingest
date: 2026-11-16
problem_type: integration_issue
component: background_job
severity: medium
symptoms:
  - "Toy Story, The Lion King and Spirited Away are absent from the catalog"
  - "Only 79 animated films among 12,000"
root_cause: wrong_api
resolution_type: documentation_update
tags: [wikidata, sparql, animation]
---

# Wikidata film selection misses animated features

**Lesson:** selecting by `instance of: film` (Q11424) skips animated features. They carry "animated film" (Q202866) or "anime film" (Q20650540) instead. Query all three classes.

## Evidence
Toy Story, The Lion King, Finding Nemo and Shrek carry only Q202866. Spirited Away and My Neighbor Totoro carry only Q20650540. Among items not typed "film" with 16 or more sitelinks: 540 animated films, 194 anime films, 2 animated feature films.

## What was tried
Allowing the classes in a separate pass grew the catalog from 12,000 to 12,653 films and animated films from 79 to 732, and kept all earlier ids. The main golden set fell from 0.642 to 0.596 and judged coverage fell to 0.887, below the 0.9 gate, so the change was not kept. The cause was missing labels, not worse picks (see the golden-set note): extend the labels, then apply it.

## Also
A kids filter that only filters by age does not prefer family or animated films.

## See also
TV series have the same trap: see `wikidata-tv-series-classes-and-coverage-2026-11-25.md`.
