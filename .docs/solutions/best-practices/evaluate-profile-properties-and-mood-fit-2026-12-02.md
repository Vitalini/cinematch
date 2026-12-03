---
title: Evaluate profile properties and preserve mood fit
module: engine
date: 2026-12-02
problem_type: best_practice
component: testing_framework
severity: high
symptoms: []
root_cause: inadequate_documentation
resolution_type: test_fix
tags: [evaluation, personalisation, mood]
---

# Evaluate profile properties and preserve mood fit

**Lesson:** evaluate personalisation with properties across requests, not a preferred list of titles. A family lean also needs a floor on requested-mood fit.

## Practice
- Age evaluation checks suitability, explicit-query equality and family-leaning top picks. P4 requires family-leaning top-five picks when a child's top 30 contains at least five such films.
- About evaluation checks never genres, explicit equality, loved-genre share and the intensity ceiling.
- A10 requires at least 0.60 family-film share for Kids-only generic picks. A11 requires an increase when Kids is added to other company. A12 checks the kids reason line.
- A13 requires mean requested-mood fit of at least 0.90 of the same answers without Kids.

## Not enough
At `aboutKids = 0.15`, family-film share reached 0.97, but retained mood fit fell to 0.894. A family-share check alone would accept that loss. The chosen 0.05 retained 0.939 of the fit and reached 0.70 family share; 0.03 passed the share floor without margin.

## Detect it again
Run `npm run eval:age` and `npm run eval:about`. Keep the property checks alongside example picks.
