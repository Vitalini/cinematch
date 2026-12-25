---
title: Give an age rule one source and list every lookup
module: age-rules
date: 2026-12-25
problem_type: best_practice
component: service_layer
severity: high
symptoms:
  - "The picks refused a film, and Search and the title picker still named it"
root_cause: logic_error
resolution_type: code_fix
tags: [age, safety, search]
---

# Give an age rule one source and list every lookup

**Lesson:** a rule that only the main path follows is not a rule. Decide it in one function, and test it against a list of all the places that can name a film.

## Cause
The picks applied the age rule in their query. Search, a person's films, the title picker, "Films like this", a typed title and the saved reason lines each had a path of their own to a title. None of them asked for the rule.

## Fix
`lookupRule` in `src/server/lookup-rule.ts` reads the year of birth and gives the set of films a lookup may name. The set comes from the same filter as the picks. A series carries no age data, so it is never in the set. When the year or the set cannot be read, the lookup fails; it never answers without the rule.

An image is a lookup too: the route of a film image answers 404 for a refused film before it reads the disk or asks the host.

## Detect it again
`src/server/__tests__/age-lookups.test.ts` asks each lookup as a child, a teenager, an adult and a person with no year. Add a new way to reach a title to that file in the same change. Keep the films the person marked: the rule hides a suggestion, not their own list.
