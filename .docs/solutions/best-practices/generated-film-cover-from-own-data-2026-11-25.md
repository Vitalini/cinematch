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

## One scene per film, with one list exception
Afterglow uses scenes instead of the old covers. The film id seeds the drawing. Genres weight the choice of 16 families with four compositions each. The first version repeated a family and composition in 5 of 192 neighbouring pairs.

`listShots` in `src/components/film-art.ts` walks the list in order. If any earlier film took that pair, try the next composition of the same family, wrapping at four. When all four are taken, keep the film's own. The set lives only for that call. Opening another pick cannot change the picture. Reordering the list can.

## Put a limit on drawing
`FilmArt` paints the ground colours first and draws the image only near the screen. A hidden card has no box in view and draws nothing. Count decoded pictures too: at most six on the first screen of picks.

At 390 × 844, pixel ratio 2 and a fourfold CPU slowdown, the worst of 96 films took 3.0 ms to build and 35.2 ms from setting the source to decode. `e2e/art.spec.ts` limits the decode to 100 ms, and the build to 10 pieces of fixed work instead of a time. A list of 30 rows drew 91,621 bytes on the first screen against 400,000 allowed. Measure that screen, not the size of one drawing.

## Do not leave the ground in place of a picture
Three small rectangles of colour beside New releases were the finished design. Beside real posters, they looked like pictures still loading. The problem showed on a phone and on a laptop. The row leads to a shelf, not to three films. Give it a text label instead.

In `src/components/ReleaseShelf.tsx`, `Way` shows the name, the value and a down arrow. In `e2e/new-releases.spec.ts`, check that the button has no other children and stays at least 44 px high.

## Detect it again
Render a long title on a narrow card. The contrast test does not see layout, so check wrapping by eye or with a screenshot.
