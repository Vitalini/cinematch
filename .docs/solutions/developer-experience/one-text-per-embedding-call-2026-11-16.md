---
title: Embed one text per call with quantised weights
module: embeddings
date: 2026-11-16
problem_type: developer_experience
component: service_layer
severity: medium
symptoms:
  - "The same text gave a different vector depending on its batch-mates (up to 0.007)"
root_cause: logic_error
resolution_type: code_fix
tags: [embeddings, quantisation, reproducibility, q8]
---

# Embed one text per call with quantised weights

**Lesson:** a q8 model quantises activations per call, so a batched vector depends on the other texts in the batch. One text per call gives reproducible vectors.

## Details
- Difference seen: up to 0.007 between the same text embedded in different batches.
- One text per call was also faster on CPU, because there is no padding.
- Database writes can still go in batches (32).
- Resume by text hash, so a rerun re-embeds only changed texts.

## Detect it again
Embed a sample alone and inside a batch; the max absolute difference must be 0.
