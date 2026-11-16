---
title: Rank by the request first, taste second
module: engine
date: 2026-11-16
problem_type: logic_error
component: service_layer
severity: high
symptoms:
  - "'a courtroom drama' returned no courtroom film for a user with a profile"
  - "A bare mood request with a profile lost 0.467 mood precision to 0.100"
root_cause: logic_error
resolution_type: code_fix
tags: [ranking, personalisation, weights]
---

# Rank by the request first, taste second

**Lesson:** a taste term that is only weighted against the request will override the request for anyone with a profile. Make the request select the candidates, and let taste order them.

## Cause
For "a courtroom drama" with a profile, taste weighed 0.29 and mood 0.38. The picks scored 0.87-0.90 on taste and 0.55-0.62 on the topic, so none was a courtroom film. With no profile all 5 were. The retrieval vector also mixed taste in at 0.75.

## Fix
- Content request (seed, genre or topic word, free text with no mood): content weighs 0.6, taste 0.05 (a tie-breaker), the retrieval vector is the request's own vector, and no taste pick is forced in. Result: 5/5 with or without a profile.
- Bare mood: retrieve by mood only, keep the 30 films with the best score without the taste term, widen to 90, then to all candidates only if fewer than k picks remain. Inside the set taste weighs 0.1. Mood precision with a profile went from 0.100 to 0.400 (0.467 with no profile).
- A taste pick may come only from the well-fitting set. Property tests check that every pick comes from the set.

## Not enough
Ranking the top by the mood component alone scored 0.208: that component is noisy at the top. Rank "fits well" by the score without taste.

## Detect it again
Run each request set both with and without a profile. A gap between the two is the symptom.
