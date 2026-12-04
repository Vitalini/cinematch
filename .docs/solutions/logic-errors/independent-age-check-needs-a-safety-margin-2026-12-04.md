---
title: An independent age check needs a safety margin
module: engine
date: 2026-12-04
problem_type: logic_error
component: service_layer
severity: high
symptoms:
  - "Two With-kids picks passed the tag rule but failed the independent age property"
root_cause: logic_error
resolution_type: code_fix
tags: [suitability, evaluation, safety]
---

# An independent age check needs a safety margin

**Lesson:** when an independent safety estimate fails the property, tighten the product rule without changing labels or evaluation limits.

## Cause
Two picks had family tags, minimum age 8 and intensity 3, but the second tagger estimated age 10. Both failed the With-kids property.

## Fix
For an unknown viewer age, the maximum tag age fell from 8 to 7. The approximately one-year margin reflects the measured age disagreement of 1.1 to 1.3 years. The property still fails above a second-tagger age of 9; child profiles still use the child's real age.

New picks received independent ages and blind labels. Existing ages, labels and thresholds did not move. The final property found 0 of 120 picks above the limits. Estimated ages are not parental controls.

## Detect it again
Check picks against the independent ages, not only the tags that admitted them.

## See also
For the earlier fallback signal, see `strict-family-signal-for-every-kids-path-2026-12-03.md`.
