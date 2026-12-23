---
title: A generated cover makes a film card look finished without posters
module: ui
date: 2026-11-25
problem_type: best_practice
component: frontend_stimulus
severity: medium
symptoms:
  - "Cards with no poster look empty"
  - "Titles on a generated cover wrap to three characters per line"
root_cause: inadequate_documentation
resolution_type: code_fix
tags: [css, container-queries, contrast, cover-art]
---

# A generated cover makes a film card look finished without posters

**Status (2026-12-23):** the generated covers were removed from the interface. The contrast test and the pitfall below still hold for any generated artwork.

**Lesson:** build the cover from the film's own data and prove the title contrast in a test. Do not size a container's own padding in container units.

## Design
`src/components/cover-art.ts` maps data to a cover:
- Primary genre picks the hue family.
- Mood tone picks the cover: light films get a pale cover with ink type, the others a deep cover with cream type. Intensity sets the saturation.
- The film id seeds the gradient angle, a small hue drift and one of six motifs, drawn as inline SVG. The same film always gets the same cover.
- The lightness of both gradient stops is nudged until the title keeps 4.5:1.
- A unit test checks the 4.5:1 title contrast for every genre, tone and intensity combination. A new genre or palette change fails the test, not a reader.
- A stored poster takes the same frame.

## Pitfall
Container query units (`cqi`) give the size of the nearest container. An element that is itself the container cannot use them for its own padding. The padding collapsed and titles wrapped at three characters per line. Use percentages for the container's own padding, and `cqi` only on its children (`src/styles/cards.css`).

## Detect it again
Render a long title on a narrow card. The contrast test does not see layout, so check wrapping by eye or with a screenshot.
