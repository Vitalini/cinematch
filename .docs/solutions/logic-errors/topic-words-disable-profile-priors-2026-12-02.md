---
title: Topic words disable profile priors
module: engine
date: 2026-12-02
problem_type: logic_error
component: service_layer
severity: high
symptoms:
  - "The explicit film-noir request changed with the birth year at every tuned weight"
root_cause: logic_error
resolution_type: code_fix
tags: [ranking, parser, priors]
---

# Topic words disable profile priors

**Lesson:** mood focus does not mean an implicit request. Topic words must disable profile priors even when the parser also finds a mood.

## Cause
The parser read "a black-and-white film noir" as a query vector with the dark-gritty mood and a tone target. Applying age priors to every mood-focused request made the explicit-query equality property fail at every tuned weight.

## Fix
- `namesTopic` in `src/server/parse-text.ts` removes constraint phrases, feel words, connectives and mood words. Any word left is a topic.
- Age priors apply only with no topic words. The suitability filter for minors still applies to every request.
- About priors also stay off for topic words, named genres and seeds.
- Explicit genre requests keep a matching film even if it also has a never genre. A seed lifts its own genres from the never list.

## Detect it again
Compare explicit requests with and without priors. Keep the fixed query set: the age fix did not add an easier explicit query to the evaluation.
