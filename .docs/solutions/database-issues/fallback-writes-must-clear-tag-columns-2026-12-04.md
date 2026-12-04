---
title: Fallback writes must clear tag columns
module: data
date: 2026-12-04
problem_type: logic_error
component: service_layer
severity: high
symptoms:
  - "Zero-shot writes retained family columns from an overwritten tag row"
root_cause: logic_error
resolution_type: code_fix
tags: [database, tags, transactions]
---

# Fallback writes must clear tag columns

**Lesson:** replacing a source must clear its source-specific columns. Apply a bulk tag file in one transaction.

## Cause
Zero-shot writers could replace mood values while retaining the tag row's family columns. The stored row then mixed fallback values with fields from the better source.

## Fix
The zero-shot conflict update in `src/data/axes/zero-shot.ts` includes family, tag age and known fields, so an overwritten row stops counting as tagged. `applyTags` in `src/data/axes/tagfile.ts` wraps all chunks in one transaction; a failure applies none.

## Detect it again
Check replacement of an existing tag row, not only insertion of a new fallback row. The fixes left frozen picks and the top 20 with scores byte-identical.
