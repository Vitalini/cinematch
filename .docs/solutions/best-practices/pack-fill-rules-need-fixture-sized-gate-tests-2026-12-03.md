---
title: Pack fill rules need fixture-sized gate tests
module: server
date: 2026-12-03
problem_type: best_practice
component: testing_framework
severity: medium
symptoms: []
root_cause: inadequate_documentation
resolution_type: test_fix
tags: [fixtures, packs, regression]
---

# Pack fill rules need fixture-sized gate tests

**Lesson:** move the pack fill rule into the gate, even when the fixture cannot represent a full pack. State the remaining coverage limit.

## Practice
- The fill rule originally existed only in a scratch script.
- `themes.test.ts` now runs it in the gate, with pack size as a parameter.
- The fixture has no genre with 24 primary-genre films. The test sizes each pack to the available primary-genre films.
- The test checks that those films come first and that a pack of that size contains nothing else.
- With one more slot, the pack takes the first film from the wider genre group.

## Detect it again
Run the gate test for the fixture-sized rule. The full 24-film case and the real-catalogue exceptions remain scratch checks, not coverage supplied by this test.
