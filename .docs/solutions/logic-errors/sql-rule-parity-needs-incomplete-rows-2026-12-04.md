---
title: SQL rule parity needs incomplete rows
module: server
date: 2026-12-04
problem_type: logic_error
component: service_layer
severity: high
symptoms:
  - "The SQL child rule admitted a row that the in-memory rule rejected"
root_cause: logic_error
resolution_type: code_fix
tags: [sql, suitability, parity]
---

# SQL rule parity needs incomplete rows

**Lesson:** test both implementations of a rule with incomplete rows, not only complete catalogue data.

## Cause
The SQL child rule treated a missing tag age as zero and admitted a film rejected by the in-memory rule. No current catalogue film exposed the defect.

## Fix
`src/server/candidates.ts` requires both the family value and tag age before selecting the tagged branch. Otherwise it uses the untagged rule.

## Detect it again
`src/server/__tests__/candidates.test.ts` compares SQL candidates with the engine rule, including a row with a family value but no tag age or rating age. Frozen picks and the top 20 with scores stayed byte-identical after the fix.

## See also
For the safety threshold, see `independent-age-check-needs-a-safety-margin-2026-12-04.md`.
