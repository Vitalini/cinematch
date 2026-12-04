---
title: Scope recomputes against changing genre trees
module: data
date: 2026-12-04
problem_type: logic_error
component: service_layer
severity: medium
symptoms:
  - "A fresh genre tree changed films outside the animation work"
root_cause: logic_error
resolution_type: code_fix
tags: [catalogue, taxonomy, reproducibility]
---

# Scope recomputes against changing genre trees

**Lesson:** scope a recompute to the intended rows and save the external tree used for that run.

## Cause
The clean cached tree reproduced all 12,000 stored films. A later tree had 441 rather than 438 genres, with 5 moved genres. Recomputing against it would change 25 primary genres and 25 additional bucket lists unrelated to the animation change.

## Fix
The genres step updates films carrying the animation bucket and films on the explicit id list. Other films keep their stored buckets. The step saves the tree and run date and reports changes since the saved tree.

New films use the tree from their addition; other films retain the tree from their build. This is a documented limit, not a globally uniform taxonomy snapshot.

## Detect it again
On the scoped run, 0 films changed outside scope and 0 of 12,000 films needed re-embedding.
