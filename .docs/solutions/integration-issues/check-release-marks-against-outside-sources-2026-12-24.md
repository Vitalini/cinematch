---
title: Check release marks against outside sources
module: catalogue
date: 2026-12-24
problem_type: integration_issue
component: service_layer
severity: medium
symptoms:
  - "A limited opening counted as a festival and a future channel counted as current"
root_cause: integration_error
resolution_type: code_fix
tags: [releases, dates, sampling]
---

# Check release marks against outside sources

**Lesson:** record the first reported public day. A channel mark needs evidence that applies by the day of the run.

## Cause
The place parser treated every unfamiliar place as an event. It lost public days labelled “Limited”, “Theatres” or “Worldwide”. A future streaming statement also gave a film a streaming mark while it was still in cinemas.

## Fix
Keep the country in “United States (limited)”. Accept a public day without a country. Keep festivals, cities and venues separate. Retain a future statement but wait until its day to apply the mark. Ignore a box-office figure before the first release. A cinema mark does not prove a showing today.

## Detect it again
Freeze the list and seed before drawing films. Check dates and marks against independent sources and compare outside charts for omissions. The first draw contradicted one streaming mark. Fix the rule, not the limits. With a new seed fixed before the change, the second draw supported all 33 marks on 39 films.

Two gaps remain. A festival in the previous year can put the article outside the years searched. A festival day recorded with a country can pass as a public opening and move the film out of the window. Changing either rule needs another draw.
