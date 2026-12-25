---
title: Rehearse a single run on invented data
module: evaluation
date: 2026-12-24
problem_type: best_practice
component: testing_framework
severity: high
symptoms: []
root_cause: inadequate_documentation
resolution_type: test_fix
tags: [evaluation, fixtures, review]
---

# Rehearse a single run on invented data

**Lesson:** exercise the freeze, the blind pool and the score end to end on invented films and replies before the one run on the real catalogue.

## Make it fail
Change the fifth score by 0.000001 without changing a film id. The comparison must fail before judging and leave later gates “not run”. Give a part two invalid replies. The round is void, not a score of zero. Keep the attempts, start with a new key and never mix labels. A second void ends the experiment without a score.

## Four checks before the lock
The fixes in `f466493` show what a successful run alone would miss:
- Refuse changed picks or a key that differs from its commit.
- Check the hash of an earlier saved reply when completing the round.
- Require the committed round record before another round or the first score.
- Recompute coverage and control agreement from the labels. Both must pass and match the recorded round.

## Settle both readings
List both readings before locking the code. In Arm G the report could count requests only where a set of 30 or 90 supplied a card, or all requests. The code counts all 92 in each denominator. The list of untagged ranked fresh films could cover every frozen query or just the three scored sets. It uses the scored sets. The old mood set gets a card count only.

Lock each choice with an example. Keep reporting choices out of the verdict. If the readings differ, the pre-registered plan decides: a query without a card contributes zero to the effect, not a missing row, even when the precision report covers only pooled queries.
