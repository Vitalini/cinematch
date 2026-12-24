---
title: Check each screen claim against the running interface
module: ui
date: 2026-12-24
problem_type: best_practice
component: ui
severity: medium
symptoms:
  - "The instructions promised posters and a profile backup that the screens did not offer"
root_cause: inadequate_documentation
resolution_type: documentation_update
tags: [documentation, copy, review]
---

# Check each screen claim against the running interface

**Lesson:** for each promise in the README or interface text, find the screen and the control or value that fulfils it.

## What drifted
The README, setup comments and credit text still described posters and a rating badge on cards. The cards had neither. A film with votes showed the optional rating and credit in its details. The changelog listed a profile backup on You. There was no backup action there.

## Review
- Read the README and `.env.example` beside a card and its open details. Check a film with a rating and one without.
- Follow each action named in the changelog on the screen it names. A control in Admin does not count as a control on You.
- Read the strings in `src/i18n/en.ts` with zero, one and several results. A single pick needs neither a range nor a plural.
