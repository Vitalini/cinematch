---
title: Check a restyle against the chosen look and the unchanged ranking
module: tests
date: 2026-12-24
problem_type: best_practice
component: testing_framework
severity: medium
symptoms: []
root_cause: inadequate_documentation
resolution_type: test_fix
tags: [review, screenshots, ranking]
---

# Check a restyle against the chosen look and the unchanged ranking

**Lesson:** check the pictures before code review. Prove separately that the restyle left the picks alone.

## One round
Afterglow used 98 pictures: 23 states at two sizes in both themes, plus six narrow views. Wait for fonts and decoded pictures with motion off. Compare against the chosen direction and its recorded exceptions, not against the old interface.

Rank concrete defects. Name the picture, element, expected value and actual value. Change nothing during this pass. Check each finding against the picture and the code before fixing it. Capture the affected states again and record a result for every line. Of the 18 findings, the quieter list order kept a 1 px line because the selected view lost contrast without it. Carry remaining differences into review, not another round.

## Check the boundary
`git diff --name-only ccb4071 e83ef2a -- src/server src/engine src/db src/data src/app/api` is empty. Use the actual base and tip next time. Require the strict arm E guard on the frozen catalogue to give identical picks too. The diff checks files; the guard checks answers. Neither checks whether a spec quietly allowed more room.
