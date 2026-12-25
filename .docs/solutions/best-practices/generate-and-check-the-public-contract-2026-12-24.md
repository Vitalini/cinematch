---
title: Generate and check the public contract
module: public-api
date: 2026-12-24
problem_type: best_practice
component: service_layer
severity: medium
applies_when: "Changing a versioned public route or its documentation"
tags: [openapi, schemas, compatibility]
---

# Generate and check the public contract

**Lesson:** generate the description from the route schemas and keep an independent copy of what callers could rely on.

## Practice
Generate `docs/openapi/public-v1.json` from the operation table, schemas and error definitions. Compare it with the served description. Match each route file to its method and operation. A generated file alone cannot catch a breaking change: the same edit can change the route and the file together.

In `src/server/public/__tests__/contract.test.ts`, compare against `public-v1.frozen.json` before updating it. Review additions too. A new optional input is compatible. Making it required is not.

## Detect it again
Plant one difference at a time in a copy. Remove a field, rename it, change its type, tighten a limit or remove an error status. Require the checker to identify the exact path and change. Check that new wording and optional inputs pass.

Read examples from the description and README, not from a second set of test requests. Check operation coverage. Run every documented call against the server in `e2e/public-api.spec.ts`.
