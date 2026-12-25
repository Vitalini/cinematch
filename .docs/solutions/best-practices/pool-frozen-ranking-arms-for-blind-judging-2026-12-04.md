---
title: Pool frozen ranking arms for blind judging
module: evaluation
date: 2026-12-04
problem_type: best_practice
component: testing_framework
severity: high
symptoms: []
root_cause: inadequate_documentation
resolution_type: test_fix
tags: [evaluation, ranking, coverage]
---

# Pool frozen ranking arms for blind judging

**Lesson:** pool unlabelled pairs from frozen ranking arms and hide their origin during judging. Report coverage beside precision.

## Practice
- Arms A through D freeze the original catalogue, added films, tags and new rules as separate files. Guards compare picks and a separate top-20 file with scores.
- `src/eval/arms.ts` pools request-film pairs without existing labels. Judging input identifies neither the arm nor the hidden controls.
- The two rounds judged 650 pairs. The first round's control agreement, 53 of 60, remained binding; the second round was report-only.
- An unlabelled pick counts as a miss. Old mood labels gave arm D both precision and coverage of 0.475; that is not a quality measurement of all picks.
- Pooled coverage was 1.000 in every arm and set. The pooled labels remain provisional, from one blind judging pass per pair.

## When the judge changes
In the fresh-film comparison, D already had labels. Only the F side needed new mood labels. A stricter new judge could look like a worse ranking even with complete coverage.

Hidden controls check agreement with old labels. Round 3 passed at 52/60 against a minimum of 48. Round 4 scored 50/60 on the same controls. Neither result compares the two judges on the new pairs.

For the next comparison, pool **all** top-five pairs from both arms, including previously labelled pairs. Remove duplicates and hide the arm. Have one judge label every pair. Check that both scores use that same label set, not just that each pair has some label.

## Follow the tags back to their source
A different model id is not enough. Choose a judge from a different model line than the tagger whose tags select films. A shared bias need not work against a new rule. The same tags helped choose both the ranked films and the fresh card, so a judge that repeats the bias can reward the rule too.

Arm G's judge shared a line with a second tagger that checked samples and ages but supplied no selection tags. It could still share a line with earlier labels. Agreement on 51 of 60 controls is not proof of correctness. Record that limit beside the frozen settings in `g-rule.json`.

Before freezing settings, check availability with only “Reply with OK”. Record the probe as a deviation if it was not in the plan. Do not send a film or a request as the probe.

## Detect it again
Check frozen files, hidden control agreement and coverage before reading score changes as quality changes.

## See also
For missing labels, see `golden-set-discipline-2026-11-16.md`. For unchanged paths, see `freeze-ranking-baseline-before-engine-change-2026-12-02.md`.
