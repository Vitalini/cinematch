---
title: Count changed picks by ranking the same request twice
module: picks
date: 2026-12-24
problem_type: best_practice
component: service_layer
severity: medium
symptoms:
  - "A different order can look like five changed picks"
root_cause: logic_error
resolution_type: code_fix
tags: [ratings, ranking, profiles]
---

# Count changed picks by ranking the same request twice

**Lesson:** to say which picks new ratings changed, change only the ratings. Count films, not positions.

## Comparison
Show the cards first. For the first set after a rating change, send `requestId` and `ratingsBefore` to `POST /api/v1/recommend/changed`. The server keeps the last 20 answered requests in memory. The log lacks the text vector, so replaying the log would not give the same input.

Restore the earlier ratings in a separate profile for the calculation. Rank with the same request, day and exclusions. Count the shown film ids missing from that result. Five films in reverse order count as zero. The comparison writes no recommendation log row and does not change the next picks.

## When to drop it
Hide the line if the comparison fails or a replacement breaks the set. Undo can restore it. On reset or deletion, `forgetAnswers()` drops only that profile's requests, including when the change comes from Admin.

## Detect it again
Compare the count with the difference between two known sets. Check the log before and after the comparison. Reset one of two profiles and check that only the other profile's answers remain.
