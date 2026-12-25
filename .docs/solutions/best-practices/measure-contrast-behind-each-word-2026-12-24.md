---
title: Measure contrast on the pixels behind each word
module: ui
date: 2026-12-24
problem_type: best_practice
component: frontend_stimulus
severity: medium
symptoms: []
root_cause: inadequate_documentation
resolution_type: code_fix
tags: [contrast, scenes, accessibility]
---

# Measure contrast on the pixels behind each word

**Lesson:** a pair of colour tokens cannot tell where a word lands on a picture. Size the shade from the worst pixel under the words.

## What moved
- On Tonight, “fits” crossed the moon at 1.96:1. The first fix held 76% night through 65% of the ellipse.
- On the phone in the light theme the first words crossed the lit sign at 3.13:1. The straight shade starts at 118 px and reaches its full 75% shade at 138 px.
- Opening the chooser again over existing picks moved the picture without moving the words far enough down it. Contrast fell to 1.1:1. Give the results the same offset into the shade as under the folded request.

## Detect it again
In both themes, wait for the picture and fonts. Save each word's bounds and computed colour. Hide the ink and shadows without moving the text. On the resulting screenshot, compare each background pixel with the same pixel painted with the ink. Fail below 4.5:1. Require words outside the header so an empty scene cannot pass.

`e2e/open-film.spec.ts` checks real picks, then forces the picture to all white and all black. Keep the check after reopening the chooser too. The extremes test the shade; reopening tests its position.

2026-12-25: Hiding the ink for the background shot can start a colour transition. A second reading then catches a control halfway back from transparent and reports faint text. In `e2e/contrast.ts`, turn transitions off while hiding the ink. Remove the temporary style and finish any colour transitions before reading again. This measures the resting colour the page supplies. It changes neither that colour nor the background to make the check pass.
