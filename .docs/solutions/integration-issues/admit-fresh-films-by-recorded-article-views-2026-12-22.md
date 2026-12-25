---
title: Admit fresh films by recorded article views
module: catalogue
date: 2026-12-22
problem_type: integration_issue
component: service_layer
severity: medium
symptoms:
  - "Per-article reads returned 429 and a month of releases timed out"
root_cause: integration_error
resolution_type: code_fix
tags: [wikipedia, wikidata, pageviews]
---

# Admit fresh films by recorded article views

**Lesson:** fix the admission rule before seeing candidates and preserve the responses that determined the cutoff.

## Cause
The REST endpoint refused requests after about ten consecutive reads. The plain Wikidata month query hit the 60-second deadline. A historical date cannot move the live views window back in time.

## Fix
- In `src/data/wikipedia/views.ts`, request `prop=pageviews` for 50 titles at a time. Honour `Retry-After`. Cache by title and end day.
- In `src/data/wikidata/queries.ts`, isolate releases with `WITH { ... } AS %released`. May 2023 took seven seconds.
- Use the median views of stored fresh films rounded to the nearest thousand. Cap it at the November 2026 rank-1,000 article's views rounded down to thousands.
- Run `npm run fresh:refresh -- --floor-report` before admission. The median for 226 films was 53,863. Commit 54,000 as the floor before inspecting the 56 additions.

## Retry a refused release refresh with fresh answers
A failed request can reuse earlier answers. A failed completeness check cannot: the cached partial answers made every retry that day fail. Discard that run’s cache on refusal. Publish the lists together only after the checks pass.

In `src/data/releases/refresh.ts`, keep a film’s earlier count and its day together when its new count is missing. Zero is a count. Without a complete week, keep the previous views date and leave the step pending. In `refresh.test.ts`, retry a refused run the same day and let one film miss its count while another advances.

Measure cold and warm requests. The server returned counts for at most five uncached articles per answer. The same 50 articles took ten requests, then one. Two full runs took 91 and 147 requests. The release budget rose from 120 to 180 including retries.

## Detect it again
Run `npm test -- views.test.ts queries.test.ts fresh.test.ts`. Check the last counted day. On 2026-12-23 only 29 days had counts. A past `--day` against the live API shortens the sum or leaves no counts. Replay recorded responses instead.
