---
title: Deliver complete input without changing batch shape
module: tagging
date: 2026-12-04
problem_type: best_practice
component: testing_framework
severity: high
symptoms: []
root_cause: inadequate_documentation
resolution_type: test_fix
tags: [tagging, delivery, validation]
---

# Deliver complete input without changing batch shape

**Lesson:** split delivery, not the statistical batch. Require a complete read record before accepting tags.

## Practice
- Full-plot batches reached about 20,000 words; one command output was cut at about 10,000 tokens.
- The retry kept 38 films and 2 hidden anchors per batch. Longer input did not change the drift and laziness rules.
- Parts contain at most 14,000 characters and end with a numbered end marker. The journal records each part read by the saving session before the save.
- A missing read record blocks saving and scoring. Previously accepted batches without the record were void under a delivery-only rule declared before scoring, regardless of their tag values.
- Discarded rows retain their hashes. First-pass delivery remains unverified; those rows remain only for films marked known in that pass.

## Detect it again
Check every accepted batch for every required read line. The retry finished with complete records for 107 of 107 batches; do not substitute smaller batches for complete delivery.
