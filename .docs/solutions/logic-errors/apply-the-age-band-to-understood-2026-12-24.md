---
title: Apply the age band to what the server understood
module: public-api
date: 2026-12-24
problem_type: logic_error
component: service_layer
severity: high
symptoms:
  - "A hidden film changed the answer without appearing in it"
root_cause: logic_error
resolution_type: code_fix
tags: [privacy, age-band, parsing]
---

# Apply the age band to what the server understood

**Lesson:** check every field that tells the caller what the server recognised. Hiding the film from the picks is not enough.

## Cause
A word found only in a hidden film made a request look familiar. The first fix excluded hidden films from the word lookup. A second review, limited to privacy and age, found five ways to recognise a film outside the band: a person, an alternate title, a title with a date, a word and a match by meaning.

## Fix
- Use the same admitted films for recognition and for picks. When only a refused film explains the text, answer `unclear`. Keep only fields the caller supplied in `understood`. Even a year inferred from a title or a list of dropped words gives information away.
- Resolve a missing `ageBand` to `16_17` before filtering. The old filter allowed a minimum age of 17 while the label said `16_17`. Send the default through the same code as an explicit value. Only `assumed` differs.

## Detect it again
In `src/server/public/__tests__/`, compare hidden with absent in `separation.test.ts` and check each band across all five operations in `band.test.ts`. Check the five texts in `recommend.test.ts`. In `films.test.ts`, compare status and answer bytes with and without the explicit default, changing only `assumed`.
