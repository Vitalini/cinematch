---
title: Ignore rules and pre-commit scans must be anchored and complete
module: repo-hygiene
date: 2026-11-16
problem_type: convention
component: infra
severity: medium
symptoms:
  - "Files under src/data/ were ignored by the rule meant for data/"
  - "Renamed staged files skipped the personal-data scan"
tags: [gitignore, pre-commit, secrets, public-repo]
---

# Ignore rules and pre-commit scans must be anchored and complete

**Lesson:** in a repository that will be public, an ignore rule that is too wide hides source from review and scans, and a scan that misses a change type lets content through.

## Cases
- An unanchored `data/` ignored `src/data/` too. Anchor it: `/data/`.
- A hook that listed staged files with `--diff-filter=ACM` skipped renamed files (`R`). Include `R` (for example `ACMR`), so a rename with edits is scanned.

## Detect it again
- `git check-ignore -v <path>` for every source folder whose name matches an ignore rule.
- Test the hook: stage a renamed file that contains a planted fake secret and expect a failure.
