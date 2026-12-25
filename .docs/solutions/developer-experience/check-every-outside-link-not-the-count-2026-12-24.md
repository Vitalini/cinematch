---
title: Check every outside link instead of counting links
module: tests
date: 2026-12-24
problem_type: developer_experience
component: testing_framework
severity: medium
symptoms:
  - "A fifth valid outside link broke the About page spec"
root_cause: logic_error
resolution_type: test_fix
tags: [browser, links, assertions]
---

# Check every outside link instead of counting links

**Lesson:** assert the rule for each link unless the number itself is a requirement.

## Cause
The About page gained a valid fifth outside link. The browser spec expected four and failed before it checked any attributes. The regular gate runs unit tests. Only the full gate adds the browser specs, so the stale count surfaced late.

## Fix
The immediate change in `e2e/picks.spec.ts` raised the count to five. That leaves the same problem for the next link. Prefer a nonempty set and check every match. If a particular destination is required, name it separately.

## After a rebase
Check what the base already fixed. The change from four to five was in `c01cf2e`, before Afterglow. Restoring the old assertion would lose that fix.

The same check applies to `package.json`. Resolve a conflict by keeping both independent changes: here the base's new `setup:fixture` command and the scene and screenshot scripts. Regenerate the lock file from the merged manifest rather than taking either lock file whole. Check the resulting scripts against both branches.

## Detect it again
Add a valid link: the check should still pass. Point one back at the app or remove `target="_blank"` or `rel="noopener noreferrer"`: it should fail on that link. Remove all matches too, so an empty loop cannot pass.
