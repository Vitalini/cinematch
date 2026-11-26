---
title: Truncating text without the end token collapses long texts onto one vector
module: embeddings
date: 2026-11-16
problem_type: logic_error
component: service_layer
severity: high
symptoms:
  - "369 long film texts, mostly famous films, had cosine about 0.97 to each other"
  - "Nearest neighbours of a film were unrelated (a crime epic, a boxing sequel and an action film looked alike)"
root_cause: logic_error
resolution_type: code_fix
tags: [embeddings, tokenizer, truncation, bge]
---

# Truncating text without the end token collapses long texts onto one vector

**Lesson:** when a text exceeds the model's token limit, cut the tokens to fit and keep the end token. A cut that removes the end token produces vectors that no longer describe the text.

## Symptom
Pairwise cosines sat in a narrow band, which first looked like a weak model. The real fault was local: 369 texts over 512 tokens collapsed onto nearly one vector (cosine 0.97 between three unrelated films).

## Cause
The pipeline cut long texts at the limit and dropped the end token with the excess. The model pools over the sequence, so the truncated inputs shared the same degenerate tail.

## Fix
Truncate the content tokens to `limit - 1` (or `limit - number of special tokens`) and append the end token. After the fix the nearest films were content neighbours.

## Detect it again
- Count texts whose token length reaches the limit. Compare their mean pairwise cosine with the catalog's. A group that is far tighter than the rest is broken.
- Add a test: embed one text of 2x the limit and one short text; the long vector must differ from a second, different long text.
