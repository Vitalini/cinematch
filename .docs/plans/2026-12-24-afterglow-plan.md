---
title: Afterglow Restyle - Plan
type: feat
date: 2026-12-24
origin: .docs/brainstorms/2026-12-22-redesign-requirements.md
artifact_contract: ce-unified-plan/v1
execution: code
---

# Afterglow Restyle - Plan

## Goal Capsule

- **Objective:** A person who opens CineMatch meets the evening before the controls. The film and the reason it was picked are the largest things on the screen, on a phone and on a laptop, in the dark and in the light theme.
- **Means:** One new token set, one typeface, one generated scene for each film, and one open film with four others beside it (KTD1, KTD2, KTD3).
- **Authority:** the owner decisions below, then this plan, then the chosen visual direction, whose values stand in the tables of this plan. The origin file still rules words, behaviour and states. This plan replaces its sections on colour, type, spacing and the card layout.
- **Stop conditions:** a unit needs a change in `src/server`, `src/engine`, `src/db`, `src/data` or `src/app/api`; the strict guard prints a different pick; KTD1 fails its cost check and the fallback fails too. Stop and report. Do not work around it.
- **Execution profile:** seven units in order, one work run each. Each run ends with a commit and `bash scripts/gate.sh` printing `PASS`. One branch, one large pull request, one review at the end. Nobody merges without an explicit instruction.

---

## Product Contract

### Summary

The restyle carries the Afterglow direction into every consumer screen. Functions, routes, data, ranking and test ids stay as they are.

### Owner decisions, already taken

- The direction is Afterglow as designed. Light exists.
- Dark is the default theme for a new visitor, whatever the device prefers. The visitor changes it with a button or on You (KTD7).
- A theme button stands in the header on every consumer screen: a sun while the page is dark, a moon while it is light.
- The film and its reason line are the heroes.
- Tokens and anatomy come from the chosen visual direction exactly. "Visual values" below holds them. Where the direction is silent, the plan extends the same language and says so.
- No new feature. No migration. No user interface framework.
- One large pull request with one review.

### Requirements

- R1. Every consumer screen uses the Afterglow tokens, type and shapes in both themes.
- R2. Every film has a picture with no key and no network. The same film always has the same picture.
- R3. After a request one film is open with its scene, title, facts, reason and three actions. The other films of the set are one press away.
- R4. On a phone of 390x844 the title, the reason, "Add to list" and all five thumbnails are visible with no scroll.
- R5. The strict guard prints identical picks. No file under `src/server`, `src/engine`, `src/db`, `src/data` or `src/app/api` changes.
- R6. Existing test ids keep their name and meaning. New ones may be added.
- R7. Text contrast is 4.5:1 or more in both themes, also over a scene. Large text (24 px, or 18.66 px bold) over a scene is 3:1 or more.
- R8. Targets are 44 by 44 px or more. Focus is visible. No page scrolls sideways at 390, 360 and 320 px. No capitals by style.
- R9. Motion runs only under `prefers-reduced-motion: no-preference`.
- R10. Pictures and fonts cause no layout shift.
- R11. Admin keeps its layout, text sizes and words.

### Scope boundaries

**In:** `src/styles`, `src/components`, `src/app/layout.tsx`, `src/app/theme.ts`, copy for new accessible names, icons and manifest colours, browser and unit tests of the interface, a screenshot script, README pictures, `NOTICE`, `CHANGELOG.md`.

**Out:** ranking, endpoints, stored data, request words, the public API, email, Admin redesign.

**Later:**

- TMDB backdrops (KTD4).
- The "New releases" shelf. Its screens are built after this work and reuse `FilmArt` and `FilmRow`.

### Differences from the chosen visual direction, each on purpose

| Direction | App | Reason |
|---|---|---|
| Layout changes at 980 px | 1000 px | The app, its tests and Admin share 1000. The approved sizes 390 and 1440 look the same. |
| Fields have no border | 1 px `--rule-strong` | Surface on page is 1.09:1 in light and 1.13:1 in dark. A field needs 3:1. |
| Chosen segment shown by fill only | Fill, weight 700 and a 1 px `--rule-strong` line | The fill is 1.23:1 in light and 1.14:1 in dark. |
| Rating words of 12 px at 380 px and below | 13 px, the icon hides | Only the tab labels go down to 12 px. |
| Scene shade ends early on a laptop | Stops move (KTD5) | At the right edge of the title column white art leaves 2.11:1. |

### Deviations found during the work

| Unit | Plan | Built | Reason |
|---|---|---|---|
| U1 | Weights 400, 540, 550, 620, 700, 720 | One more, 760, for the name of the app only | The design has this weight there |
| U1 | The font is loaded early | The head script asks for the Latin file with `document.fonts.load` | The build gives the file a new name each time, so a link tag cannot name it |
| U1 | `screens.css` is not in the file list | Four small edits there | The folded request no longer sits under a sticky bar, and the serif and its italic are gone |
| U1 | The shell is 1440 px wide | Admin content stays at 1100 px | Admin keeps its layout |
| U1 | About you head no taller than the Taste head | It was 24 px taller on a phone until U4, which closed it | The title now takes two lines. U4 gives it 29 px there, on one line |
| U2 | 16 palettes and at least four subjects for each genre family | 16 scene families with 4 compositions each, chosen by genre weights; colours mix the film's genre family and tone with the scene's own | More different pictures: a genre reaches many families, not one |
| U2 | One node | A box and an image | The grain lies over the picture, and the box keeps its colours until the picture comes |
| U2 | File list | Also `src/art/colour.ts`, `src/components/film-art.ts`, its test, and exports in `title-block.ts` | One place for the colour mix and for the picture map. The family and depth rules stay in one file |
| U2 | No new package | `esbuild` as a development dependency | `art.spec.ts` bundles the drawing code for its test page. The package was already installed through others |
| U2 | Choice by mood fits | Genre only | `FilmView` has no mood fits, and the server does not change |
| U2 | No two neighbouring picks share family and composition | 5 of 192 neighbouring pairs do (48 answers of the fixture catalogue, 12 moods). Over made-up films of one genre the rate is 3.7 to 5.8%, in the middle 4.4% | A picture depends on the film alone. The rule of one film, one picture wins over the rule for neighbours |
| U2 | On the 48-film sheet no two neighbours of one genre look the same | Seven and No Country for Old Men do: same family, composition and colours | Same cause. Open for a decision |
| U2 | KTD5 gives one shade for all text | Facts and other secondary text need the page colour at 87% or more, or stand on the plain page | On 640 scenes titles keep 6.06:1 or more, but secondary text falls to 3.01:1 at the laptop's 65% and to 4.43:1 at the phone's 80%. U3 builds it |
| U3 | A picture depends on the film alone | Inside one list of picks a card that would repeat family and composition of a card above it takes the next free composition of its family | Closes both open points of U2. Five picks have only four compositions of one family, so a fifth film of one family keeps its own |
| U3 | Page colour 80% at 68% of the scene on a phone; 65% at 56% of the width on a laptop | 94% at 68% on a phone. On a laptop the same shade from the left, and one from below: 90% at 80% of the height, full at 94% | Secondary text needs 87%. The four other films stand low on the right, where the shade from the left has ended |
| U3 | The night shade on top lies over everything on a laptop | It lies under the page colour | In the light theme the name of the app and the request line stand on the page colour and stay readable |
| U3 | File list | Also `layout.css`, `base.css`, `src/art/scene.ts`, `film-art.ts`, `FilmArt.tsx`, new `e2e/open-film.spec.ts` | The header over the scene, the composition of a list, and the geometry and contrast checks |
| U3 | Credits and the feel line on the card | Only in the detail, which is open at first | They stand there already, and the first screen keeps its height |
| U3 | Titles of 54 px on a phone | They go down to 40 px at 320 px | A word of twelve letters would be cut |
| U4 | Page titles of 38 px on a phone | About you has 29 px there | At 38 px the title takes two lines and the head grows past the Taste head |
| U4 | The taste line stands on one line | On a phone its sentence takes two lines of 20 px, 40 px in all | The sentence is 57 letters and its words do not change. All twelve moods still end above the dock |
| U4 | Theatre of 299 px in the light theme; on a laptop it fades from 72% down | 306 px in both. On a phone it ends in night. On a laptop the fade is only the last 9% | The page colour lay on the car like fog in the light theme |
| U4 | The question's shade is clear at 51 to 85% of its ellipse | Night at 76% up to 65% of the ellipse | The word "fits" crosses the moon and had a contrast of 1.96:1 |
| U4 | A laptop tile has a tint colour beside the icon colour | The tint is the icon colour at 7% | One colour set for each mood |
| U4 | The note under the taste line stays there | It stands under the moods | It would push the last moods under the dock |
| U4 | File list | Also `layout.css`, `admin.css`, new `Theatre.tsx` and `e2e/contrast.ts`, `design-rules.spec.ts`, `narrow.spec.ts` | Theatre and header; Admin keeps its lines and corners; the contrast check is shared; a focus ring over a picture has the night accent |
| U5 | The two sticky bars go | The Taste bar goes. The bar of About you stays | Continue must stay in reach of a form that is longer than the screen, and two specs hold it there |
| U5 | Row shade of the scene | The text has the shared 75% shade, which fades over 72 px above it. The gradient of the picture is 90% at the bottom and 45% in the middle | The gradient alone is too light behind the title; both at full strength hide the picture |
| U5 | Dark glass bar | Night with 9% of white, at 85% | Plain night cannot be told from the row |
| U5 | Two columns or one below the laptop | Two from 640 px | A row of 900 px has its words far apart on a tablet |
| U5 | (not in the plan) | The progress, the badge and the count stand under the rows | Above them a rating would move the rows |
| U5 | (not in the plan) | "Set from your About you answers" stands under Company in the limits panel | Over the moods it pushed two of them under the dock |
| U5 | File list | Also `cards.css`, `Tonight.tsx`, `TonightFilters.tsx`, `en.ts`, `about-you.spec.ts`, `taste.test.ts`, `tokens.test.ts` | The row and the rating are shared; the street picture leaves the page under a folded request, so the first screen of picks again decodes at most six pictures |
| U6 | Full suite at the end of the unit | The specs that U5 and U6 can touch, one file at a time, and the quick gate | The full suite uses ports that other work can hold. It runs once before the pull request |
| U6 | Pictures go to `data/shots/` | They go to `SHOTS_DIR`, by default the temporary folder of the system | A run leaves the repository clean |
| U6 | Rows with a picture on every list | History keeps text rows without a picture | Its rows have a bound of 88 px at 320 px, and a long list is read faster there |
| U6 | The action stands beside the title | Under 375 px it stands under the text | Picture, title and button do not fit side by side |
| U6 | (not in the plan) | A closed row cuts its title after two lines. The open row shows all of it | One fixture title of 48 is cut at 390 px. The row keeps its height |
| U6 | (not in the plan) | On My list the detail and the messages stand under the scene | Text on the picture needs the night shade |
| U6 | File list | Also `tokens.css` (`--text-row`, `--radius-crop`), `SeriesCard.tsx`, `playwright.shots.config.ts`, `search-honesty.test.ts`, `tokens.test.ts` | The size and the corner of the crop rows; a series is a row of Search |
| U6 | File list | Also `first-paint.spec.ts` | Its layout shift helper read a list that is always empty, so it could not fail. It is repaired, and the rows of Taste and My list are measured too: 0 |
| U7 | About you head no taller than the Taste head | Taller on a phone by its picture, 112 px, and at most one line of title | The first visit now opens on the street, as Tonight does |
| U7 | A row of Search cuts its title after two lines | Every title is whole, at 20 px with a tight line | One fixture title was cut. The picture, the title and the button still stand side by side at 390 px |
| U7 | Phone sign of the theatre | The night starts at 118 px and is full at 138 px | The first words of the question had 3.13:1 over the sign |
| U7 | Weights 400, 540, 550, 620, 700, 720, 760 | The labels of moods and facts take the nearest of these | No new weight for a difference of 10 to 20 units |
| U7 | Ink of facts over a scene | It stays `--night-ink` | A second white for the same place is no gain |
| U7 | The order of a list is quiet text | So it is, but the chosen view keeps a line of 1 px | Without it the chosen half has less than 3:1 against the other |
| U7 | File list | Also `en.ts`, `film-label.ts`, `not-found.tsx` and the pages of Search, My list and Taste | One line of facts and one width for all three lists |
| U7 | `npm run shots` runs every capture file | It runs the 98 pictures. `-- readme` runs only the README pictures | The README pictures are files of the repository and must not change with each run |

### Result of the visual acceptance

One round. Every line has its result.

| # | Defect | Result |
|---|---|---|
| 1 | The tuning note under open limits is unreadable in the light theme | Fixed. It stands on the page under the moods. `lighter.spec.ts` measures it in both themes |
| 2 | The words of a button that is off are too faint | Fixed with the fill `--cta-off`. The contrast check no longer skips such buttons |
| 3 | The folded request is cut under 360 px | Fixed. A short count, and the whole text for a screen reader |
| 4 | The question crosses the lit sign on a phone | Fixed with a straight shade |
| 5 | Titles in Search and Hidden films are cut | Fixed. `search.spec.ts` checks all fixture titles |
| 6 | The first visit, About, About you have no picture | Fixed with a strip of the theatre |
| 7 | The heading of the picks says five when fewer come | Fixed. It has the real number |
| 8 | The text fields are plain | Fixed. A taller field with its mark and an arrow inside |
| 9 | Weights of labels | Fixed with the nearest tokens |
| 10 | Choices look like text fields | Fixed. A filled chip; the chosen one has the accent line |
| 11 | Lists are too wide on a laptop | Fixed. 1200 px |
| 12 | A long title leaves little of the scene on a row | Fixed. A clear band over the text; the row grows |
| 13 | Facts of a film differ from screen to screen | Fixed. One function writes them |
| 14 | The order of My list is as loud as the views | Fixed in part: the line around the chosen view stays, see above |
| 15 | Long lines and scattered links in the detail | Fixed. 62 letters, one row of links |
| 16 | Empty, failed and loading states are bare | Fixed. A dusk band and one block of 640 px |
| 17 | The text of About is loose | Fixed |
| 18 | Stats has one wide section among narrow ones | Fixed. One grid |

---

## Planning Contract

### Key Technical Decisions

#### KTD1. Film pictures are drawn in the browser from the film's own data

**Claim.** A pure function turns a film into an SVG string. The page shows it as one `<img>` with a data address. This is cheap enough for every list and distinct enough for five films side by side.

**Shape** (directional):

```
sceneFor({ id, genre, look, theme }) -> { family, shot, horizon, mirror, light, colours, weather, seed, ... }
sceneSvg(scene, 'full' | 'thumb') -> string
<FilmArt film size="full | row | thumb" />   // a box and one image with an empty alt; the parent sets the size
```

| Input | Decides |
|---|---|
| genre (`shownGenre`) | weights of the 16 hand-drawn scene families, for example wood, keep, city, orbit |
| genre family and tone (`title-block.ts`) | the four colours of the film and how dark it is, mixed with the scene's own colours |
| intensity | weather (still, veil, streaks, flare), size and strength of the light |
| pace, complexity | tilt and length of beams; planes and marks in the air |
| hash of the id | family, composition (4), horizon (4), mirror (2), place of the light (9), colour grade (4), marks: each from its own hash |
| theme | a pale veil over the colours in the light theme |

- A film with no genre or no tags gets a quiet evening scene, still varied by its id. A series passes its first genre and no tags.
- A film has this one picture everywhere. The one exception is a list of picks (`listShots`): a card that would repeat the family and composition of a card above it takes the next free composition of the same family. The rule reads only the list, so it needs no state and gives the same result each time.
- The subject stays in the upper right, because text stands left and low.
- `full` and `thumb` share one composition, so a thumbnail looks like its scene. `thumb` keeps only the shapes that read at 60 px.
- Shapes of one paint merge into one path. Budget: `full` at most 120 nodes and 24 KB, `thumb` at most 40 nodes and 6 KB.
- No SVG filter. One small shared grain tile lies over the large scene only, outside the SVG, as a CSS background.
- The box has the scene's colours as a CSS gradient from the first paint. The picture is set when the box is within 600 px of the viewport. A box in a hidden card draws nothing.
- A row uses the `full` drawing without grain. Results stay in a map keyed by film data, theme and drawing, at most 200 entries.
- The drawings are original source code. No outside picture is part of them.

**Measured in U2** (Chromium, 390x844, pixel ratio 2, four times CPU slowdown, 96 films):

| | Worst | Limit |
|---|---|---|
| build | 3.0 ms (middle 1.0) | 10 ms |
| set to decoded | 35.2 ms (middle 5.2) | 100 ms |
| `full`, 10,000 films, both themes | 112 nodes, 22,772 bytes | 120, 24 KB |
| `thumb`, same films | 38 nodes, 3,564 bytes | 40, 6 KB |
| 30 rows, first screen | 91,621 bytes in 7 pictures | 400 KB |

**Evidence.**

- Trial landscapes took 130 to 1,630 nodes and 21 to 264 KB. Most of that weight is repeated stars, waves and windows of one paint, which merge.
- A sample rendered at 1014 px outside a browser: 54 ms for a light landscape without grain, 114 ms with grain, 284 to 375 ms for the space scene. Grain costs 60 ms or more each time.
- `FilmView` already carries `id`, `genres`, `primaryGenre` and `look`. No server change is needed.
- The earlier generated covers used the same inputs and were stable. They were removed for the plain look, not for a fault (`.docs/solutions/best-practices/generated-film-cover-from-own-data-2026-11-25.md`).

**What would prove it wrong.** Any of these, measured in unit U2 in Chromium at 390x844 with pixel ratio 2 and four times CPU slowdown:

- one `full` picture takes over 100 ms from set to decoded, or the string takes over 10 ms to build;
- 30 Taste rows add over 400 KB to the document while the first screen shows;
- a sheet of the 48 fixture films has two neighbours of the same genre that a reader takes for the same picture.

**Fallback, not needed.** Keep `sceneFor` and draw 192 files with `scripts/scenes.ts` into `public/scenes`: 16 families, 4 compositions, 3 grades. `FilmArt` then picks a file, a mirror and one of four crops. That is 96 looks for films of one scene family, so about one such set in ten repeats one. No screen changes.

**Rejected.**

- *A fixed set as the first choice.* Five films that share 12 pictures repeat one in 62% of sets. With 40 pictures it is 23%, with 200 it is 5%.
- *Inline SVG in the page.* Up to 120 nodes for each row, and gradient ids that clash.
- *An image route.* Routes stay frozen.
- *TMDB pictures.* KTD4.

#### KTD2. Five cards stay mounted, one shows

**Claim.** `PickList` holds a local chosen index. All five `FilmCard`s stay in the ordered list. The other four have `hidden`. A thumbnail row in the open card selects another film. Only the open card draws pictures: its scene and the thumbnail row, both with the composition the film has in this list (KTD1). The other four keep their state and have no image. Nothing about saving, undo, replacement or paging changes.

**Evidence.**

- `FilmCard` keeps its own open, asking and message state, keyed by film. A hidden card keeps it. An unmounted card loses it.
- A replacement lands in the same place of the list, so the chosen index still points at it. `PickList` then focuses the title of the new card once, only when that card is the open one. A late replacement of another card is announced through `picks-status` and leaves the focus alone. On a hidden card that call does nothing, so it cannot take the focus from the film being read.
- `film-card` still counts five, which most specs assert.

**What would prove it wrong.**

- A card effect that measures itself or moves focus while hidden. The unit reads each effect of `FilmCard` and `InlineMessage` first.
- A late reply for a hidden card that takes the focus or is never announced. A test covers it: press "Not this" on film 2, select film 3, let the reply arrive. Focus stays on film 3, film 2 is replaced, and `picks-status` says so.

**Behaviour.**

- Thumbnails are buttons in a labelled group "Your five picks". The accessible name is the film title. The open one has `aria-current="true"` and a 2 px ring, 2 px away.
- Selecting moves focus to the film title, which has `tabindex="-1"`, and does not scroll when the title is already in view.
- "Pick 2 of 5" is text next to the "Change" pill.
- A new request, "Show five more" and "Back to the first five" select the first film.
- A set of fewer films shows fewer thumbnails. A set of one shows none.
- On a laptop the four other films stand on the right, each with a 116x61 crop, title and facts, under "Five for tonight".
- The detail is open at first. "Less" closes it, "More about this film" opens it. Each card remembers its own state.

**Rejected.** Five full scenes down the page: each film would cost a screen. Unmounting the others: loses undo and messages.

#### KTD3. One token file, new values, one typeface

`src/styles/tokens.css` stays the only source, with `light-dark()` and the plain copy a test keeps equal. Names that exist keep their name, so untouched rules follow at once.

| Token | Light | Dark | Source |
|---|---|---|---|
| `--bg` | `#f6f5f3` | `#0e0e15` | direction |
| `--surface` | `#ffffff` | `#1b1b25` | direction |
| `--surface-2` (fill) | `#e9e7e7` | `#262630` | direction |
| `--surface-3` (hover) | `#dcdadb` | `#33333c` | derived, fill with 6% text |
| `--ink` | `#16141e` | `#fffaf7` | direction |
| `--ink-muted` | `#565460` | `#c0bdc9` | direction |
| `--accent` (links, current) | `#a53318` | `#ff9e79` | direction |
| `--cta` / `--cta-ink` | `#ae3717` / `#ffffff` | `#ff9269` / `#291110` | direction |
| `--cta-hover` | `#842810` | `#ffa887` | derived |
| `--accent-soft` | `#f7e4dc` | `#3a2522` | derived |
| `--focus` | `#993615` | `#ffae83` | direction |
| `--track` / `--signal` | `#8b8990` / `#651d09` | `#696979` / `#ffb693` | direction |
| `--rule-strong` | `#7d7b83` | `#757586` | derived |
| `--danger` / `--danger-ink` | `#a8123f` / `#ffffff` | `#ff8fa3` / `#2b0713` | changed |
| `--night` / `--night-ink` / `--night-accent` | `#090a18` / `#ffffff` / `#ffac88` | same | direction |

Contrast, computed with the WCAG 2 formula on page / surface / fill:

| Pair | Light | Dark |
|---|---|---|
| ink | 16.72 / 18.21 / 14.79 | 18.56 / 16.48 / 14.45 |
| ink-muted | 6.80 / 7.41 / 6.02 | 10.40 / 9.24 / 8.10 |
| ink-muted on hover | 5.33 | 6.77 |
| accent | 6.24 / 6.80 / 5.52 | 9.54 / 8.47 / 7.43 |
| accent on hover, on soft | 4.89, 5.54 | 6.20, 7.10 |
| cta-ink on cta, on cta-hover | 6.25, 9.16 | 8.09, 9.48 |
| danger | 6.83 / 7.44 / 6.04 | 8.89 / 7.89 / 6.92 |
| danger-ink on danger | 7.44 | 8.50 |
| focus (3:1) | 6.66 / 7.26 / 5.89 | 10.65 / 9.46 / 8.30 |
| rule-strong (3:1) | 3.83 / 4.17 / 3.39 | 4.25 / 3.78 / 3.31 |
| signal on track (3:1) | 3.51 | 3.17 |
| track (3:1) | 3.17 / 3.45 / **2.80** | 3.57 / 3.17 / **2.78** |

- Every ratio is computed from the values above. No text pair fails.
- `--track` fails on fill. Scales therefore stand on `--surface` only. The contrast test names that pair as not allowed.
- `--danger` moves to crimson. The present red is 1.08:1 against the new accent, so an error would look like a link. An error also always has its icon and words.
- A button with words needs no 3:1 edge. A field, a select, a check box and a switch keep it.

**Type.** `@fontsource-variable/manrope` 5.3.2, SIL Open Font License 1.1, weights 200 to 800 in one file. The Latin file is 24.5 KB. It replaces `@fontsource-variable/newsreader` and `@fontsource-variable/inter`.

| Role | Phone | Laptop | Weight |
|---|---|---|---|
| film title / over 11 characters | 54 / 30 | 80 to 114 / 66 | 700 |
| question on Tonight | 51 (48 at 380 and below) | 74 to 98 | 700 |
| page title | 38 | up to 68 | 700 |
| title in a list | 29 | 29 | 700 |
| group heading | 22 | 22 to 30 | 700 |
| reason | 20 | 30 | 540 |
| copy, controls, facts | 16, 14 to 16, 15 | 16, 16, 19 | 400 to 620 |
| ends of a scale | 13 | 13 | 550 |
| tab label | 12 | 15 | 550, current 720 |

Tracking is negative only: `-0.015em` for text, `-0.045em` for headings, `-0.062em` for the question. Radii are 11, 13, 18, 22, 29 px and full.

**Rejected.** Two typefaces: the direction has one, and the serif was the mark of the old look. A second stylesheet beside the old one: two sources of truth.

#### KTD4. TMDB backdrops come later

- Only the poster path is stored. A backdrop needs a column, a refresh and an age rule. That is a migration, and this work has none.
- A vertical poster is never stretched into the scene.
- The design is complete without them. `FilmArt` is the only place a later layer would touch.
- Terms for that later work: display only, with attribution, never in ranking or the public API, no row older than six months (`.docs/solutions/conventions/tmdb-display-only-licence-2026-11-16.md`).

#### KTD5. The shade follows the text

One rule for every text over a picture: the shade under the text box holds, whatever the picture is. White art is the test case, because a generated palette can come near it.

| Place | Rule | Worst case, computed |
|---|---|---|
| Open film, phone | Text starts at 68% of the scene height or lower. The page colour is 94% there and full at the lower edge. | at least 4.5 for every text, on rendered pixels |
| Open film, laptop | From the left: page colour 94% to 32% of the width, 65% at 56%, clear at 74%. From below: 90% at 80% of the height, full at 94% | at least 4.5 for every text, on rendered pixels |
| Rows on Taste and My list | `#090a18` at 75% or more under the text, 16 px past the box on each side | white 9.17, peach 5.02 |
| Large peach line on Tonight | `#090a18` at 70% or more | 4.12, large text |

- Secondary text (`--ink-muted`) needs the page colour at 87% or more: 5.20 at worst on the real scenes. At 65% it is 3.01, at 80% it is 4.43. So the shade behind secondary text on a scene is 87% or more, or the text stands on the plain page.
- `e2e/open-film.spec.ts` proves it on rendered pixels: it hides the text, takes a screenshot, and compares each text colour with every pixel behind it. It runs in both themes at 390 and 1440 px, on five films, on a white picture and on a black one.
- In rows the shade is a background of the text box itself, faded at its edge. A title of three lines grows it. A shade that ends at 99% of the row height would lose a long title.
- Titles never end in dots. They wrap with `overflow-wrap: break-word` and `text-wrap: balance`. The scene keeps its height and the title grows down onto solid page colour.

#### KTD6. Tab order follows the direction

Tonight, Taste, My list, Search, You. Words, icons, addresses and `aria-current` stay. The owner chose this order with the direction, and the origin file gives no reason for the older one. `src/components/tabs.ts` and `e2e/header-fit.spec.ts` change together. Order of the card actions also follows the direction: Add to list, Seen it, Not this.

#### KTD7. Dark is the default, and a button in the header changes it

- With nothing stored the page is dark, also on a device set to light and with no script. The manifest, the icons, the banners and the first README picture are dark too.
- The header holds a round 44 px button at the right end. It shows a sun in dark and a moon in light. Its accessible name is "Switch to light theme" or "Switch to dark theme". It stores `light` or `dark`.
- System, Light and Dark stay on You, and Dark is chosen for a new visitor. "System" is now stored as `system`, because an empty store means dark. A person who had chosen System before has nothing stored and gets dark once.
- The button and the radio group on You read one state, so they never disagree on the same page.
- The change stays in the browser: `src/app/theme.ts` and `src/components/theme-choice.ts`. No route and no stored profile data change.

#### KTD8. Tonight has one fixed theatre

The theatre with the lit sign is drawn once by `scripts/scenes.ts` with the image library `scripts/icons.ts` already uses. It writes `public/scenes/theatre-{860,1600,2400}.webp` and the grain tile. The files are 29, 55 and 91 KB. The 860 px file is the middle 880 of 1,200 units, because a phone shows only that part, so the page uses `<picture>` with one source for each width. The page preloads the fitting size. A fixed picture gives the start screen its own identity and leaves the variety to films.

### Visual values

Phone value first, laptop value second. The colours, sizes and weights of KTD3 apply everywhere.

**Page and controls**

| Element | Value |
|---|---|
| Gutter, page width | `clamp(17px, 5.1vw, 80px)`, at most 1440 px |
| Button | full pill, weight 620 (primary 700), 14 px / 16 px, sides 15 px, height 46 px / 50 px |
| Quiet button | fill, hover is fill with 6% text; a link button has the accent colour |
| Field | surface, full pill |
| Segment control | surface on a fill track |
| Change of colour | 180 ms |
| Headings | line height 1.06, balanced lines; page title `clamp(38px, 8vw, 68px)` |
| Copy | 16 px, line height 1.42 |

**Header and dock**

| Element | Value |
|---|---|
| Phone bar | 66 px; mark of 30 px in accent, gap 6 px, name of 21 px, weight 760, tracking `-0.055em`; theme button at the right |
| Laptop bar | 90 px; name of 24 px at the left, tabs in the centre, theme button at the right; no line below; scrolls with the page |
| Laptop tabs | pill on surface, padding 5 px, gap 6 px; a tab has sides of 18 px, 15 px text; current: fill, accent, weight 720 |
| Theme button | round, 44 px, on fill, icon of 21 px |
| Dock | 10 px from the sides and the bottom, radius 29, padding 6 px, surface at 94% with a blur of 22 px; tabs of 54 px, icon of 22 px over a word of 12 px, gap 4 px |
| Dock shadow | `0 -6px 17px` page colour at 75%, `0 6px 22px #0002`, inner top line `#ffffff15` |
| Behind the dock | the page fades out over 85 px |

**Tonight**

| Element | Value |
|---|---|
| Theatre | 306 px (299 in light) / 535 px |
| Shade, phone | downward `#0a071c` 71%, clear at 33%, `#0a0918` 53% at 64%, `#090915` 94% at 85%, then the page |
| Shade, laptop | from the left `#0a0816` 96%, `#08091c` 79% at 24%, clear at 55% |
| Question | 51 px (48 at 380 and below), line height 0.94 / `clamp(74px, 6.3vw, 98px)`, 0.88; second line `--night-accent` |
| Field | shadow `0 8px 25px`, inner line `#ffffff18`; limits line centred / at the left |
| Moods | 2 columns, gap 3 px 10 px, 52 px high, 14.5 px, weight 570 / 4 columns, gap 12 px 16 px, 80 px, radius 20, padding 10 px 16 px, 18 px with a hint of 14 px |
| Mood mark | 35 px (32 at 380 and below), radius 13 / 46 px, radius 16; own colour on a 12% tint |
| "Pick a mood" | 22 px / 30 px |

**Picks**

| Element | Value |
|---|---|
| Scene | 347 px / 675 px |
| Shade, phone | `#050614` 72% at the top, clear at 34%, page 15% at 48%, page 94% at 69% |
| Request bar | 66 px; back pill `#0c101e` 74% with a blur of 18 px; position pill `#0e1122` 80%, 13 px |
| Title | 54 px, 30 to 50 when long / `clamp(80px, 7.8vw, 114px)`, 66 when long |
| Facts, reason | 15 px, 20 px / 19 px, 30 px; spark of 22 px / 26 px, gap 10 px |
| Actions | 46 px, gap 7 px, the first is 1.32 times as wide / 50 px, gap 12 px, at most 485 px in all |
| Thumbnails | 5 columns, 53 px high, radius 11, gap 9 px, ring of 2 px 2 px away / crops of 116x61 px in a list |
| Feel panel | surface, radius 21, padding 6 px 16 px 20 px / 16 px 25 px 26 px |
| Laptop columns | 1.42 to 1, gap 7% |

**Lists**

| Element | Value |
|---|---|
| Taste row | 207 px / 265 px in 3 columns; padding 17 px, gap 15 px, radius 22, title of 29 px, rating bar `#10111d` 85% |
| Search row | crop 86x78 px, radius 15 / 126x88 px, 2 columns, gap 50 px; title of 20 px |
| My list row | 216 px / 275 px in 2 columns, padding 22 px; white "Seen it" of 15 px at the bottom right |

### Performance limits

| Limit | Value | Checked by |
|---|---|---|
| Layout shift on Tonight, picks, Taste, My list | 0 inside the scene, the rows and `.ask-notes` | `e2e/first-paint.spec.ts` |
| Font files before first text | 1, at most 26 KB, `font-display: swap`, preloaded; `latin-ext` loads only when a title needs it | `e2e/first-paint.spec.ts` |
| Fallback font | a local face with `size-adjust` and ascent matched to Manrope | same, buttons do not move |
| Theatre on a phone | at most 40 KB | unit test on the file size |
| Pictures decoded on the first screen | at most 6 on picks | `e2e/picks.spec.ts` |
| First film at 390x844 | title top at most 260 px, "Add to list" bottom at most 480 px, thumbnails end above the tab dock (about 768 px) | `e2e/lighter.spec.ts` |

The present bound says the first card starts at 200 px or less. It is replaced, not widened. The card now starts at 0, because the scene is the card, so the old number would always pass and prove nothing. In the direction the title starts at 237 to 240 px, and the action row ends at 431. The new 480 adds one more reason line (25 px) and 24 px of room.

Motion: the scene appears in 380 ms from scale 1.027, the detail in 260 ms, a hovered crop grows 6% in 650 ms. All stand inside `prefers-reduced-motion: no-preference`.

### Sequencing

```mermaid
flowchart LR
  U1[U1 tokens, type, frame] --> U2[U2 film scenes]
  U2 --> U3[U3 open film and picks]
  U3 --> U4[U4 Tonight start, plain screens]
  U2 --> U5[U5 Taste]
  U5 --> U6[U6 Search, My list, screenshots]
  U4 --> U5
  U6 --> C{{visual check, no code}}
  C --> U7[U7 one round of fixes, README, close]
```

Units run one after the other, because they share `src/styles` and `e2e`.

---

## Implementation Units

**Common to all units**

- A unit ends with a commit, `bash scripts/gate.sh` printing `PASS`, and one run of the browser specs it names: `bash scripts/e2e.sh <files>`. One rerun of a failed spec, then report.
- Between U1 and U6 a screen that has no unit yet may look unfinished. It must still work.
- The visible words of a control do not change. New words go to `src/i18n/en.ts`.
- Hover styles stay behind `(hover: hover)`. Icons come from `lucide-react`.
- Bounds in specs state a reason. No spec stores exact pixels.
- Tracked files hold no name, address or local path. A visual value is cited from this plan.
- A deviation goes into the table "Deviations found during the work".

### U1. Tokens, type, shared surfaces, header and dock

- **Goal:** every screen has the new colours, type, buttons and navigation. (R1, R7, R8, R11)
- **Files:** `src/styles/{tokens,base,layout,controls,admin}.css`, `src/app/{layout.tsx,theme.ts}`, `src/components/{SiteHeader,ThemeControl}.tsx`, `src/components/{tabs,theme-choice}.ts`, `src/i18n/en.ts`, `scripts/icons.ts`, `public/icons/*`, `public/manifest.webmanifest`, `package.json`, lock file, `NOTICE`, README lines on fonts, `src/styles/__tests__/{tokens,contrast}.test.ts`, `scripts/__tests__/icons.test.ts`, `src/components/__tests__/tabs.test.ts`, `e2e/{design-rules,header-fit,first-paint,you}.spec.ts`.
- **Change:**
  - Token values, type, radii and tracking of KTD3. Focus: 3 px `--focus`, 3 px away, with a 3 px halo of page colour.
  - Primary button on `--cta`, quiet button on fill, both full pills. Fields with the border.
  - Phone: a floating dock, 10 px from the edges, radius 29, 54 px tabs. The current tab has the fill, the accent colour and weight 720. `--tabbar` holds dock plus gap, so content ends above it. Respect the safe area at the bottom.
  - Laptop: a 90 px bar with a centred pill of five words and no icons.
  - The theme button and the dark default of KTD7.
  - The new mark: the open ring with the play shape, in the header and in the app icons.
  - Admin: shared colours change, everything else stays. Sizes, radii and shadows that `admin.css` reads from shared tokens become values of its own scope with today's numbers.
- **Tests, with the numbers that change:**

| Check | Now | New | Why |
|---|---|---|---|
| Smallest text | 14 px | 13 px, and 12 px only for the dock labels | sizes of the chosen design; the exception is one named selector |
| Serif from 22 px | rule | removed | no serif is left |
| Letter spacing | none | only the three negative tokens; above 0 stays forbidden | wide spacing was the real target |
| Shadow | none | only the focus halo and the dock token | the dock floats over content |
| Weights | 400, 500, 600 | tokens 400, 550, 620, 700, 720, 540 | one variable file holds all |
| Focus colour | `--accent` | `--focus` | own token in the design |
| Dock position | top at 778 or lower | bottom edge 10 px from the viewport, height at most 70 px | the dock floats |
| Laptop bar | under 76 px | 90 px or less | height in the design |
| Tab label | 14 px or more | 12 px or more | five words fit in 300 px at 320 |
| Other controls in the header | none | one, the theme button | KTD7 |
| Theme of a new visitor | System | Dark | KTD7 |

  Capitals by style, 44 px targets, reduced motion and Admin sizes keep their numbers.
- **Acceptance:** all pairs of KTD3 are in the contrast test and pass. The header fits at each width from 320 to 1680 with five full words. `grep -ri "newsreader\|variable/inter" src package.json NOTICE README.md` finds nothing. Admin specs pass with no change.
- **Next unit needs:** the token names, `--tabbar`, and the shade mixins `.on-night` and `.scene-text`.

### U2. Film scenes and the theatre

- **Goal:** each film has its own calm, cheap picture. (R2, R10)
- **Files:** new `src/art/{scene.ts,draw.ts,palettes.ts,subjects.ts}`, new `src/components/FilmArt.tsx`, `src/styles/cards.css`, new `scripts/scenes.ts`, `public/scenes/*`, `package.json` (script `scenes`), new `src/art/__tests__/scene.test.ts`, `scripts/__tests__/scenes.test.ts`, new `e2e/art.spec.ts`.
- **Change:** KTD1 and KTD8. The drawing language: 16 palettes, sky, light source, layers, subjects. At least four subjects for each genre family of `src/components/title-block.ts`. Family and depth come from that file, so there is one map. `FilmArt` has `alt=""`, because the title is always beside it.
- **Tests:** same film, same string. Two ids of one genre differ. All 19 genres of that file, "sport", no genre and no tags give a valid picture. Budgets of KTD1 hold over 500 made-up ids. In 1,000 sets of five random films of one genre and one tone, under 5% repeat subject, horizon, mirror and light place together (288 looks give 3.4%). The output has no script, no outside address and no text from the film.
- **Acceptance:** `art.spec.ts` prints build and decode time. Worst `full` decode is at most 100 ms under the slowdown of KTD1. A sheet of all 48 fixture films is saved under the ignored `data/` folder for the visual check.
- **Next unit needs:** `FilmArt`, its three sizes, and the measured numbers in the commit message.

### U3. The open film and the picks

- **Goal:** one film and its reason fill the screen, four wait beside it. (R3, R4, R6, R10)
- **Files:** `src/components/{PickList,FilmCard,FilmDetail,FeelScales,FoldedRequest,UnderstoodChips,SeedModifiers,Tonight}.tsx`, new `src/components/PickThumbs.tsx`, `src/styles/{cards,screens,tokens}.css`, `src/i18n/en.ts`, `src/components/title-block.ts`, `src/components/__tests__/{film-card,pick-list,title-block}.test.ts`, `src/styles/__tests__/{tokens,contrast}.test.ts`, `e2e/{picks,feedback,lighter,narrow,tap-targets,catalogue,no-keys,first-paint,seen,trust}.spec.ts`, new `e2e/pick-helpers.ts`.
- **Change:** KTD2 and KTD5.
  - Phone: scene of 347 px, request bar of 66 px over it, title from about 237 px, facts, reason with the 22 px spark, actions of 46 px, thumbnails of 53 px, then the feel panel and the rest of the detail.
  - Laptop: scene of 675 px, text left, four films right, the feel panel in the left column.
  - The request folds on a laptop too and no longer sticks. The mood list beside the picks goes, because the four other films stand there.
  - "Seen it" replaces the action row with the three ratings in place.
  - Chips, the short-set line, the line after Taste and "Show five more" stand under the thumbnails on solid page colour.
  - `FilmCardSkeleton` (in `FilmCard.tsx`) has the same boxes, so arrival shifts nothing. The `--block-*` colours and `titleBlockClass` go. The genre map stays for the scenes.
- **Specs:**
  - `showPick(page, n)` presses a thumbnail and waits for the title. `openDetail(card)` presses `card-more` only when it is closed.
  - Every spec that acts on card 2 to 5 calls `showPick` first. A helper that reads all titles reads the `h3` elements, because a hidden heading has no role.
  - "Card block beside the content" and "moods stay at the side, nothing folds" on a laptop are replaced: the four other films are to the right of the title, and the request is one line.
  - "The folded bar sticks" is replaced: the bar is at 0 at the top of the page and scrolls away.
  - New: the late reply of KTD2, keyboard selection, and focus on the title after a selection.
- **Acceptance:** at 390x844 the limits of the performance table hold for each of the five films with a one-line title. With "The Lord of the Rings: The Fellowship of the Ring" the title is whole and "Add to list" ends above the dock. At 320x740 title, reason and "Add to list" are above the dock and nothing scrolls sideways. At 1440x900 title, reason, actions and four other films show with no scroll. `film-card` counts 5.
- **Next unit needs:** the request bar and the two spec helpers.

### U4. Tonight before a choice, and the plain screens

- **Goal:** the start is a scene with one question. Quiet screens speak the same language. (R1, R8, R9)
- **Files:** `src/components/{Tonight,MoodPicker,FreeTextInput,TonightFilters,NothingFits,LoadState,You,Stats,Badges,AboutYou,AboutContent,BackLink,LinkRow,ThemeControl,ResetProfile}.tsx`, `src/app/not-found.tsx`, `src/styles/{screens,controls}.css`, `e2e/{lighter,narrow,first-paint,about-you,stats,you}.spec.ts`.
- **Change:**
  - Theatre of 306 px (535 on a laptop) with the question over its lower part, "tonight?" in peach.
  - The request field as a pill with a spark and "Find", then the limits line, then "Pick a mood" and twelve targets of 52 px in two columns. A laptop has four columns of 80 px with the hint.
  - Each mood has an icon of its own colour on a tint of 12%. The colour never carries meaning. The lowest computed icon contrast is 4.57 in light and 8.21 in dark.
  - The first-visit invitation and the taste line keep their conditions. They stand between the limits and the moods on one line, 48 px high at most.
  - You, Stats, About, About you, Your data and not found (extension, the direction is silent): page title of 38 px, panels of radius 22 on surface, no scene. Not found gets the theatre at row height. Bars in Stats use `--signal` on `--track`, on surface.
- **Specs:** tiles of 48 px or more and "all twelve above the dock at 390x844" keep their meaning. With the invitation shown, ten moods must be above the dock and the rest one short scroll away: the theatre needs its height, and the origin file sets this check for a screen with no strip. The laptop bound stays: all twelve in 900 px.
- **Acceptance:** at 390x844 with a rated profile the field, the limits and all twelve moods end above the dock. At 320x740 the question is at most three lines and no word is cut. Every route of `e2e/consumer-routes.ts` passes `design-rules.spec.ts` in both themes.
- **Next unit needs:** nothing new.

### U5. Taste and the first visit

- **Goal:** rating is a walk past pictures, not a form. (R1, R2, R8)
- **Files:** `src/components/{Onboarding,TasteRow,RatingChoice,PackChips,FilmSearch}.tsx`, `src/styles/{screens,controls}.css`, `e2e/{onboarding,taste-age,lighter,narrow,tap-targets,trust}.spec.ts`, `e2e/taste.ts`, `src/components/__tests__/rating-choice.test.ts`.
- **Change:**
  - Title of 38 px with "Show my picks" beside it. The two sticky bars go.
  - The pack chooser and "Find a film" are two labelled buttons that open their panels in place. An open panel is named by its button.
  - Rows of 207 px, 265 on a laptop in three columns: scene, title of 29 px, year and genre, and the three ratings on a dark glass bar.
  - A chosen rating has the cta fill and `aria-checked`. Its words are never hidden.
- **Specs:** a step that types a film or picks a pack first opens its panel. "Two bars never cover a row" becomes "no bar covers a row". The three words of a rating stay whole at 320 px.
- **Acceptance:** at 390x844 the first film's ratings are above the dock with no scroll. Rating ten films in a row moves no row by more than 1 px. At 320 px a row grows with a long title and its text stays on the shade.
- **Next unit needs:** the row scene styles.

### U6. Search, My list, hidden films, and the screenshot script

- **Goal:** the last lists get their pictures, and every screen can be compared. (R1, R2, R6)
- **Files:** `src/components/{SearchResults,FilmRow,SeriesCard,ProfileLists,HiddenFilms,InlineMessage}.tsx`, `src/styles/screens.css`, `e2e/{search,lists,series,hidden-films,narrow,design-rules}.spec.ts`, `e2e/lists.ts`, new `playwright.shots.config.ts`, new `e2e/screens.capture.ts`, `package.json` (script `shots`).
- **Change:**
  - Search: crops of 86x78 (126x88 and two columns on a laptop), title of 20 px, one quiet "Add" button. Film, series and people groups, closest titles and the detail stay.
  - My list: "Saved" and "History" as one segment control. Rows of 216 px (275, two columns) with scene, title, the reason kept at saving, and a white "Seen it". "Remove" stands inside the open row. Order and count stay.
  - Hidden films (extension): the search row without a detail.
  - Script: see "Visual acceptance".
- **Specs:** the test that reads "Remove" opens the row first. A title in Search is at most two lines at 390 px for the fixture films.
- **Acceptance:** `npm run shots` writes 98 pictures into `data/shots/` and exits 0. All browser specs pass once on this commit with `bash scripts/gate.sh --full`.
- **Next step needs:** the folder of pictures.

### U7. One round of fixes, pictures and close

- **Goal:** the app matches the chosen visual direction, and the public pages show it. (all)
- **Input:** the defect list of the visual check.
- **Files:** the files each defect names, new `e2e/readme.capture.ts`, `.github/assets/*`, `README.md`, `CHANGELOG.md`.
- **Change:**
  - Repair every defect in one pass. Take only the affected pictures again.
  - README pictures from the fixture catalogue: hero dark and light, picks, rating, Stats, search, series, About you, Taste. Same names and sizes, new alt texts and captions. `readme.capture.ts` also draws the two banners and the social picture from the theatre and the new mark. The command is `npm run shots -- readme`.
  - `CHANGELOG.md`, under Unreleased: rewrite the lines that describe the earlier look (petrol, coloured title blocks, laptop mood list, sticky bar). One version must not describe two looks.
  - Remove dead rules: each class in `src/styles` outside Admin appears in a component.
- **Acceptance:** the defect list has a result on each line. `bash scripts/gate.sh --full` prints `PASS`. The strict guard is identical. The R5 folder check is empty.

---

## Visual Acceptance

After U6 a separate check compares the pictures with "Visual values" and the unit texts. It reports and changes nothing.

**Script.** `npm run shots` runs `bash scripts/e2e.sh --config playwright.shots.config.ts`. It uses the fixture catalogue and the test port, never a running app. The files end in `.capture.ts`, so the normal suite skips them. Output goes to `data/shots/<screen>-<state>-<width>-<theme>.png`. That folder is ignored by git. The script waits for fonts and decoded pictures, and turns motion off.

**Pictures.** 23 states, two sizes (390x844, 1440x900), two themes: 92. Six more in dark at 320 and 360 px for the start, the picks and Taste: 98 in all.

| Screen | States | Compared with |
|---|---|---|
| Tonight | start; limits open | values of Tonight |
| Picks | mood with detail open; detail closed; long title; ratings open; loading; failed; short set; typed request with chips | values of the picks; the rest by the same language |
| Taste | rows partly rated | values of Taste |
| Search | film, series and people; nothing found | values of Search |
| My list | Saved; History; empty | values of My list |
| You and others | You, Hidden films, Stats, About, About you form, first visit, not found | consistency only |

**A defect is:**

- an element of "Visual values" that is missing, in another order or in another place, except the rows of the two tables of differences;
- a size, gap or radius that differs from the plan by over 4 px on a phone or 8 px on a laptop; a type size that differs by over 1 px;
- a colour outside the token table;
- cut or overlapping text, text that leaves its shade, a control under the dock;
- a scene whose subject stands behind the title, or two scenes in one set that look the same;
- a screen without values of its own that brings a shape, colour or type size no compared screen has.

**No defect:** other films, other words, or another scene motif. Each line names the picture, the element, the expected and the seen value.

One round only. What the round does not close goes into the pull request text as a known difference.

---

## Verification Contract

| Check | When | Pass |
|---|---|---|
| `bash scripts/gate.sh` | each unit | `PASS` |
| `bash scripts/e2e.sh <named specs>` | U1 to U6 | all pass, one rerun at most |
| `bash scripts/gate.sh --full` | end of U6 and end of U7 | `PASS` |
| `npx tsx src/eval/arms.ts --guard E --dir <frozen catalogue>` | end of U7 | identical picks |
| `git diff --name-only main -- src/server src/engine src/db src/data src/app/api` | end of U7 | empty |
| `npm run shots` | end of U6; affected pictures in U7 | 98 files |

---

## Definition of Done

- All seven acceptance lines hold and their proof is in the pull request.
- Each requirement R1 to R11 has a passing check.
- README, `NOTICE` and `CHANGELOG.md` describe the new look only.
- No unused font package, class, token or trial code is left in the diff.
- The review is done and its findings are repaired. The pull request is green and waits for the owner.

---

## Rollout and Rollback

No data step, no migration, no new setting. After the merge, on the owner's word:

1. Note the commit the live folder runs now.
2. Stop the server with its own stop command. A build into a folder that is being served breaks open pages.
3. Pull `main`, run `npm ci` (the font package changed), run `npm run build`, start the server.
4. Check: the health address answers, a mood returns five films, the saved list is unchanged.

**Rollback:** stop, check out the noted commit, `npm ci`, `npm run build`, start. The profile is untouched, because nothing stored changes.

---

## Risks and Decisions

| Risk | Decision |
|---|---|
| The warm accent is too weak in light | Light has its own darker rust. The lowest text pair is 4.89 (link on a hovered fill). `#ff9269` never appears as text or fill in light. |
| Accent, primary and error look alike | Error becomes crimson and always has an icon and words. |
| A long title over a picture | KTD5: two sizes by length, no dots, the shade grows with the text. Checked with a 49-character title. |
| The picture eats a small phone | The scene height is `min(347px, 47svh)` and the title starts at 68% of it, so both move together. It stays 347 px down to a screen 739 px high and shrinks below that, also at 200% zoom. At 320 px a thumbnail is still 50 px wide. At 380 px and below the question is 48 px. |
| Generated scenes look all alike | Subject, palette, weather and frame vary separately, with a measured repeat rate. The theatre stays fixed. The sheet of 48 is part of the visual check. |
| Scenes are slow on an old phone | U2 measures first, before any screen depends on it. The fallback keeps the same component. |
| Specs that measure positions | Replaced by bounds with a reason. A bound that can no longer fail is removed. |
| Hidden cards break specs in a quiet way | Two shared helpers. A spec never presses a control in a hidden card, because the browser refuses it. |
| Admin changes by accident | Its sizes move into its own scope in U1. Its specs must pass unchanged. |
| The dock covers content or the home bar | `--tabbar` includes the gap and the safe area. The existing "no bar covers a stop" check includes the dock. |
| Other branches edit `Tonight.tsx` or `FilmRow` | This branch lands first. The shelf branch builds its screens on top of it. |
| The pull request is large | Seven commits in unit order. The review reads them one by one. |

**Owner steps:** none is needed to start. The theme button and the dark default are decided (KTD7).
