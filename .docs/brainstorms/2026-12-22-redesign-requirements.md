---
title: Redesign - Requirements
type: design
date: 2026-12-22
topic: redesign
---

# Redesign - Requirements

This document states how every CineMatch screen looks and behaves after the redesign. It covers the present screens and the parts that `2026-12-22-fresh-films-and-gamification.md` adds (called "the plan" below; its requirements are R1 to R38 and its pull requests PR1 to PR11). It changes no ranking rule.

Fixed constraints: no posters and no stills; English interface; phone first (390 px), the laptop shows the same content with more room; light and dark themes; WCAG AA; no account; no request-time language model; plain CSS custom properties, the fonts and the icon set the project already has. Film titles, dates and counts in the examples are sample content.

## 1. Design direction

1. A printed film programme: a title, one honest sentence, a few facts, much paper.
2. The reason leads. After the title, the largest text on a card says why this film fits this person tonight.
3. One thing leads on each screen. The request folds away when the films arrive.
4. Every control is a button with a word on it. Colour and shape repeat a fact that is also written; they never carry it alone.
5. Removed: letter tiles, gradients, capitals with letter spacing, boxes around lists, shadows, icons without a word, the "More" menu, exclamation marks.

## 2. Tokens

All tokens live in `src/styles/tokens.css`. Token names that exist today keep their names; only values change, and new tokens are added. Each colour is written twice (the `light-dark()` block and the fallback block); the token test keeps the two copies equal.

### 2.1 Type

```css
:root {
  --font-display: 'Newsreader Variable', 'Iowan Old Style', Georgia, serif;
  --font-sans: 'Inter Variable', system-ui, -apple-system, 'Segoe UI', sans-serif;

  --text-xs: 0.875rem;   /* 14 / 20  marks, tab labels */
  --text-s: 1rem;        /* 16 / 24  facts, help, buttons, row reasons */
  --text-m: 1.125rem;    /* 18 / 26  card reason, row titles, lead text */
  --text-l: 1.375rem;    /* 22 / 28  folded request, side headings */
  --text-xl: 1.75rem;    /* 28 / 32  film title on a card, section title */
  --text-2xl: 2.125rem;  /* 34 / 40  screen title */
  --text-3xl: 2.75rem;   /* 44 / 48  one large number */

  --leading-xs: 1.43;
  --leading-s: 1.5;
  --leading-m: 1.44;
  --leading-l: 1.27;
  --leading-xl: 1.14;
  --leading-2xl: 1.18;
  --leading-3xl: 1.09;

  --weight-regular: 400;   /* Inter: body */
  --weight-medium: 500;    /* Inter: buttons, labels. Newsreader: every use */
  --weight-semibold: 600;  /* Inter: row titles, chosen state, a film title inside a sentence */
}
```

- Newsreader is used at 22 px and larger only, always at weight 500. Inter is used for everything else.
- No text is smaller than 14 px. No `text-transform: uppercase`. No added letter spacing.
- A title wraps; it is never cut. `text-wrap: balance` may be used on titles as an enhancement.
- Numbers that change in place (counts, progress) use `font-variant-numeric: tabular-nums`.

### 2.2 Colour

```css
:root {
  color-scheme: light dark;

  --bg: light-dark(#f5f5f1, #131615);          /* page */
  --surface: light-dark(#ffffff, #1c201f);     /* cards, bars, fields */
  --surface-2: light-dark(#e9ebe6, #282d2b);   /* pressed, loading, track, neutral title block */
  --surface-3: light-dark(#dde0da, #323836);   /* kept for present rules */

  --ink: light-dark(#1b1d1c, #eceeea);
  --ink-muted: light-dark(#535956, #adb4b0);

  --rule: light-dark(#d8dbd4, #343a38);          /* hairlines, decoration only */
  --rule-strong: light-dark(#767d79, #7f8884);   /* border of every control */

  --accent: light-dark(#14565c, #86cbc8);        /* links, main button, chosen rating, focus */
  --accent-ink: light-dark(#ffffff, #0c2224);    /* text on accent */
  --accent-soft: light-dark(#d9e9e8, #1f3c3d);   /* chips, marks, saved, following, notice strip */
  --accent-strong: light-dark(#0e4045, #a9dcd9); /* hover and pressed accent */

  --danger: light-dark(#a3262b, #ff9a93);        /* errors, "Delete this address" */
  --danger-ink: light-dark(#ffffff, #2a0b09);

  --inverse: light-dark(#1b1d1c, #eceeea);       /* chosen view in a view switch */
  --inverse-ink: light-dark(#f5f5f1, #131615);

  --shadow-s: none;
  --shadow-m: none;
  --shadow-l: none;
}
```

Two kinds of "chosen" exist, and they do not mix. A view switch (Saved / Following / History, pack chips, appearance) fills the chosen part with `--inverse`. A value (a rating, On my list, Following, a switch that is on) uses `--accent` or `--accent-soft`.

Contrast, computed with the WCAG 2 formula. Text needs 4.5:1; the border of a control needs 3:1.

| Pair | Light | Dark |
|---|---|---|
| `--ink` on `--bg` / `--surface` / `--surface-2` / `--surface-3` | 15.5 / 16.9 / 14.1 / 12.7 | 15.6 / 14.1 / 12.0 / 10.2 |
| `--ink` on `--accent-soft` | 13.5 | 10.2 |
| `--ink-muted` on `--bg` / `--surface` / `--surface-2` / `--surface-3` | 6.6 / 7.2 / 6.0 / 5.4 | 8.6 / 7.8 / 6.6 / 5.7 |
| `--ink-muted` on `--accent-soft` | 5.7 | 5.6 |
| `--accent` on `--bg` / `--surface` / `--surface-2` / `--accent-soft` | 7.6 / 8.3 / 7.0 / 6.7 | 9.9 / 8.9 / 7.6 / 6.4 |
| `--accent-ink` on `--accent` / `--accent-strong` | 8.3 / 11.4 | 9.0 / 11.0 |
| `--accent-strong` on `--bg` | 10.5 | 12.1 |
| `--danger` on `--bg` / `--surface` | 6.7 / 7.3 | 8.9 / 8.1 |
| `--danger-ink` on `--danger` | 7.3 | 9.0 |
| `--inverse-ink` on `--inverse` | 15.5 | 15.6 |
| `--rule-strong` on `--bg` / `--surface` / `--surface-2` / `--accent-soft` (border) | 3.9 / 4.2 / 3.5 / 3.4 | 5.0 / 4.5 / 3.8 / 3.2 |
| `--rule` on `--bg` (decoration, no requirement) | 1.3 | 1.6 |

### 2.3 Title block colours

The title block of a film takes its hue from the primary genre and its depth from the film's tone.

```css
:root {
  --block-warm-light: light-dark(#e9ddc4, #64563b);
  --block-warm-mid: light-dark(#cebfa0, #4a3e26);
  --block-warm-deep: light-dark(#4a3b19, #2e2511);
  --block-rose-light: light-dark(#eed8d6, #685250);
  --block-rose-mid: light-dark(#d4bab7, #4d3a38);
  --block-rose-deep: light-dark(#4f3634, #312220);
  --block-blue-light: light-dark(#d3dfef, #4c596a);
  --block-blue-mid: light-dark(#b4c2d5, #36414f);
  --block-blue-deep: light-dark(#303e51, #1e2733);
  --block-violet-light: light-dark(#e0dbea, #5a5564);
  --block-violet-mid: light-dark(#c3becf, #413d4a);
  --block-violet-deep: light-dark(#3f3a4b, #28242f);
  --block-green-light: light-dark(#d4e3d4, #4d5d4d);
  --block-green-mid: light-dark(#b5c7b4, #364436);
  --block-green-deep: light-dark(#304330, #1f2a1f);
  --block-neutral: var(--surface-2);

  --block-ink: light-dark(#1b1d1c, #ffffff);   /* text on light and mid blocks */
  --block-ink-deep: #ffffff;                   /* text on deep blocks */
}
```

| Family | Primary genre |
|---|---|
| warm | comedy, animation, family, adventure |
| rose | drama, romance, biography, music |
| blue | thriller, crime, action, horror, war, mystery |
| violet | science fiction, fantasy |
| green | documentary, history, western |
| neutral | any other genre, no genre, or a film with no mood tags |

Depth from the tone axis (0 = light, 1 = dark): under 0.4 `light`, 0.4 to 0.6 `mid`, over 0.6 `deep`.

Contrast of the text on the 30 blocks: light theme 12.5 to 12.7 on `light`, 9.3 to 9.5 on `mid`, 10.7 to 11.0 on `deep`; dark theme 7.0 to 7.2 on `light`, 10.3 to 10.6 on `mid`, 14.9 to 15.2 on `deep`. The lowest is 7.0:1. On the neutral block `--ink` has 14.1 (light) and 12.0 (dark). Only `--block-ink` text stands on a block: no muted text and no accent text.

### 2.4 Space, shape, depth, motion

```css
:root {
  --space-1: 0.25rem;  --space-2: 0.5rem;  --space-3: 0.75rem;  --space-4: 1rem;
  --space-5: 1.5rem;   --space-6: 2rem;    --space-7: 3rem;     --space-8: 4rem;
  --gutter: 1.25rem;        /* side margin on a phone; 2.5rem from 1000 px */

  --radius-s: 4px;          /* marks, scale steps */
  --radius-m: 8px;          /* cards, buttons, fields, chips */
  --radius-pill: 999px;     /* the switch only */

  --tap: 44px;              /* smallest target */
  --tap-main: 48px;         /* main button, text field */
  --tap-large: 56px;        /* rating buttons in onboarding */
  --tabbar: 64px;
  --content: 1180px;
  --measure: 40rem;         /* widest single column */

  --focus-ring: 3px solid var(--accent);
  --focus-offset: 2px;

  --dur-fast: 150ms;
}
```

- Depth: none. A `--surface` on `--bg` separates a card; a 1 px `--rule` line separates rows; a fixed bar has a 1 px `--rule` line on its inner edge.
- Motion: colour and opacity changes of 150 ms only. With `prefers-reduced-motion: reduce` there is no transition and no smooth scrolling.
- Breakpoints: one column under 1000 px; two columns from 1000 px; three columns on Tonight and Taste from 1180 px. These are the breakpoints the layout has today.

## 3. Screens

Shared parts are named once and reused: the **film row** (text on the left, one labelled button on the right, hairline below), the **rating control** (three equal parts: "Loved it", "It was OK", "Not for me"), the **mark** ("Fresh", "New": 14 px, weight 600, `--ink` on `--accent-soft`, radius 4, never a button), the **chip** (a control: `--accent-soft`, 1 px `--rule-strong` border, 44 px high).

### 3.1 Navigation

- Phone: a fixed bar at the bottom, 64 px, five tabs in this order: Tonight, Search, Taste, My list, You. Each tab is an icon above a 14 px word. The present icons stay (clapperboard, search, sliders, bookmark, user). The current tab has `--accent` colour, weight 600 and a 3 px `--accent` line on its top edge, and `aria-current="page"`.
- Laptop (1000 px and wider): the wordmark on the left and the same five words on the right of one top bar. The current word has a 3 px `--accent` line under it.
- History is a part of My list. Stats, About you, Email, appearance and About are under You. "Similar" is a part of Search and of each film. Admin has no link in this navigation; it keeps its address.
- Screens inside a tab (Coming soon, Stats, Email, About you) show a back link at the top left: a chevron and the name of the parent ("Tonight", "You").
- The onboarding steps and the two email landing pages show no tab bar.

### 3.2 Tonight before a mood

Order from the top:

1. The "since your last visit" strip (3.12), only when it has content.
2. Screen title: "What fits tonight?".
3. Twelve mood buttons in two columns. Each is 48 px high with 8 px between them, `--surface`, a 1 px `--rule-strong` border, the label left-aligned at 16 px, weight 500, no icon. The mood names do not change.
4. Label "Or in your own words" and a text field, 48 px high, placeholder "like Arrival, but newer". The submit button sits inside the field on the right and shows the word "Find".
5. The limits line: "Solo · Any length" in `--ink-muted` and the link "Change limits" on the right (4.2).
6. The "Seen it?" question (3.11), when one is due.
7. The fresh shelf with three rows (3.12).

States: choosing a mood requests the picks at once. While they load, the chooser is already folded (3.3) and five card skeletons stand in place with the text "Finding five films…". A failed request shows "That did not work. Check the connection." and "Try again" where the cards would be; the last good set stays on screen if there was one.

### 3.3 Tonight with five films

1. The folded request: a bar that stays at the top while the page scrolls. Line one, Newsreader 22 px: the mood name ("Cozy") or the typed sentence in quotation marks, two lines at most. Line two, 16 px muted: "Solo · up to 120 min". On the right the button "Change" (for a typed sentence: "Edit"). "Change" opens the chooser again with the same values and puts the focus on the chosen mood.
2. Heading "Five for tonight" (28 px). When the picks arrive, the focus moves to this heading and a polite live region says "Five films for Cozy".
3. An ordered list of five film cards (3.4), 16 px apart. The service order is kept.
4. "Show five more" (full width, bordered). On a later page, also "Back to the first five". A short set says how many: "Three films fit. Change limits to see more."
5. The "Seen it?" question (3.11).
6. The fresh shelf with four rows; its first line says "Not tied to "Cozy". Closest to your taste first."

Laptop, 1180 px and wider: three columns. Left (280 px): the 12 moods as a list, each with its hint ("Warm, gentle, low stakes"), the chosen one on `--accent-soft`. Middle: the text field, the limits line, the heading and the five cards. Right (320 px): the fresh shelf and the first two rows of Coming soon with "All coming films". From 1000 to 1179 px: two columns (cards, then the right column); the moods fold as on a phone.

### 3.4 Film card

One card, top to bottom:

- **Title block** (padding 16 px, block colour from 2.3):
  - facts line, 16 px: "1988 · 86 min · Animation"; the mark "Fresh" at the right end when it applies (3.12). On a block the mark is `--ink` on `--surface`.
  - title, Newsreader 28 / 32;
  - feel line, 16 px: four words joined by " · ", for example "Light · Slow · Gentle · Easy to follow" (words in 4.4). A film with no mood tags has no feel line and the neutral block.
- **Body** (`--surface`, padding 16 px):
  - reason, 18 / 26, `--ink`. A film title inside it has weight 600. Not cut and not clamped; templates keep it under 110 characters.
  - facts, 16 px, `--ink-muted`: "Hayao Miyazaki · 94% of critics liked it" or "Jim Jarmusch · 2 award wins". Director, critics and awards appear here and never in the reason.
  - actions, one row that may wrap: "Add to list" (plus icon), "Not this", "Seen it". All three are 44 px high with a 1 px `--rule-strong` border and 16 px text.
  - the link "More about this film" with a chevron; it opens the detail (3.5) inside the card.

Reason rules (the text is built from engine facts by templates):

- The reason leads with a fact about this person or this request: a loved film it is close to ("Close to **Spirited Away**, which you loved."), the mood or the typed words ("Gentle and slow, as you asked."), an answer from About you ("You said you like documentaries.").
- When none of these facts exists, it leads with a feel fact of the film ("Light tone and easy to follow.").
- On one page of five, the same pair of feel words leads at most one card, the same loved film leads at most one card, and no two reasons start with the same four words.
- The film that the kept place of R6 brought in starts with its release month and year: "Released in March 2025. Light and gentle, close to **Once**, which you loved."
- No predicted match percent. No comparison with the other four films.

States of the card:

| State | What shows |
|---|---|
| Default | as above |
| On my list | the first button reads "On my list" with a check, `--accent-soft` fill, `--accent` border, `aria-pressed="true"`; pressing it again removes the film and shows "Removed from your list. Undo" |
| Seen it pressed | the actions row is replaced by the rating control and the text button "Not seen yet" |
| Rated | the chosen part is filled; under it "Saved. Your next five will lean this way." and "Undo" |
| Not this pressed | the card is replaced in place by a new film; above it one line: "**Paddington 2** is out of these picks." and "Undo". Scroll position does not move |
| Finding another film | a skeleton of the same height with the text "Finding another film…" |
| No other film | "No other film fits these limits." and the link "Change limits"; the old card returns |
| Not saved | where the action was: "That did not save. Check the connection and try again." in `--danger`, and "Try again". Only the failed step is repeated: when the feedback was saved and the new film failed to load, "Try again" loads the film and does not send the feedback again |
| Focus | the 3 px `--accent` ring, 2 px away |

Laptop: the title block is the left 40% of the card and the body is the right 60%.

### 3.5 Film detail

The detail opens inside the card under "More about this film" (the link then reads "Less"). On Search, My list, the shelf and Following the same detail opens inside the row. Order:

1. "Why this one": every reason as a list, one per row, hairlines between. Examples: "Close to **Once**, which you loved." / "Fits "Cozy": light tone, slow pace." / "100 min, inside your 120-minute limit." / "Released in March 2025. One place in five is kept for a fresh film."
2. "How it feels": the four scales (4.4), each a row "Light [five steps] Dark". The step of the film is filled with `--ink`. When the profile has five or more loved films, the step of their average carries a small outlined mark under it, and a legend says "This film" and "Films you loved, on average".
3. "About the film": the excerpt, then "Director" and "Critics" as two fact rows, then the link "Read more on Wikipedia" (the excerpt comes from Wikipedia under CC BY-SA; the About page carries the notice).
4. "Seen it already?" with the rating control.
5. "Films like this" (3.8) and "Hide this film". "Hide" removes the film from all picks until it is shown again in You, Hidden films. "Not this" only replaces it in this set and records that it did not fit.

### 3.6 Typed request

- After "Find", the sentence folds into the bar of 3.3: ""like Arrival but newer, under two hours"" and "Edit".
- Under the bar: "Understood as" and one chip for each part: "Close to Arrival ×", "Released 2017 or later ×", "Up to 120 min ×". A chip's remove mark takes that part away and asks again. The company chip ("Solo") has no remove mark; it changes in the limits.
- Release words (R9): "new", "recent", "latest" give the chip "Last 24 months"; "this year", "last year" and a four-digit year give "Released 2026".
- Words that were not used are named under the chips in `--ink-muted`: "Not used: "silent", "with subtitles". CineMatch does not know this about its films."
- Then "Five films" and the cards. Reasons name the request: "Close to **Arrival**, three years newer and 25 minutes shorter."
- A title that matches two films asks first: "Which Frozen?" with one row for each ("Frozen · 2013 · Animation", "Frozen · 2010 · Horror") and "Choose".
- Other answers of the field: a misspelt title ("Did you mean **Arrival**?" as a link); a series ("Severance is a series. Picks cover films only. The nearest films are shown."); "newer" with no film ("It needs a film to compare with, such as "like Arrival but newer"."); nothing understood ("CineMatch did not understand this. Try a mood, or search for a title.").

**When nothing fits.** Heading "No film fits all three". Line: "Take one away and look again." Then one row for each limit with the number of films it gives: "Any year · 9 films", "Any genre · 14 films", "Without kids · 2 films". A row asks again without that limit. No limit is ever dropped without a tap.

### 3.7 Search

- Title "Search". One field: "Title, person or a film like it", with "Find" inside it.
- Before typing: "Recent" (the last five searches of this browser, each a row, with "Clear"), then "Start from a film you loved" (three rows: "Films like Amélie · 2001").
- Results, under headings in this order: "Films", "Series", "People". Under the field one muted line: "All ages and ratings shown."
- A film is a film row: title (18 px, weight 600), "2021 · 155 min · Science fiction", a state line when there is one ("You loved it", "On your list", "You follow it"), and the button "Add to list". A film that is not out shows "Expected 18 December 2026" and the button "Follow".
- A series is a row of the same size with "Series · 2026 · 1 season" and the button "Seen it". Its detail keeps the present controls (whole or part seen, rating, clear).
- A person is a row with the name and "Director · 12 films"; it opens that person's films.
- Tapping the text of a row opens its detail (3.5) in place.
- States: closest matches say so ("No exact match. Closest titles:"); an empty result says "Nothing found for "…"." and offers "Describe it on Tonight"; an error keeps the typed words and shows "Try again".

### 3.8 Films like this

There is no own tab and no own form. "Films like this" in a detail, or a row "Films like Dune (2021)" in Search, opens the results of 3.3 with the folded line "Like Dune (2021)". Under "Understood as" stand four toggle chips: "Lighter", "Darker", "Shorter", "Newer". Pressing one asks again; a pressed chip has `aria-pressed="true"`, the `--accent` border and a check. The company stays in the limits line.

### 3.9 Taste and rating packs

Phone, from the top:

1. Title "Taste". Lead: "Rate what you have seen. Leave the rest."
2. One line: "**34** films rated. Loved it and Not for me shape your picks. It was OK only marks a film as seen."
3. "Add a film you know": a field with "Find" inside; a found film appears as the first row with the rating control, and "Undo" after a rating.
4. Pack chips that wrap: the pack of the current year first ("Films of 2026"), then three packs in the order the profile gives, then "All packs". "All packs" opens the full list in place (wrapping chips). There is no sideways scrolling. The chosen pack is filled with `--inverse`.
5. The progress of the chosen pack, one line with two thin bars: "Rated 6 of 10 · Loved 3 of 10". These are the two badges of the pack; ten is a guide and blocks nothing.
6. The films of the pack, one per row: title (18 px, weight 600), "1993 · Comedy", then the rating control across the full width. The chosen part is filled with `--accent`, has weight 600 and `aria-pressed="true"`; pressing it again clears the rating. Six rows first, then "Show more".
7. "Show my picks" (main button). It is always enabled.

After "Show my picks": when the session has a request, Tonight repeats it and shows the cards; else Tonight opens before a mood. The first set of five after a visit to Taste in which a rating changed carries one line above the heading: "Your ratings changed 3 of these 5 picks." With no change: "These five are the same as before your new ratings." The number is the count of films that are not in the five the same request gives with the ratings as they were when Taste was opened. The line shows once.

A new badge shows as one line in place, once: "Badge earned: Comedy Explorer."

Laptop, 1180 px and wider: left, the packs as a list with "9 of 10 rated" under each; middle, the rows with the title on the left and the rating control on the right of one line; right, "Where your taste sits" (the four scales of the loved films, shown from five loved films), "Add a film you know" and "Last rated".

### 3.10 My list and History

Title "My list". Under it a view switch with three equal parts: "Saved", "Following", "History".

**Saved**
- The "Seen it?" question (3.11) when one is due.
- A line with the count ("6 films") and a native select for the order: "Newest first", "Oldest first", "Shortest first", "Title A to Z".
- One film row for each film: title, "100 min · Comedy · 2025", the reason it was saved with ("Close to **Once**, which you loved."), and the button "Seen it". "Seen it" puts the rating control in place of the reason; a rating moves the film to History and shows "Moved to History. Undo".
- Tapping the text opens the detail, which ends with "Remove from list"; after it: "Removed. Undo".
- Under the list: "Tap a title for more, or to remove it."
- Empty: "Nothing saved yet. Add a film from Tonight." and the button "Pick a film for tonight".

**Following**: see 3.13.

**History**
- Rows under month headings ("December 2026"). A row: title, the date ("18 December"), and on the right the rating as an icon with its word (heart "Loved it", circle with a minus "It was OK", cross "Not for me"), then a chevron. A row is about 72 px high.
- Tapping a row opens the rating control and "Remove this rating" in place.
- Under the list: "Tap a film to change its rating or remove it."
- Empty: "No ratings yet. Rate a film on Taste."

### 3.11 Stats, badges and "Seen it?"

**Stats** (You, then "Your stats and badges"). Title "Your stats". Order:

1. "How well CineMatch picks for you". One large number (Newsreader 44 px) with its base: "6 of 10", then "picks you watched and loved." Then three rows with one bar each, all three bars in `--accent` on a `--surface-2` track, the count at the end: "Loved it 6", "It was OK 3", "Not for me 1". No percent. Help line: "Counts films CineMatch showed you and you rated later."
2. "Weeks with a film". "31 in 2026" (the number in Newsreader 44 px), then "Weeks in which you rated a film or marked it seen." and one line for each earlier year: "2025: 12 weeks". No calendar, no "of 52", no empty week.
3. "Films of 2026". The two year badges as progress rows: name, condition ("Rate 10 films released in 2026"), a thin bar, "7 of 10". Link "Rate films of 2026" to that pack on Taste.
4. "Closest badges": the three unearned badges with the highest count, same row form.
5. "Earned": name and date ("Comedy Explorer · 12 November 2026").
6. Link "All badges" (4.6).
7. One row "More about your viewing" that opens the present panels in place: titles seen, time watched, film ratings, genres, directors, actors, decades, the last 12 months. Their content does not change; boxes become hairlines.

First day: under heading 1, "No ratings yet" (Newsreader 28 px), "Watch a film from Tonight, then rate it. This panel then shows how many picks you loved, and how many missed.", and the button "Pick a film for tonight". Under "Weeks with a film": "Rate a film in the week you watch it, and the week counts. The number only goes up." Under "Badges": "Each theme has two: rate 10 of its films, then love 10." and "See the themes".

**"Seen it?"** (R14). A `--surface` panel:
- Newsreader 22 px: "Did you watch Past Lives?"
- 16 px muted: "On your list since 9 December. Your answer tunes the next picks."
- the rating control;
- the text button "Not yet. Do not ask again".

It asks about a film saved seven or more days ago and not rated. One question at a time, three in one visit at most. Places: on Tonight under the limits line (before a mood) or under "Show five more" (with cards); on My list, Saved, above the count line. Never above the moods and never above the cards. A rating shows "Saved. Undo" for that visit and removes the question. "Not yet. Do not ask again" ends the question for that film for good and keeps the film on the list.

### 3.12 Fresh films: shelf, marks and the "since your last visit" strip

**Shelf** (R11, R12), on Tonight under the chooser or under the cards.
- Heading "Fresh films" (18 px, weight 600). First line, muted: "Released in the last two years, closest to your taste first. 2 are new since 14 December." The second sentence shows only when the count is above zero.
- Three film rows before a mood, four after: title with the mark "New" when the film entered the catalogue after the last visit; "March 2026 · 156 min · Science fiction"; one reason (16 px): "Close to **The Martian**, which you loved."; the button "Add to list".
- Under the rows two links: "All 24 fresh films" (4.7) and "Coming soon" (3.13). "Coming soon" shows also when the shelf is empty.
- An empty profile sees the order by the trend signal, with reasons about the film ("Light and short."). An empty shelf shows one line: "No fresh film fits your profile this week."
- The set of "New" marks is fixed when a visit starts. It does not change on reload or while moving between screens, and it clears at the next visit.

**Mark on a pick card** (R8). The mark "Fresh" stands on a film released in the last 24 months. Only the film from the kept place has the release sentence at the start of its reason.

**Strip.** A band across the top of Tonight on `--accent-soft`, 16 px `--ink` text, at most two lines and one close button (a cross with the name "Close"):
- "**Dune: Part Three** is out." and the link "See it" (to My list, Following). For several: "2 films you follow are out." and "See them".
- "2 fresh films are new since 14 December." and the link "Show them" (moves the focus to the shelf heading).

The strip never shows on a first visit, covers nothing, has no countdown, and does not return after "Close" until there is something newer.

### 3.13 Coming soon, Follow and Following

**Coming soon** (R18, R19). Reached from the shelf, from Following and, on a laptop, from the right column of Tonight.
- Back link "Tonight". Title "Coming soon". Lead: "The 100 most looked-up films that are not out yet. Dates can change." Muted line: "Not filtered by age."
- Rows under month headings ("March 2027"), in date order. After the months: one heading for each year with no date ("2028, date not set"), then "Date not announced".
- A row: title (18 px, weight 600); "Expected 26 March 2027 · Science fiction" (the date as precise as it is known: day, month or year); the link "Wikipedia" with the external-link icon; on the right the button "Follow" (plus icon).
- 20 rows first, then "Show 20 more".
- A film leaves the list on the day after its release date.
- Under the list: "A film you follow shows on Tonight when it is out." and the link "Also tell me by email" (absent for a profile under 18 and when that email is already on).

**Follow.** Pressing "Follow" turns the button into "Following" with a check, `--accent-soft` fill, `--accent` border and `aria-pressed="true"`, with no page load. Pressing "Following" stops it and shows in the row "No longer following. Undo". A follow needs no email and belongs to the anonymous profile.

**Following** (R20), the middle view of My list.
- "Released" first: title with the mark "New" when it came out since the last visit; "Out since 18 December 2026 · Science fiction"; muted "Release dates differ by country."; the buttons "Add to list" and "Seen it"; the text button "Remove". A film that is not in the catalogue shows "Not in the catalogue yet." and only the Wikipedia link and "Remove". Adding or rating a film takes it out of Following. Nothing is saved without a tap.
- "Coming": title, date, and the button "Following".
- Link "All coming films".
- Empty: "You follow no film yet." and the button "See what is coming".

### 3.14 Email

Reached from You, "Email". Title "Email". Lead: "CineMatch works without it. Choose what you want to receive."

**No address yet**
1. Two switch rows with hairlines. Left: a sentence as the label (18 px, weight 600) and one help line (16 px, muted). Right: the word "On" or "Off" and a switch (52 by 32 px, `role="switch"`).
   - "Tell me when a film I follow is out" / "One email for each film, after it is released."
   - "Send me new films for my taste" / "Up to 5 films. Never more than one email in 7 days."
   Both start off.
2. While the profile has fewer than five films rated "Loved it" or "Not for me", under the second row: "This email starts after 5 films rated Loved it or Not for me. You have 3." and the link "Rate films". The switch stays usable.
3. "Email address": a field (`type="email"`, 48 px). Help: "You get one message to confirm the address. Without confirmation the address is deleted after 7 days."
4. Main button "Send the confirmation".
5. Muted: "The address is stored with your anonymous profile and used for nothing else. Every email has a link that stops it in one step."

Errors stand beside their field and get the focus: "Choose at least one kind of email." / "Enter an email address, for example {sample address}."

**Waiting for confirmation.** A `--surface` panel: "Open the message we sent to {address}" (the address in full, so a typing mistake is seen); "Nothing else is sent until you confirm. The address is deleted on 29 December if you do not."; the links "Send it again" and "Use another address"; the button "Delete this address".

**Confirmed.** "Emails go to a•••@example.com" (masked); the two switch rows, which save at once and say "Saved" in a polite live region; then "Delete this address" (bordered in `--danger`) with the line "Deletes the address and stops all email. Your ratings and lists stay." It deletes in one step and then shows "Address deleted." Turning the last switch off asks in place: "This stops all email and deletes your address." with "Stop and delete" and "Keep it on".

Only one of the three states shows at a time. A profile under 18 has no "Email" row; the address of this screen then shows "Email is not offered for this profile."

**Landing pages** (work with no cookie; wordmark only, no tab bar):
- Confirmed: "Your address is confirmed" / "You will hear when a film you follow is out." / "Open Tonight" and "Email settings".
- Stopped one kind: "These emails have stopped" / "New films for your taste: off. Films you follow: still on." / "Turn it on again" and "Stop all email".
- Stopped the last kind: "All email is off" / "Your address is deleted." / "Open Tonight".
- A link that is old or wrong: "This link no longer works" / "Email settings".

**Templates**: see 4.5.

### 3.15 You and About you

**You.** Title "You". Then:
- The hit rate in short: "6 of 10" (Newsreader 44 px), "picks you watched and loved.", link "Your stats and badges". With no rated pick: "No rated picks yet." and the same link.
- "What CineMatch knows", three rows with a chevron, each with its current value in muted text: "About you" ("Born 1964 · loves drama and comedy · watches alone"); "Hidden films" ("3 films that will not come back"); "Your data" ("Reset or delete your profile").
- "Settings": "Email" ("Films you follow: on" or "Off"); "Appearance" (a view switch in the row: "System", "Light", "Dark"); "About CineMatch" ("Where the films come from").

**About you.** The present fields and the sentence that sums them up. Year of birth, company and loved genres show first; never-genres, eras, intensity and the three loved films open under "More questions". An invalid year is explained beside the field ("Enter a year between 1900 and 2026.") and gets the focus. "Save" and "Cancel" are two different buttons; a failed save keeps what was typed.

### 3.16 Onboarding

The first visit opens Tonight. One line under the title invites: "New here? Teach it your taste" and "Not now". Nothing is locked before or after it.

Three steps, one question on a screen. Top line: "Step 1 of 3" and a thin progress bar on the left, "Skip" on the right. The main button "Continue" is fixed at the bottom.

1. "When were you born?" / "Films land differently at 9, 19 and 59. The year is saved with your anonymous profile." / field "Year of birth" (four digits) / "You can change or remove it later in You."
2. See 4.1.
3. "Have you seen this one?" / "Ten ratings are enough to start. You have 4." / one film as a title block (facts, title, feel line) / three buttons of 56 px, one under the other: "Loved it", "It was OK", "Not for me" / the text button "I have not seen it". At the bottom: "Last: **Casablanca**, loved it" and "Undo". The top right says "Finish later"; it opens Tonight and keeps the ratings.

After the tenth rating: "That is enough to start." with "Show my picks" and "Rate more".

## 4. Rules for the remaining parts

### 4.1 Onboarding step 2

Title "What do you like to watch?". Two groups on one screen:
- "Who do you usually watch with?": chips "Alone", "Partner", "Kids", "Friends"; more than one may be chosen.
- "Genres you love": the 11 genre chips; five at most; a counter "2 of 5 chosen". When five are chosen the rest are not pressable and the counter says "5 of 5 chosen. Remove one to change."
A chosen chip has the `--inverse` fill, a check and `aria-pressed="true"`. "Continue" saves; "Skip" saves nothing. The other About you questions are not part of onboarding.

### 4.2 Limits

"Change limits" opens a panel in place under the limits line (`aria-expanded`). It holds the two present radio groups, "Who is watching" (Solo, As a couple, With kids) and "Length" (the present options). A change applies at once; when cards are on screen they are asked for again. "Done" closes the panel. There is no year control: a typed request names years.

### 4.3 Loading, empty and error states

- Loading keeps the space of what will come (skeleton blocks on `--surface-2`, no shimmer under reduced motion) and says what is happening in words after one second ("Finding five films…").
- After eight seconds: "This is slow. Still trying." After a timeout: the message and "Try again" in place.
- A failed request is never shown as an empty list. An empty list says what fills it and offers one button.
- A message stands where the action was, not in a floating toast. A change that can be taken back shows "Undo" in the same place.
- Focus, typed text, chosen values and the rows that did not change stay as they were.

### 4.4 The four scales

| Scale | Low end (under 0.4) | Middle (0.4 to 0.6) | High end (over 0.6) |
|---|---|---|---|
| Tone | Light | Mixed | Dark |
| Pace | Slow | Steady | Fast |
| Intensity | Gentle | Some tension | Intense |
| Story | Easy to follow | Some layers | Layered |

- On a card: the four words in this order in one line.
- In the detail and on Taste: one row for each scale with both end words and five steps (a grid of five cells, 8 px high, 4 px apart, radius 4). The value maps to a step by rounding `value × 4` and adding 1. The step of the film is filled; the others are `--surface-2` with a 1 px `--rule-strong` border. The steps are not focusable and are not inputs.
- Each row has a text for assistive technology: "Tone: light, step 2 of 5. Films you loved: step 3 of 5."
- The card data gains pace and complexity beside tone and intensity.

### 4.5 Emails

All three are plain: one column of 560 px at most, a white background and dark text in every client (`#1b1d1c` on `#ffffff`, 16.9:1; links `#14565c`, 8.3:1; small text `#535956`, 7.2:1), the system font stack, 16 px text, no image, and a plain-text part with the same content. Each ends with the sender name and postal address. Each kind carries the one-click unsubscribe headers (R25).

| Email | Subject | Body, in order |
|---|---|---|
| Confirmation | "Confirm your email for CineMatch" | "You asked CineMatch for: films you follow; new films for your taste." (the chosen kinds) / button "Confirm this address" / "If you did not ask for this, ignore this message. The address is deleted after 7 days." / link "Cancel the request" |
| New for you (R23) | "3 new films for your taste" ("A new film for your taste" for one) | one block for each film, five at most: title (22 px), "March 2026 · 156 min · Science fiction", its reason / button "Open CineMatch" / "You get this at most once in 7 days, and only when there is something new." / links "Stop these emails" and "Email settings" |
| Release alert (R24) | "Dune: Part Three is out" ("2 films you follow are out" for several) | one block for each film: title, "Released on 18 December 2026. Release dates differ by country.", link "Open it in CineMatch" (or "Read about it on Wikipedia" when the film is not in the catalogue) / "You get one email for each film you follow." / links "Stop these emails" and "Email settings" |

No email has a countdown, a loss warning, invented scarcity or a reward that expires (R17).

### 4.6 All badges

- One screen, "All badges", under Stats. Groups in this order: "Release years" (newest first), "Genres", "Eras" (Classics, then the decades), "Collections" (Franchises, TV series).
- One theme is two rows, the "rated" badge and the "loved" badge: name, condition in words, a thin bar and "7 of 10"; an earned badge shows a check and its date in place of the bar.
- Year badges follow the decade names: "2026 Explorer" (rate 10 films released in 2026) and "2026 Fan" (love 10). A year is a theme from 2025 on when it has ten catalogue films (R15). A badge stays earned.
- No locks, no greyed pictures, no medal art. The total is counted, never written into a text.

### 4.7 All fresh films

A screen reached from the shelf: back link "Tonight", title "Fresh films", lead "Released in the last 24 months, closest to your taste first.", the same rows as the shelf, 20 at a time with "Show 20 more", and the link "Coming soon".

### 4.8 Hidden films and Your data

- Hidden films: one row for each film (title, year, genre) with the button "Show again"; after it "It can come back in your picks. Undo". Empty: "No hidden films."
- Your data: "Reset my ratings and lists" and "Delete my profile". Each opens a confirmation in place that names what goes ("This deletes 34 ratings, 6 saved films, 2 follows and your email address.") with a `--danger` button and "Keep it". Year of birth is edited in About you only.

### 4.9 About and the developer page

About explains the anonymous cookie, the profile kept on the server, the optional email address and that a backup holds it; it credits the data sources with their licences. It links the developer page (API description and MCP setup, R28 and R37). Text about where data lives never says "on this device" or "on this machine" for data that the server stores.

### 4.10 Admin

- Admin keeps its own stylesheet and its present text sizes: the admin root sets `--text-xs: 0.75rem; --text-s: 0.875rem; --text-m: 1rem; --text-l: 1.25rem; --text-2xl: 2.5rem`. It takes the new colours.
- Inside Admin the consumer tab bar does not show. One section picker (a native select on a phone, a side list from 1000 px) holds: Overview, Titles, Add title, Jobs, Profiles, Backups, Outbox.
- Outbox (R26): a table with time, kind, recipient masked ("a•••@example.org"), state, and "Preview". With the local transport a line says "Local outbox: nothing was sent."
- Jobs gains "Refresh catalogue" and "Check alerts" (R4, R27): last run, result counts, "Run" and "Retry".
- Profiles gains one column, "Email": "On" or "Off". The address is never shown.
- An action that destroys data keeps its typed confirmation.

### 4.11 Words

- Sentence case everywhere. No exclamation mark outside a film title. "Film", not "movie".
- A button is a verb or a state: "Add to list", "On my list", "Follow", "Following".
- Dates as "18 December 2026", "March 2026", "since 9 December". No countdown ("in 3 days"), no "last chance", no "do not miss".
- The three rating words are always "Loved it", "It was OK", "Not for me".

## 5. Accessibility

1. Text contrast is 4.5:1 or more and the border of every control is 3:1 or more, in both themes (2.2, 2.3).
2. No text is under 14 px; body text is 16 px or more; the card reason is 18 px.
3. Every target is 44 by 44 px or more. A link inside a sentence is the one exception.
4. Every control has a visible word. An icon repeats the word and is `aria-hidden`.
5. Focus is always visible: 3 px `--accent`, 2 px away. The focus order is the reading order.
6. A chosen state is never colour alone: it also has a fill or a check, a heavier weight and `aria-pressed`, `aria-current` or `aria-checked`.
7. The fixed bars stay outside the scrolling content, and a focused control is never under a bar (`scroll-padding` equals the bar heights).
8. Changes are said politely (`aria-live="polite"`); failures use `role="alert"`.
9. With reduced motion there is no transition, no shimmer and no smooth scroll.
10. At 200% zoom and at 320 px width, controls wrap, columns stack, nothing scrolls sideways and the reading order stays.
11. Lists are lists: the five cards are an ordered list, so a screen reader says "1 of 5".
12. Colour of a title block carries no fact alone: genre and tone are also written on the card.

## 6. Requirements

Phone means a 390 by 844 px viewport. "Consumer routes" means every route outside `/admin`.

| ID | Requirement | Acceptance |
|---|---|---|
| D1 | The tokens of section 2 are the only colour, type, space and radius values. | The token test finds every value of section 2 in `tokens.css` and finds the `light-dark()` block and the fallback block equal. |
| D2 | No text under 14 px. | On every consumer route on a phone, no visible text node has a computed `font-size` under 14 px. |
| D3 | Contrast holds. | A unit test computes every pair of the tables in 2.2 and 2.3 and fails under 4.5 for text and under 3.0 for control borders. |
| D4 | No capitals by style, no letter spacing, no shadow. | In the stylesheets outside `admin.css`: zero `text-transform: uppercase`, zero `letter-spacing` above 0, zero `box-shadow` other than `none`. |
| D5 | Targets are 44 px. | On every consumer route on a phone, each `button`, `a` with a button role, `[role=tab]`, `[role=switch]` and field has a box of 44 by 44 px or more. |
| D6 | Focus is visible. | Tabbing through Tonight, Taste and Email: each focused control has an outline of 3 px in `--accent`. |
| D7 | Reduced motion is respected. | With `prefers-reduced-motion: reduce`, every element has a computed `transition-duration` of 0s. |
| D8 | Five tabs with words. | On a phone the bar has exactly five links with the visible texts Tonight, Search, Taste, My list, You, in this order; the current one has `aria-current="page"`. No "More" control exists. |
| D9 | Tonight before a mood fits the first screen. | On a phone with no strip, the 12 mood buttons, the text field and the limits line are inside the viewport above the tab bar with no scroll. |
| D10 | The films come first after a choice. | After a tap on "Cozy" on a phone, the top of the first card is at most 200 px under the viewport top, and its title, reason and "Add to list" are inside the viewport. |
| D11 | The request folds and opens again. | With cards on screen the mood grid is not in the DOM or is hidden; "Change" shows it again with "Cozy" marked and focused. |
| D12 | The card has the order of 3.4. | In the DOM of a card: facts line, title, feel line, reason, director line, actions, detail link, in this order. No element with a single letter as cover exists. |
| D13 | Reason text is at least 16 px. | The computed `font-size` of the reason is 18 px on a pick card and 16 px or more in every row and email. |
| D14 | The reason leads with taste or request. | Unit test: a pick with a `similar_to_liked` fact gives a line that contains the loved title and does not contain the director's name or the critic score. |
| D15 | Five reasons do not repeat a word pair. | For each of the 12 moods, with the empty and with the rated fixture profile: no two of the five lines lead with the same pair of feel words or the same loved film, and no two share their first four words. |
| D16 | The title block follows genre and tone. | Unit test of the class map: each genre of 2.3 gives its family; tone 0.2, 0.5, 0.8 give light, mid, deep; a film with no tags gives the neutral block and no feel line. |
| D17 | Card actions have words and wrap. | Each card has three buttons with the visible texts "Add to list", "Not this", "Seen it". At 360 px width no button is cut and nothing scrolls sideways. |
| D18 | "Not this" replaces in place and can be undone. | After "Not this": the card slot holds another film, the `scrollY` is unchanged, a line with "Undo" is present; "Undo" brings the first film back. |
| D19 | A failed step is the only step repeated. | With the replacement request failing once: "Try again" sends one replacement request and zero feedback requests. |
| D20 | The detail opens in place. | "More about this film" sets `aria-expanded="true"` and shows the reasons list, four scale rows, the excerpt and the rating control inside the same card; the address does not change. |
| D21 | "Hide" and "Not this" differ. | A hidden film is listed in You, Hidden films; a film sent away with "Not this" is not. |
| D22 | A typed request folds and shows what was understood. | After "like Arrival but newer, under two hours": the folded bar holds the sentence, three chips are present, and the first card top is at most 420 px under the viewport top on a phone. |
| D23 | Unused words are named. | For "a silent western from 2024": a text "Not used:" with "silent" is present. |
| D24 | Release words become a chip (R9). | "new comedy" gives the chip "Last 24 months"; "a comedy from 2025" gives "Released 2025". |
| D25 | Nothing fits: one limit at a time. | For a request with no result, one row for each removable limit is present; a tap on a row sends the request without that limit only. |
| D26 | Search before typing is not blank. | With one earlier search and one loved film: "Recent" and "Start from a film you loved" each hold one row or more. |
| D27 | Search rows have a worded action; a series keeps its controls. | Each film result has a button with the text "Add to list" or "Follow"; a series result opens the present series controls. |
| D28 | "Films like this" reuses the results. | From a film's detail, "Films like this" shows the folded line "Like <title> (<year>)" and the four toggle chips; "Lighter" sets `aria-pressed="true"` and asks again. |
| D29 | One film per row on Taste, with worded ratings. | Each row of a pack has one group of three buttons with the texts "Loved it", "It was OK", "Not for me"; no legend element exists; at 360 px width no word is cut. |
| D30 | Packs do not scroll sideways. | The pack chips container has `scrollWidth` equal to `clientWidth` on a phone; "All packs" shows every pack. |
| D31 | The pack shows both badges. | For a pack with six rated and three loved films, the text "Rated 6 of 10" and "Loved 3 of 10" is present. |
| D32 | "Show my picks" says what changed. | After three new "Loved it" ratings and "Show my picks", the first set carries one line that matches "Your ratings changed N of these 5 picks." or "These five are the same as before your new ratings."; N equals the count of film ids that are not in the set computed without those ratings. The line is absent on the next set. |
| D33 | My list has three views. | The view switch has three parts, Saved, Following, History; each Saved row shows the saved reason and a button "Seen it". |
| D34 | History is compact. | A History row is at most 88 px high on a phone and shows the rating as a word; a tap opens the rating control and "Remove this rating". |
| D35 | Stats starts with the hit rate (R13). | With ten rated picks split 6, 3, 1: the first panel shows "6 of 10" and the three counts 6, 3, 1; the three bars have the same colour; no "%" stands in the panel. With no rated pick the panel shows the first-day text. |
| D36 | Film weeks only count up (R16). | The panel shows the count for the current year and one line for each earlier year; no text names a week without a film. |
| D37 | Year badges and their pack (R15). | A profile with ten rated films of 2026 has "2026 Explorer" under Earned; Stats links to the pack "Films of 2026" on Taste. |
| D38 | Stats is short. | With 12 ratings the Stats page is at most 3000 px high on a phone with "More about your viewing" closed. |
| D39 | "Seen it?" asks one film at a time (R14). | With four films saved eight days ago: one question shows; after a rating none shows until the next load; at most three in a visit; "Not yet. Do not ask again" removes it for good and the film stays in Saved. The question is under the chooser or under the cards. |
| D40 | The shelf marks what is new (R11, R12). | After a refresh that adds three fitting films, the next visit shows three "New" marks and the sentence "3 are new since <date>"; a reload keeps them; the next visit shows none. Each row has "Add to list". |
| D41 | The strip says what changed. | With one released follow and two new films, the strip holds two lines and one close button; after "Close" it is absent on reload. On a first visit it is absent. |
| D42 | The fresh pick is marked (R8). | The film from the kept place has the mark "Fresh" and a reason that starts with "Released in <month> <year>"; no other card starts so. |
| D43 | Coming soon shows dates as known (R18). | A film with a full date, one with a month and one with a year show "Expected 26 March 2027", "Expected October 2027", "Expected 2028"; each row has a Wikipedia link; at most 20 rows show before "Show 20 more". |
| D44 | Follow is a toggle with a word (R19). | "Follow" becomes "Following" with `aria-pressed="true"` with no navigation; a reload keeps it; pressing it again shows "No longer following. Undo". |
| D45 | Following puts Released first (R20). | With one released and two coming follows: the Released group stands first; a catalogue film has "Add to list" and "Seen it"; a film outside the catalogue has neither; nothing is in Saved without a tap. |
| D46 | Email starts off and needs a choice (R21). | Both switches have `aria-checked="false"` on first load; "Send the confirmation" with no kind shows "Choose at least one kind of email."; with a bad address it shows the address error and focuses the field. |
| D47 | Email shows one state. | Exactly one of the three states (no address, waiting, confirmed) is in the DOM. The confirmed state shows the address masked. |
| D48 | Deleting the address is one step (R22). | One activation of "Delete this address" removes the address and shows "Address deleted."; turning the last switch off shows the in-place question first. |
| D49 | A minor is not offered email (R21). | With a year of birth under 18 years ago: You has no "Email" row and Coming soon has no email link. |
| D50 | The landing pages need no cookie (R25). | Each of the four pages of 3.14 renders with no cookie and shows no tab bar. |
| D51 | The emails are plain and honest (R17, R23 to R25). | Each template has a plain-text part, no `<img>`, the sender line, and a "Stop these emails" link (the confirmation has "Cancel the request"); the copy checklist of R17 passes. |
| D52 | You shows current values. | Each row of You has a second line with a value; "Appearance" switches the theme with no reload. |
| D53 | Onboarding is three steps and never a gate. | A first visit opens Tonight with moods usable; each onboarding step has one heading, "Skip" or "Finish later", and no tab bar; step 3 shows one film and three buttons of 56 px or more. |
| D54 | Laptop layout. | At 1280 px Tonight and Taste have three columns and the five cards are five rows of equal width; at 1040 px they have two; no consumer route scrolls sideways at 1000 px. |
| D55 | Admin stands apart. | Inside `/admin` the consumer tab bar is absent, text sizes equal the present ones, and the picker lists Outbox; Profiles shows "On" or "Off" and no address. |
| D56 | Words follow 4.11. | A copy test over the English strings finds no "!" outside film titles, no "movie", and none of the phrases of the R17 checklist. |
| D57 | Errors are not empty lists. | With a failing list request, My list shows the error text and "Try again" and does not show the empty text. |
| D58 | Automated accessibility check. | An axe run on Tonight (both states), Taste, My list, Stats, Coming soon and Email reports no serious or critical issue in the light and in the dark theme. |

## 7. Build order

Each step is one pull request with at most three units. The first four need no new data. Steps S5 to S8 are the screen units of the plan's pull requests and wait on them.

| Step | Units | Requirements | Notes |
|---|---|---|---|
| S1 Tokens and base | U1 colour, type scale and shadows in `tokens.css`, with the admin scope of 4.10; U2 base rules: no capitals, hairlines, focus ring | D1 to D7, D13 (floor) | The reason text reaches 16 px here, because the token it uses moves from 14 to 16 px. |
| S2 Tonight answers first | U1 folded request, always-visible text field, mood buttons; U2 the film card and its in-place detail, with pace and complexity in the card data; U3 reason line rules | D9 to D21 | The card reason becomes 18 px. The rule that five reasons repeat no word pair lands in U3. |
| S3 Five tabs and Taste | U1 navigation and the You screen; U2 Taste rows, pack chips, pack progress; U3 the line after "Show my picks" | D8, D29 to D32, D52 | The line that says how many picks changed lands in U3. |
| S4 Lists and Search | U1 My list with Saved and History; U2 Search rows, the state before typing, "Films like this"; U3 typed-request chips, unused words, "nothing fits" | D22, D23, D25 to D28, D33, D34, D57 | |
| S5 Fresh on Tonight | U1 shelf rows, "New" marks, "All fresh films"; U2 the strip; U3 the "Fresh" mark, the release reason and the release chips | D24, D40 to D42 | With PR3 and PR4 of the plan. |
| S6 Game parts | U1 Stats; U2 "Seen it?"; U3 the year pack and "All badges" | D35 to D39 | With PR5. |
| S7 Coming soon | U1 the list and Follow; U2 Following in My list; U3 the release line in the strip | D43 to D45 | With PR7. |
| S8 Email | U1 the Email screen with its three states; U2 the landing pages; U3 the three templates | D46 to D51 | With PR8 and PR9. |
| S9 First visit and the rest | U1 onboarding in three steps; U2 About you, Your data, Hidden films, About; U3 Admin | D53 to D56, D58 | The Outbox page rides with PR8. |

If only one step can be done, do S2: the folded request and the reason order.

## 8. Decisions that differ from today

- The accent moves from vermilion to deep petrol, so that red means an error only. It is a value change in one file.
- The letter tile is replaced by the title block. The generated cover art and its tokens are removed after S2.
- "It was OK" stays a rating that does not tune picks; Taste now says so in one line.
- The Similar tab and the History tab are removed; their content moves (3.8, 3.10).
- Stats loses its place in the bar; the hit rate shows on You.
- Badge names do not change in this work.

## 9. Risks

**Width at 390 px and under**
- The three card actions need about 314 px of the 318 px inside a card. They must wrap (`flex-wrap`), and D17 tests 360 px.
- The rating control gives 106 px for each part inside a card and 116 px in a row. "Not for me" fits at 16 px only with no icon inside the control; do not add icons there. Under 340 px the three parts stack.
- "Following" with a check beside a two-line title leaves about 190 px for the title. Titles wrap; the button never shrinks under 112 px.
- The feel line can take two lines ("Dark · Steady · Some tension · Some layers"). The block grows; do not cut the line.
- Two fixed bars (the folded request, about 72 px, and the tab bar, 64 px) take 136 px of 844 px. On a viewport under 600 px high the folded request must stop being fixed.

**Plain CSS**
- The title block needs 15 colour tokens in two themes and a class for each family and depth; the token test must cover them or a pair will drift.
- `light-dark()` needs the fallback block; every new colour is written three times there.
- The in-place detail changes the height of a card. Without `overflow-anchor` handling, the page can jump when a detail above the viewport closes.
- The type scale moves every screen one step up. Rows that were tuned for 14 px will wrap. Admin is protected by its own scope (4.10); every other screen needs a look in S1.
- Five-step scales need a text alternative; a CSS grid alone says nothing to a screen reader.

**Contrast**
- `--rule` is 1.3:1 (light) and 1.6:1 (dark). It may separate rows; it must never be the only edge of a control.
- `--accent-soft` is 1.15:1 against the page. A chip is found by its border and text, a mark by its text.
- In the dark theme a deep title block is 1.2:1 against the page. The card body under it marks the card; the block must not stand alone on `--bg`.
- `--ink-muted` on `--surface-3` is 5.4:1, the lowest text pair. Do not put muted text on a tint darker than `--surface-3`.
- The track of a progress bar is not visible enough to read a value from; the number beside it is required.

**Clear to a person of 60**
- "Following" is a state and a button at once. "Undo" after a tap limits the harm; check it in a usability test.
- The folded request hides the moods. "Change" must look like a button, and the test should ask a person to pick another mood.
- "Seen it" and "Add to list" stand side by side; a person may press "Seen it" for "I want to see it". The rating control that follows, with "Not seen yet", is the correction.
- The title block colour may be read as a rating or a warning. It is decoration; nothing in the interface may explain it as a value.
- "It was OK only marks a film as seen" is a rule people do not expect. It stands on Taste in plain words.
- Present badge names such as "Starship Captain" and "Binge-Watcher" are more playful than the rest of the interface. They stay for now; review them after the first usability test.

**Content and data**
- The reason is now the largest line after the title. A profile with no ratings has no "which you loved"; its reasons rest on mood words, and the no-repeat rule can leave a weaker one on the fifth card. Check the 12 moods with an empty profile before S2 ships.
- The counts in "nothing fits" cost one query for each limit. Show the row with no count when the answer takes more than one second.
- The line after "Show my picks" needs a second ranking with the earlier ratings. It runs once, on that first set only.
- A "comparison inside the set" ("the slowest of these five") is not built: it turns false when a card is replaced.
- Coming soon has no taste order: a film that is not out has no taste data.
- Text about where data lives must match the server: the profile and the email address are stored on the server, and a backup holds them.
