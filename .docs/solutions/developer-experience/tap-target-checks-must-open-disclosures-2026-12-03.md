---
title: Tap-target checks must open disclosures
module: tests
date: 2026-12-03
problem_type: developer_experience
component: testing_framework
severity: medium
symptoms:
  - "Moving filters behind a disclosure removed them from the 44 px check"
root_cause: test_isolation
resolution_type: test_fix
tags: [accessibility, disclosure, tap-targets]
---

# Tap-target checks must open disclosures

**Lesson:** open a disclosure before measuring the controls behind it.

## Cause
The typed request, "Find films", Runtime and Watching controls moved behind the filters row. The existing tap-target check no longer measured them.

## What was done
`e2e/tap-targets.spec.ts` opens the filters panel before checking its controls against the 44 px minimum.

## Detect it again
Check the open panel, not only the collapsed row. The full capture run measured rendered controls and found none below 44 px. Hidden controls were excluded, and radio labels served as the tap targets.
