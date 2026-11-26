---
title: Add a new kind of title without moving the recommendation scores
module: catalog
date: 2026-11-25
problem_type: best_practice
component: database
severity: medium
symptoms: []
root_cause: inadequate_documentation
resolution_type: code_fix
tags: [schema, series, regression, checksum]
---

# Add a new kind of title without moving the recommendation scores

**Lesson:** keep a new kind in its own tables, prove the old tables did not change, and keep it out of the pickers with a test.

## Steps
- Series live in `tv_series` and `tv_series_watch`. The ranking reads only `film`, so scores cannot move.
- A checksum (md5) over the film, text, embedding and mood tables, and the stored people and genres, is taken before and after the series step. It matched, and the film count stayed at 12,000. A unit test runs the same check around the step.
- New rows in shared tables (people, genres) are inserted with `on conflict do nothing`, so existing rows keep their values.
- Tests assert series never appear in `/recommend` or in the film pickers.
- Series have no plot text, embedding or mood, so they get a muted cover in their genre hue and stay out of the picks.

## Detect it again
Rerun the golden evaluation after the change. The engine score should be the same as before.
