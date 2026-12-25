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

## Check the first screens with real images
White and black stand-ins in `e2e/film-images.spec.ts` test contrast. Neither tells you whether a control covers a face. The first designer check with real posters and backdrops raised 14 findings that the suite missed. One poster appeared twice on the same screen. A shade on My list looked like a grey band.

After rollout, take screenshots with real data on a phone and a laptop. Check that each screenshot shows the requested state, not the screen before it. Ask for a designer check. Repeat each affected view with the same film after the fix.

## Record the scroll position
Give the viewport size and scroll position in the screenshot brief. Use `scrollY = 0` for the first screen. Before changing a crop, check a second screenshot of the same picture at the same size. On a 390 px phone, a face looked cut off. The picture pixels matched when shifted by 88 px. The page had scrolled. The crop was right.

The mood control did cover a face in the unscrolled view. Limit its width on a phone instead of moving every picture. The limit in `src/styles/screens.css` is `8.5rem`.

## Check the boundary
`git diff --name-only ccb4071 e83ef2a -- src/server src/engine src/db src/data src/app/api` is empty. Use the actual base and tip next time. Require the strict arm E guard on the frozen catalogue to give identical picks too. The diff checks files; the guard checks answers. Neither checks whether a spec quietly allowed more room.
