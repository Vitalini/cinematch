---
title: Title search for about 15,000 titles without a database extension
module: search
date: 2026-11-25
problem_type: logic_error
component: service_layer
severity: medium
symptoms:
  - "Searching a director's surname returned short look-alike titles first"
  - "A one-letter word after an article matched much of the catalog"
root_cause: logic_error
resolution_type: code_fix
tags: [search, ranking, normalisation, trigram]
---

# Title search for about 15,000 titles without a database extension

**Lesson:** an in-process index with JavaScript normalisation and ranking tiers is fast enough and needs no extension. Two ranking rules matter: a person match beats a fuzzy title match, and a one-letter word never prefix-matches.

## Design (`src/server/search.ts`)
- Built once per server process at start (`warmUp`), from titles and person names.
- Normalisation: lower case, accents and marks removed, ø/ł/æ/œ/ß folded, `&` read as "and", apostrophes dropped, other punctuation as spaces, a leading "the", "a" or "an" ignored.
- Tiers: exact, prefix, word, contains (3+ characters), then trigram similarity of at least 0.3 (4+ characters). Ties go to sitelinks, then id.
- Result on the full catalog: p95 about 6.4 ms over 20 queries at the HTTP handler.

## Findings
- A full person name typed correctly is a stronger match than a title one typo away. "kubrick" returned "Brick" and "Kick" first. Person hits now rank after exact, prefix, word and contains title hits, and before fuzzy title hits.
- After the article is dropped, "a b" or "the x" leaves one letter. As a prefix it matched half the catalog. A one-letter word no longer prefix-matches.

## Known limits
- Stripping combining marks merges some non-Latin characters (ガ and カ).
- The index took about 28 MB on a synthetic 15k-title, 70k-name catalog, above the 5-10 MB estimate.

## Detect it again
Keep ranking tests for a person's surname and for article plus one letter.
