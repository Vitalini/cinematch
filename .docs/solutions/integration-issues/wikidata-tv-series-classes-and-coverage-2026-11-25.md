---
title: Wikidata TV series need five classes, and field coverage is uneven
module: ingest
date: 2026-11-25
problem_type: integration_issue
component: background_job
severity: medium
symptoms:
  - "The Simpsons is absent from the series catalog"
  - "Breaking Bad gets the Western genre"
  - "Season items such as 'Twin Peaks season 3' appear as titles"
root_cause: wrong_api
resolution_type: code_fix
tags: [wikidata, series, coverage, fallbacks]
---

# Wikidata TV series need five classes, and field coverage is uneven

**Lesson:** select five classes, drop season items, and treat every field as partly missing. Same trap as the film classes (see the animated films note).

## Classes
television series (Q5398426), animated series (Q581714), animated television series (Q117467246), anime television series (Q63952888), miniseries (Q1259759). Most animated shows carry only Q117467246, so a four-class query hid a very well-known series. Season items are typed as series too. The step skips them and an offline prune removes stored ones.

## Genre
Pick the primary genre from TV genre roots first, then film genres. Without that, the film tie order made Breaking Bad a Western.

## Coverage (3,000 series from a pool of 37,680)
| Field | Coverage |
|---|---|
| Episode count | 98.4% |
| Season count | 91.1% |
| Episode runtime (5-180 min) | 53.8% |
| At least one cast member | 81.5% |
| At least one genre | 89.4% |

## Fallbacks, applied on read and never stored
- Seasons: stored value, else 1 for a miniseries, else unknown.
- Episodes: stored, else seasons x 10 (estimated), else unknown.
- Runtime: stored, else 22 (animation), 25 (comedy) or 45 minutes, flagged estimated. The UI says "about".
- Cast: by ordinal, at most 8; voice actors when no cast is listed.

## Cast without an ordinal
Cast with no ordinal comes back in id order, so the stored 8 are not always the leads. One famous series lists its lead but not the second lead.

## Detect it again
Run a sample step and look at the counts in the step report. A class that is missing shows as a famous title that cannot be found.
