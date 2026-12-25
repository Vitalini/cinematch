---
title: Film Images - Plan
type: feat
date: 2026-12-25
artifact_contract: ce-unified-plan/v1
execution: code
---

# Film Images - Plan

## Goal Capsule

- **Objective:** a person who has set up the optional TMDB layer sees the film's real backdrop on the open film and its real poster in the small choices and rows. A person who has not sees today's screens, unchanged.
- **Means:** the server fetches an image once, keeps the file on disk and serves it from its own address (KTD1). The browser never talks to TMDB. One new column holds the backdrop path (KTD3). One component decides what a box shows (KTD8).
- **Authority:** the owner decisions below, then the TMDB terms, then the project's hard rules, then this plan, then the image design. The design's values that this plan accepts stand in the tables here. Where the design conflicts with a rule or the terms, the rule wins, and the text says so.
- **Start:** after the "New releases" branch (units 5 and 6 of `.docs/plans/2026-12-24-new-releases-plan.md`) is merged.
- **Shape:** 6 units in 2 pull requests. PR 1 (U1 to U3) is the server and shows nothing new. PR 2 (U4 to U6) is the screens.
- **Stop conditions:** a unit needs a change in `src/engine/`, `src/server/candidates.ts`, `src/llm/`, `src/data/axes/`, `src/data/embed/` or `src/server/public/`; a pick changes; a screen without a token changes by one pixel or one request; the independent check of KTD1 or KTD2 rejects it. Stop and report. Do not work around it.

---

## Product Contract

### Owner decisions, already taken

- Images are display only, optional, and off without a token. With no token, or with the layer switched off, every screen is exactly as today.
- No real image is committed. README pictures keep the drawn scenes.
- The year of birth, the About you answers and the ratings never leave the machine. Nothing about the profile is sent to TMDB (KTD1 states what TMDB can still see).
- The present TMDB guards stay: no TMDB data in embeddings, ranking, reasons, LLM prompts or the public API; rows over six months are never shown; `npm run tmdb:purge` deletes all.

### Requirements

- R1. With the layer on, a film with a backdrop shows it in the wide places: the open film, the taste row, the saved and history rows.
- R2. With the layer on, a film with a poster shows it in the portrait places: the five choices, "Films like this", search results, hidden films, release rows, and beside the text in the opened details.
- R3. A film without the image a place needs keeps its drawn scene there. So does a film whose image fails, is refused or is late.
- R4. The browser sends no request to any host but the app's own.
- R5. No image file is older than 150 days, and none outlives its database row past the next sweep. A purge deletes the files with the rows.
- R6. The image cache never grows past 512 MB. A nearly full disk never stops the app.
- R7. Every word over a picture has a contrast of at least 4.5:1, over a white, a black and a busy picture, in both themes. No film gets its own setting.
- R8. No picture moves the page: layout shift is 0 with an early, late, missing or broken image.
- R9. The first screen of picks holds at most six decoded film pictures at 390 and at 1440 px.
- R10. The TMDB credit stands on every page that shows film pictures and on About, before the first image is ever shown.
- R11. Two people with the same profile get the same picks with the layer on and off.

### Acceptance examples

- AE1. No token: the page asks for no `film-images` address, has no "TMDB" text, and each choice is 63 × 53 px at 390 px as today.
- AE2. Layer on, the open film has a backdrop and the five choices have posters: 6 film pictures, no drawn scene, credit under the content.
- AE3. Layer on, the open film has a poster only: the large place keeps the scene, the choice shows the poster, the opened details show the poster beside the text.
- AE4. The image host is down: every place shows its scene, nothing moves, no error text, one log line.
- AE5. A release that is not in the catalogue keeps its scene. The app does not ask TMDB about it.
- AE6. After a purge a request for any image answers 404 and the cache folder has no file.

### Scope out

- Images of people, logos of films, trailers, several posters per film, posters by country or language.
- A TMDB request for a release outside the catalogue. That is the optional U7 of the releases plan.
- Series: they keep drawn scenes. No table holds TMDB data for them.
- The fact panel and the full card for releases that the image design proposes. The releases screens keep their layout.
- Images in the public API, in exports, in the admin and in README.
- A change of tokens, type or colours.

---

## Planning Contract

### Evidence: what the sources say

Read on 2026-12-24. "Terms" is `https://www.themoviedb.org/api-terms-of-use`, marked "last updated on: October 20, 2023".

| # | Claim | Source and words | State |
|---|---|---|---|
| E1 | Images are covered by the terms | Terms 1.A: TMDB Content is "any content (including audio or visual content) or other information available through, on, or from the TMDB APIs or TMDB" | verified |
| E2 | A cache may live six months | Terms 1.C: not "Cache, for longer than 6 months, any information obtained through or from TMDB or the TMDB APIs" | verified for information; no page names image files, so for files it is **our reading** |
| E3 | Serving an image from our own server | no page of the terms, the FAQ or the image guide (`https://developer.themoviedb.org/docs/image-basics`, updated 2025-10-01) allows or forbids it, and none speaks about hotlinking either | **unverified** |
| E4 | No derivatives | Terms 1.C: not "Make derivatives of the TMDB APIs or TMDB Content" | verified; whether a crop by CSS counts is not stated, **our reading: no** |
| E5 | No hiding | Terms 1.C: not "Attempt to cloak or conceal Your identity, or the identity of any… Application(s) that accesses TMDB" | verified |
| E6 | No excess | Terms 1.C: no application that "uses an excessive amount of bandwidth"; no number is given | verified |
| E7 | Machine learning | Terms 1.C: not "Use the TMDB APIs or TMDB Content in connection with, including for training, a machine learning (ML) or artificial intelligence (AI) based Application". Terms 2.A lists "interactive query-response systems (including… any other machine learning based interactive query-response systems…)" among commercial uses that need an agreement | verified words; whether display inside this app is allowed is **not settled** (KTD2) |
| E8 | Deletion | Terms 1.D: on termination "promptly delete or otherwise purge all TMDB Content, including any cached content" | verified |
| E9 | Credit | Terms 3: "You must use the TMDB logo", "less prominent than the logos or marks that primarily describe or identify Your Application", and "place the following notice prominently in or on Your Application" | verified |
| E10 | Place of the credit | FAQ `https://developer.themoviedb.org/docs/faq`: "within your app's About or Credits section". Do not change the logo's colour, aspect ratio or orientation | verified; Terms 3 asks for more ("prominently"), and the terms win |
| E11 | Backdrop costs no request | `https://developer.themoviedb.org/reference/movie-details`: one answer holds `backdrop_path`, `poster_path`, `vote_average`, `vote_count` | verified |
| E12 | Sizes | `https://developer.themoviedb.org/reference/configuration-details`: posters w92 to w780, backdrops w300, w780, w1280, and `original` | verified in the documented example, not with a live call |
| E13 | Rate | `https://developer.themoviedb.org/docs/rate-limiting` (updated 2025-10-20): limits "somewhere in the 40 requests per second range", they may change, respect 429 | verified for the API; nothing is stated for the image host |

**Measured** with `HEAD` requests, JPEG:

| File | Mean | Largest | Films |
|---|---:|---:|---:|
| poster w154 | 11.7 KB | 23.4 KB | 12 |
| poster w342 | 40.5 KB | 60.9 KB | 12 |
| backdrop w780 | 122 KB | - | 1 |
| backdrop w1280 | 305 KB | - | 1 |

One film in all four sizes is about 0.48 MB; the two backdrop sizes rest on one sample. A missing file answers 404 with `text/html`. The host turns a file into WebP when the request accepts it; no page describes that, so the server does not use it.

### Evidence: what the code does today

- `src/data/tmdb/client.ts` asks once for each film, one request after the other, at most 20 a second, and stops after three 429 answers. `backdrop_path` is in the answer and is dropped.
- `src/data/tmdb/enrich.ts` and `purge.ts` open the data folder themselves. One process holds a PGlite folder, so today both need the server stopped. `src/data/releases/refresh.ts` already has the pattern that hands the work to the running server (`runServerJob`, `refuseUnmarkedServer`).
- `FilmView.tmdb.posterUrl` goes to the browser in JSON and nothing shows it.
- `e2e/open-film.spec.ts` already proves 4.5:1 for the open film over a pure white and a pure black picture in both themes. The shades do not depend on the picture.
- `e2e/picks.spec.ts` allows at most six decoded images at 390 and 1440 px. A drawn scene is also an image and counts.
- `public/tmdb-logo.svg` is **not** in the repository and never was, and git does not ignore it. README tells the person to save it. The build copies `public/` addresses, so a logo that is added after `npm run build` may not be served until the next build.
- The last migration is `0009`. This plan uses `0010`; U1 checks that the number is still free.

### Key decisions

The two marked decisions carry the rest. They got an independent recheck before U1 (last section).

#### KTD1 (check first). The server fetches an image once and serves it from its own address

- **Claim:** a local route is better than the browser asking TMDB's image host, for the person's privacy, and the terms do not forbid it.
- **How:** `GET /api/v1/film-images/{filmId}/{kind}/{size}?v={tag}`. The server looks up the film's fresh row, builds the address from a fixed host and the stored path, fetches the file, stores it unchanged and answers. The next request reads the disk.
- **Evidence:** with direct images the image host, which a delivery network of a third party serves, sees each person's address, the time and every film, at every view that is not in the browser's cache. The app has the rule that a page makes no outside request, and a test holds it. E1 and E2 cover content kept under six months.
- **What TMDB can still see:** the server's address, and that some film's file was asked for, once in about 150 days for each file. On a home machine the server's address is the household's. The app shows a film because the profile led to it, so the list of asked files is a weak hint of taste. No rating, answer, profile id, cookie or page address is sent. README and About say this in one sentence. This is less than what direct images show, and it is not zero.
- **Rejected:**
  - *Direct from the browser:* the reasons above. It would also need no disk and no route, and it stays the fallback if TMDB answers that a local copy is not allowed (see the owner step).
  - *The image optimiser of the framework:* it encodes the picture again, which comes near "derivatives" (E4), and it is a general proxy that needs its own limits.
  - *Fetch every image in advance:* it would remove the hint of taste. The w154 posters alone are 12,600 requests and about 147 MB; all sizes are about 6 GB. That is bulk copying for one person who sees a few hundred films (E6).
  - *Resize on the server:* a derivative (E4) and a new native dependency.
- **What proves it wrong:** a statement by TMDB that files must come from its host; a term that treats a stored file as something other than cached content; a way for a request to make the server call another host or an unlisted path.

#### KTD2 (check first). Images stay display only, and that is our reading of the machine learning clause

- **Claim:** showing images beside picks that were made without any TMDB data is the same kind of use as the TMDB rating that the app shows today. This plan does not widen the kind of use; it widens the amount.
- **Evidence:** the ranking reads Wikidata and Wikipedia only. A lint rule and tests keep TMDB out of `src/engine`, `src/server/candidates.ts`, `src/data/axes`, `src/data/embed`, `src/llm` and the public API. The recorded project rule is "TMDB is display-only".
- **Against it:** E7 says "in connection with", which is wider than "as an input of". The app ranks with an embedding model on the machine. A strict reader can say that the whole app is an "AI based Application", and then the present rating is out too.
- **Decision:** go on, with these limits: off without the person's own token; non-commercial use only; one switch and one purge command; the ban list grows with the new modules. The question to TMDB is an owner step. A "no" from TMDB turns the default to off and removes the layer; PR 2 is separate so that this costs one revert.
- **Rejected:** wait for the answer first (the layer is off by default and can be removed; the owner can still choose to wait, see Owner steps); drop images (the owner decided to have them).
- **What proves it wrong:** a TMDB answer or a published statement that display inside an app with a local model is not allowed.

#### KTD3. One nullable path and one "asked" mark

- Migration `0010` adds `backdrop_path text` (nullable) and `backdrop_asked boolean not null default false` to `tmdb_display`. A null path alone cannot tell "never asked" from "this film has none", and a second run would ask for those films for ever.
- The enrich run takes a film when it has no row, or its row is older than 150 days, or `backdrop_asked` is false. It writes over the row in place. Today it first deletes the rows older than 150 days; from now on it deletes only rows older than 180 days or with a changed TMDB id. Ratings stay visible during the run.
- Popular films come first, as today. A stopped run goes on where it stopped.
- **Cost of the first run:** at most 12,600 requests. The limit of 20 a second gives a floor of 10.5 minutes. The run is serial, and a request took 0.03 to 0.15 s without a token, so the estimate is 11 to 35 minutes. The server stays up.
- **No long stop:** enrich and purge become admin jobs. The command hands the work to the running server when there is one, and opens the folder itself when there is none, as `releases:refresh` does. The only stop is the restart for the new version, where the migration runs.
- **Rejected:** a separate backdrop table (one more six-month rule for the same row); an empty string for "none" (a hidden meaning); a delete of all rows and a fresh run (ratings vanish for the length of the run).

#### KTD4. Four files for each film, 512 MB, oldest use leaves first

- Sizes: poster `w154`, `w342`; backdrop `w780`, `w1280`. The page takes the smallest one that is at least 0.9 of the target width, else the largest. `original` is never used, because it has no upper size.
- The cap is a constant, 512 MB. That is more than 1,000 films in all four sizes. When a write passes it, files that were not used for the longest time go until 90% is left. "Used" is the file time, written at most once a day for each file.
- A film whose image was seen costs, typically, one w154 poster; an opened film adds one backdrop. 1,500 seen films with 300 opened are about 18 MB + 92 MB = 110 MB.
- **Little disk:** below 1 GB free, or on a "no space" error, the server answers from memory, stores nothing and logs once for each hour. It checks again at the next image.
- **Server memory:** at most 4 downloads at a time, each at most 2 MB, so 8 MB.
- **Browser memory:** a w1280 picture is 3.7 MB decoded and a w154 poster 0.14 MB. The first screen of a phone is about 4.4 MB.
- The folder is `tmdb-images` under the cache root (`CINEMATCH_CACHE_ROOT`, default `data/cache`). It is outside the database folder, so backups do not hold images.
- **Rejected:** no cap (6 GB in the worst case, on a disk that may be nearly full); a setting for the cap (nobody needs it yet); files in the database (backups and the write log would grow).

#### KTD5. The route is a lookup, not a proxy

| Guard | Value |
|---|---|
| Host | constant `https://image.tmdb.org/t/p/`; the built address is parsed and its host compared again |
| Path | only from `tmdb_display`, and only when it matches `^/[A-Za-z0-9_-]+\.(jpg\|png)$`; checked when stored and again when used. An SVG logo path is refused |
| Request values | `filmId` matches `^Q[1-9]\d*$`; `kind` and `size` from a fixed table; `v` is never read by the server. No host, path or address is ever read from the request |
| Redirects | refused |
| Time | 8 seconds for the whole download |
| Size | 2 MB, counted while the bytes come, whatever the length header says |
| Type | the first bytes must be JPEG or PNG, and the answer's type must agree. The server sends the type it found, never the one it was told |
| At a time | one download for each file; 4 in all; 32 wait; more get 503 |
| Budget | 240 downloads in 10 minutes and 3,000 in a day for the whole server; more get 503 and the page keeps its scene. Without this, anyone who can open the site could walk the catalogue and copy it |
| Missing file | a 404 is remembered for a day |
| Sent | the honest `CineMatch/<version> (<repository URL>)` agent string (E5). No cookie, no referrer, no token |
| Answer | `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: same-origin`, `Content-Security-Policy: default-src 'none'`, `Cache-Control: private, max-age` of at most one day and never past the life of the row |
| Other sites | `Sec-Fetch-Site: cross-site` or `same-site` gets 403 |
| Layer off | 404, and no outside request |

- The route is part of the app's own API, as `/api/v1/films` is. The modes of `PUBLIC_API` rule `/api/public/v1` only; they neither open nor close this route. The public API has no image field and no image address, and its lint ban covers the new modules.
- The route reads no session and sets no cookie, because opening a session creates a profile.
- Files are written under a temporary name and then renamed, so a half file is never served.
- **Rejected:** the path or an image address in the request (an open proxy with one mistake); a signed address (a secret to keep, for data that the server can look up).

#### KTD6. Files follow the rows

- A file name holds the film id, a hash of the TMDB path and the day of the download. The route serves a file only when there is a fresh row, the hash is the hash of the row's path, and the file is at most 150 days old. So an old file is never shown, also when no sweep ran.
- `sweepImages(db)` deletes every file that fails this rule and every temporary file. It runs when the server starts, after enrich, purge and restore, and at the first image request of a new day.
- The start sweep also deletes rows older than 180 days. Today such rows are hidden but stay until the next enrich run, which E2 does not allow for ever.
- `tmdb:purge` deletes the rows, then the folder. It deletes nothing outside `tmdb-images`.
- **Limits, stated in README:** a browser can keep an image for one day after a purge. A backup made earlier still holds the old rows (text, no images); after a restore the sweep removes what is too old. To remove all TMDB data, delete those backups too.

#### KTD7. One switch, known before the first paint

- The layer is on when all are true: `TMDB_API_TOKEN` is set; `public/tmdb-logo.svg` exists; `FILM_IMAGES` is not `off`; at least one fresh row has an image path. No approved logo means no image, because E9 asks for the logo.
- Without a token the answer is "off" without a database read. Otherwise the answer is kept for 60 seconds and is dropped after enrich, purge and restore.
- A new `src/app/(pages)/layout.tsx` reads it on the server for each request, so the first paint has the right shapes. An error or a running restore means "off". The root layout stays static.
- `FilmView` gets `images?: { poster?: string; backdrop?: string }`. The value is the short hash (the `v` of the address), not a TMDB path. `posterUrl` leaves the JSON.
- **Rejected:** the browser asks for the state after the first paint (the choices would change shape under the finger); a build-time setting (the token is a run-time value).

#### KTD8. What a box shows, and when

One rule, by the size that `FilmArt` already has:

| `FilmArt` size | Image | Else |
|---|---|---|
| `full`, `row` | backdrop, `cover`, position 50% 42% | scene |
| `thumb` | poster, `contain` on `--night`, 1 px inset edge, `--radius-s` | scene, in the same portrait box |
| details poster (new) | poster | nothing; the text takes the full width |

1. The box has its final size and the scene's ground colours from the first paint, as today.
2. A film with an image asks for it when the box is near. No scene is drawn yet, because a scene is a decoded picture too and two for each box break R9.
3. The image is decoded off the page and then shown, if the box still belongs to the same film. It fades in over 180 ms. With reduced motion it appears at once.
4. After 400 ms without an image the scene is drawn. A later image replaces it and the scene leaves the page.
5. A failure draws the scene. There is no second try in this visit of the page.
6. On a screen below 640 px, at most six images start before the first scroll, key or tap. Other boxes draw scenes. After that the present look-ahead of 600 px applies. On every screen at most four images load at one time.
7. A theme change does not fetch an image again.
8. The grain over a large scene is not put over an image (E4, and the design asks for no tint).
9. `alt` stays empty: the title stands beside every picture, and a poster's alt text would say it twice. The details poster follows the same rule.

- **Contrast:** the present shades stay. They hold for white and black. No image is measured, tinted or treated by film. Rows get the same proof as the open film (U4).
- **Rejected:** a colour taken from each image (a choice by film, forbidden by R7, and work on the content); scene first, then image (two decodes in each box).

#### KTD9. The design's three doubts

- **a) Portrait choices in place of today's landscape crops: accept, with the layer on only.** A 2:3 poster cut to 63 × 53 loses its title and most of its face. All films of one set have the same shape, also those with a scene, so nothing jumps. It adds 25 px at 390 px. Two present checks bound it: the choices end above the dock, and "Add to list" ends at 480 px or higher. If a fixture film breaks a bound, the box is 44 × 66 on phones; the bound does not move. Rejected: backdrops in the landscape boxes. It keeps the layout, but people know a film by its poster, and at 63 px a backdrop is a blur.
- **b) A poster mounted over the drawn scene when there is no backdrop: reject.** It needs a scene and a poster in one place. With five choices that is seven pictures, and R9 allows six. It also puts TMDB's art into our drawing, the nearest thing here to a derivative (E4). The film keeps its scene in the wide place and shows its poster in the small one and in the details.
- **c) The credit in each page footer and not on About alone: accept.** E9 says "prominently in or on Your Application", and that outranks the FAQ's "About or Credits section". It is one component under the content.

#### KTD10. The credit

| Item | Footer | About |
|---|---|---|
| Pages | Tonight, first run, search, saved list, history, films like this, hidden films, new releases | `/about` |
| When | layer on, whatever images the page has at that moment | as today, when a fresh TMDB row exists |
| Logo | the approved "short" blue logo, unchanged, 80 px wide on a `--night` field of 100 × 33 px, accessible name "TMDB" | as today, 120 px |
| Link | "Film images from TMDB" → `/about` | the present link to TMDB |
| Notice | "This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB." 14 px, `--ink-muted` | the same words, 16 px |
| Added text | - | "TMDB provides the posters and backdrops where it has them. This app fetches each one from TMDB when it is first needed and keeps a copy for at most 150 days. The images do not affect your picks. The drawings are by CineMatch." |

- The dark field stands behind the logo in both themes, so its colour is never changed. The mark is smaller than the CineMatch mark in the header.
- The words are those of Terms 3. The FAQ has a shorter form; the terms win.
- With the layer on, the content area is at least one screen high, so the footer is under the first screen from the start and late content never pushes it (R8). Under it stay `--tabbar` + `--space-7` + the safe area on a phone, and 64 px on a laptop.
- The logo is a small vector under the first screen. The count of R9 is for film pictures; the check leaves the logo out by name.
- `/you`, `/you/data` and `/stats` show no film pictures and get no credit.
- The logo stays out of the repository, as today. It becomes a line in `.gitignore`. Tests use a drawn stand-in.

#### KTD11. What the releases shelf and page show

- `ReleaseRow` hands its catalogue film to the same row component. A listed film that is in the catalogue and has a fresh row shows its poster in the portrait box. Every other release shows its scene in the same portrait box. In the lists that the releases plan measured, about 70 of 100 releases have no catalogue card, so most rows keep scenes, and that is correct.
- The covers of the entry button stay plain grounds. No image is asked for before the shelf is open.
- The rows on the shelf keep their present look-ahead setting, so the closed shelf adds nothing to R9.

### Sizes of the places

Target is the width in real pixels at 1x and 2x. A screen of 3x counts as 2x. A backdrop target is the larger of the box width and 16/9 of its height.

| Place | 390 px | Target | File 1x / 2x | 1440 px | Target | File 1x / 2x |
|---|---|---|---|---|---|---|
| Open film | 390 × 347 | 617 / 1234 | w780 / w1280 | 979 × 540 | 980 / 1960 | w1280 / w1280 |
| Taste row | 350 × 225 | 400 / 800 | w780 / w780 | 385 × 265 | 472 / 944 | w780 / w1280 |
| Saved, history | 350 × 232 | 413 / 826 | w780 / w780 | 589 × 275 | 589 / 1178 | w780 / w1280 |
| Choices, films like this | 52 × 78 | 52 / 104 | w154 / w154 | 48 × 72 | 48 / 96 | w154 / w154 |
| Search, hidden, releases | 60 × 90 | 60 / 120 | w154 / w154 | 68 × 102 | 68 / 136 | w154 / w154 |
| Details poster | 76 × 114 | 76 / 152 | w154 / w154 | 104 × 156 | 104 / 208 | w154 / w342 |

Steps between: choices are 44 px wide below 379 px and 62 px from 640 to 999 px; rows are 52 px wide below 360 px; the details poster is 60 px wide below 360 px. The open film on a 2x laptop gets 1280 for a target of 1960. That is accepted: the next size is `original`.

### Flow

```mermaid
flowchart TD
  B[Box is near the screen] --> H{Layer on and film has this image?}
  H -- no --> S[Drawn scene]
  H -- yes --> R[GET own address]
  R --> D{Fresh row and valid file on disk?}
  D -- yes --> F[Answer from disk]
  D -- no row --> N[404] --> S
  D -- row, no file --> G{Budget and queue free?}
  G -- no --> X[503] --> S
  G -- yes --> T[Fixed host + stored path]
  T --> C{JPEG or PNG, at most 2 MB, 8 s?}
  C -- no --> S
  C -- yes --> W[Store when the disk allows it] --> F
```

---

## Implementation Units

| Unit | Title | PR | Needs |
|---|---|---|---|
| U1 | Backdrop paths, and enrich and purge as server jobs | 1 | releases branch merged, KTD1 and KTD2 checked |
| U2 | The image store and the route | 1 | U1 |
| U3 | The switch, the film data and the clean-up of files | 1 | U2 |
| U4 | The credit, the picture rule and the wide places | 2 | PR 1 merged |
| U5 | The portrait places | 2 | U4 |
| U6 | The worst cases in the browser, documents, full gate | 2 | U5 |

Each unit is one work run. It ends with one commit and `bash scripts/gate.sh` printing `PASS`.

**No unit may touch:** `src/engine/`, `src/server/candidates.ts`, `src/server/recommend-core.ts`, `src/llm/` (tests only), `src/data/axes/`, `src/data/embed/`, `src/server/public/` (tests only), `eval/`, the scene generator in `src/art/`, the live folder. No unit calls TMDB: all tests inject the fetch or use recorded answers.

### U1. Backdrop paths, and enrich and purge as server jobs

- **Goal:** a live catalogue gets its backdrop paths while the server runs.
- **Files:** `src/db/schema.ts`, `drizzle/0010_*.sql` and `drizzle/meta/`, `src/data/tmdb/client.ts`, `src/data/tmdb/enrich.ts`, `src/data/tmdb/purge.ts`, `src/server/admin/job-kinds.ts`, `src/data/tmdb/__tests__/enrich.test.ts`, `src/db/__tests__/schema.test.ts`, the job kind tests in `src/server/admin/__tests__/`. This plan goes into `.docs/plans/` in the first commit.
- **Change:** the two columns of KTD3. `TmdbMovie` gets `backdropPath`. A path that fails the pattern of KTD5 is stored as null. The run selects and deletes as KTD3 says. Two job kinds, `tmdb-enrich` (`limit` optional) and `tmdb-purge`: no model, `changesCatalog: false`, `yieldToLoop` after each film, progress in films. The two commands use the pattern of `releasesCommand`. With no token or no logo, the job and the command end with today's `SKIP` text.
- **Tests that fail before the unit:**
  - an answer with `backdrop_path` ends in the row; an answer with null ends as null and asked;
  - 5 films, 2 of them with old rows that were never asked: the first run makes 5 requests, the second 0;
  - during a run each of the old rows keeps its rating at every step;
  - a row of 151 days is asked again and is not deleted first; a row of 181 days is deleted;
  - a run that stops after 2 of 5 films asks for exactly 3 in the next run;
  - a path `/x.svg`, `//host/x.jpg` or `/a/../b.jpg` is stored as null;
  - with a live server marker the command opens no database and sends one job.
- **Acceptance:** the tests above; a database at `0009` with 3 TMDB rows opens with the new code and keeps the 3 ratings; the gate prints `PASS`.
- **Next unit needs:** the column names, the path pattern as one exported function, the two job names.

### U2. The image store and the route

- **Goal:** one safe address gives the bytes of one image.
- **Files:** new `src/data/tmdb/images.ts` (address table, fetch, checks), new `src/server/film-images/store.ts` (disk, cap, queue, budget), new `src/server/film-images/route.ts` (the handler), new `src/app/api/v1/film-images/[filmId]/[kind]/[size]/route.ts`, `src/data/cache-root.ts` (`'tmdb-images'`), `src/data/tmdb/client.ts` and `src/server/films.ts` (`posterUrl` and its "never stored" comment go, also from the JSON; the rating stays), `src/data/tmdb/__tests__/enrich.test.ts`, `eslint.config.mjs`, tests beside each module.
- **Change:** KTD4, KTD5 and the file rule of KTD6. The fetch, the clock, the free-disk reader and the folder are injected. In this unit the switch is a function argument that defaults to "off", so the live address answers 404 until U3.
- **Lint:** the ban of `TMDB_BAN` also covers `src/server/film-images/**`, for the same folders as today and for the public API.
- **Tests that fail before the unit:**
  - address: 12 hostile requests (another host in `v`, encoded slashes, `..`, an unknown size, `original`, a film id with a path) give 400 or 404 and **0** outside requests; a stored path that was changed by hand to `//other.host/x.jpg` gives 404 and 0 requests;
  - a redirect, a download longer than 8 s (fake clock), 2 MB + 1 byte with a false length header, HTML with an image type, an SVG and a WebP are refused, and no file stays;
  - 20 requests for one image at once make 1 download; 40 for different images never have more than 4 open;
  - download 241 inside 10 minutes gives 503 and no outside request;
  - the stored file equals the fetched bytes (hash);
  - the cap: with a cap of 1 MB and files of 100 KB, the folder never passes 1 MB, and the file used last stays;
  - 0.5 GB free, and a write that fails with "no space": the answer is 200 with the right bytes, 0 files stored, 1 log line for 10 requests;
  - a file of 151 days is fetched again; a file of another path hash is never served;
  - the headers of KTD5; `Sec-Fetch-Site: cross-site` gives 403; no `Set-Cookie`, and the number of profiles stays the same after 5 requests;
  - the request that goes out has the honest agent string and no cookie, referrer or token.
- **Acceptance:** all of the above; `grep -rn "image.tmdb.org" src --include=*.ts --include=*.tsx` finds one file outside the tests; the gate prints `PASS`.
- **Next unit needs:** `filmImageAddress(filmId, kind, size, tag)`, `pathTag(path)`, the store's `sweep` entry point.

### U3. The switch, the film data and the clean-up of files

- **Goal:** the server knows if the layer is on, tells the page which images a film has, and removes files with their rows. Nothing new is visible.
- **Files:** new `src/server/film-images/layer.ts`, `src/server/film-images/store.ts`, `src/server/films.ts`, `src/server/runtime.ts` (start sweep in the work after the start), `src/server/admin/job-kinds.ts` and the restore path in `src/server/admin/backups.ts` (sweep and drop the kept state), `src/data/tmdb/purge.ts`, `src/config/env.ts`, `.env.example`, `.gitignore` (the logo), `src/server/__tests__/api.test.ts`, `src/llm/__tests__/service.test.ts` and `src/server/public/__tests__/films.test.ts` (tests only).
- **Change:** KTD6 and KTD7 except the page layout. `FILM_IMAGES` accepts `on` and `off`; empty means on.
- **Tests that fail before the unit:**
  - a table of 5 cases: no token, no logo, `FILM_IMAGES=off`, no fresh row with a path, all present. Only the last is on. The first makes 0 database reads;
  - layer off: the JSON of a film is the same as after U2; no `images` key;
  - layer on: `images` holds two tags for a film with both paths, one for a poster only, none for a row of 181 days. No JSON of any route contains `image.tmdb.org` or a stored path;
  - purge with 3 rows and 6 files: 0 rows, 0 files, a file beside the folder is untouched, the next request is 404;
  - sweep: of 6 files (good, old, other hash, no row, temporary, row too old) 1 stays;
  - start with a row of 181 days: the row is gone;
  - public API answers and LLM prompts for a film with a row are the same bytes as for one without;
  - R11: the same request gives the same five ids with 0 and with 29 TMDB rows.
- **Acceptance:** all of the above; the gate prints `PASS`. Then the review of PR 1. This PR has a new outside call and deletes files, so the review looks at KTD5 and KTD6 line by line.
- **Next unit needs:** `filmImagesOn()`, `FilmView.images`, `filmImageAddress`.

### U4. The credit, the picture rule and the wide places

- **Goal:** the credit exists, and the open film, the taste rows and the saved rows show backdrops.
- **Files:** new `src/app/(pages)/layout.tsx`, new `src/components/FilmImages.tsx` (the state for the page and the credit), new `src/components/film-image.ts` (choice of file, six-start allowance, 400 ms rule), `src/components/FilmArt.tsx`, `src/components/film-art.ts` (`ArtFilm` gets `images`), `src/components/AboutContent.tsx`, `src/i18n/en.ts`, `src/styles/cards.css`, `src/styles/layout.css`, `src/styles/screens.css`, `src/components/__tests__/film-art.test.ts`, new `src/components/__tests__/film-image.test.ts`; for the browser: `playwright.config.ts`, `scripts/e2e.sh`, `src/db/fixture-catalog.ts`, new `e2e/film-images.spec.ts`, new `e2e/fixtures/tmdb-logo-stand-in.svg`.
- **Change:** KTD8 for `full` and `row`; KTD10. In this unit `thumb` stays a scene in today's box.
- **How the browser tests turn the layer on:** no third server. The second server, on the next port, gets a dummy token. `fixture-catalog` gets `--film-images`, which adds rows with made-up paths: both images, backdrop only, poster only and none, by a fixed rule on the film ids. `scripts/e2e.sh` copies the stand-in logo before its build when there is no logo, and removes only its own copy at the end. The browser answers `**/api/v1/film-images/**` with generated pictures: white, black, a fine black and white checker, and a drawn face. The server's outside calls stay on recorded answers, which hold no image, so nothing can reach the network. The first server has no token and proves "as today".
- **Tests that fail before the unit:**
  - the choice of file gives every value of the size table for the wide places, at 1x, 2x and 3x;
  - the seventh start before a scroll is refused; after a scroll it is allowed;
  - an answer for film A that comes after the box moved to film B is not shown;
  - browser, second server: the open film with a backdrop shows it, one with a poster only shows its scene; the credit stands once on Tonight and once on the saved list, and not on `/stats`; the notice has the exact words of KTD10;
  - browser, both themes, 390 and 1440 px: every word of the open film, a taste row and a saved row has 4.5:1 over white, black and checker;
  - browser: layout shift is 0 with an answer at once, after 3 s and with 404.
- **Acceptance:** all of the above; `e2e/no-keys.spec.ts` and `e2e/open-film.spec.ts` pass with no edit; the gate prints `PASS`; `e2e/film-images.spec.ts`, `e2e/no-keys.spec.ts`, `e2e/open-film.spec.ts` and `e2e/first-paint.spec.ts` pass once in the browser.
- **Risk to watch:** the new layout makes pages dynamic that were static. If `first-paint.spec.ts` fails for the server without a token, stop and report the page and the number.
- **Next unit needs:** the page state hook, the `--film-images` fixture rule, the picture helper of the spec.

### U5. The portrait places

- **Goal:** the choices, the rows and the details show posters.
- **Files:** `src/components/FilmArt.tsx`, `src/components/PickThumbs.tsx`, `src/components/FilmRow.tsx`, `src/components/HiddenFilms.tsx`, `src/components/FilmDetail.tsx`, `src/components/ReleaseRow.tsx` and `src/components/SeriesCard.tsx` (only if the box class needs it), `src/styles/cards.css`, `src/styles/screens.css`, `src/components/__tests__/film-art.test.ts`, `src/components/__tests__/film-card.test.ts`, `src/components/__tests__/release-row.test.ts`, `e2e/film-images.spec.ts`.
- **Change:** `thumb` follows KTD8. With the layer on, all boxes of a set are portrait, scenes and series too. The details poster stands beside the text and is asked for only when the details are open. Text offsets that depend on the crop width (142 px in `screens.css`) follow the new width through one variable. KTD11 needs no new data.
- **Tests that fail before the unit:**
  - boxes at 320, 360, 390, 640, 999, 1000 and 1440 px have the widths of the size table, and the ratio is 2:3 within 1 px;
  - five choices of which two have no poster: five boxes of the same size, 3 posters, 2 scenes;
  - at 390 × 844 px: the choices end above the dock, "Add to list" ends at 480 px or higher, no sideways scroll; at 1440 × 900 px the four other choices are inside the screen;
  - R9: at 390 and 1440 px, at 1x, 2x and 3x, at least 5 and at most 6 film pictures are decoded and at most 6 image requests are sent before a scroll;
  - details closed: 0 requests for the poster; opened: 1; a film without a poster has no gap;
  - a release with a catalogue film that has a poster shows it, one without a catalogue film sends 0 requests, a closed shelf sends 0;
  - first server: the boxes are 63 × 53 px and 116 × 61 px, and 86 × 78 px and 126 × 88 px, as today.
- **Acceptance:** all of the above; `e2e/picks.spec.ts` and `e2e/new-releases.spec.ts` pass with no edit; the gate prints `PASS`.
- **Next unit needs:** nothing new.

### U6. The worst cases in the browser, documents, full gate

- **Goal:** the hard cases are proved, the documents tell the truth, the branch is ready for review.
- **Files:** `e2e/film-images.spec.ts`, `README.md`, `NOTICE`, `SECURITY.md`, `CONTRIBUTING.md`, `.env.example`, `CHANGELOG.md` (the open section, no date), `.docs/solutions/conventions/tmdb-display-only-licence-2026-11-16.md`, and fixes in files of U4 and U5 that the cases need.
- **Cases to add:**
  - `{white, black, checker, face}` × `{dark, light}` × `{390, 1440}` × text at `{100%, 200%}`: every word on or beside a picture has 4.5:1, and no text is cut;
  - delay of 3 s, 404, 503, a broken file, and film A → B → C in one second: layout shift 0, the last film's picture stays, at most one picture for each box when it is quiet, no error text;
  - reduced motion: no fade;
  - a change of theme sends 0 new image requests;
  - all requests of a walk through all pages go to the app's own address, on both servers;
  - the logo has the ratio of its file, is smaller than the header mark, and stands on `--night` in both themes;
  - with the keyboard and a screen reader's view: pictures add no stop and no name; the credit link has a name and a visible focus.
- **Documents:** README: the layer's row in the table, the switch, the logo **before the build**, the jobs, what TMDB can see (KTD1), the disk cap, the limits of the purge (KTD6), non-commercial use. The rules of the first plan (row T6) say that poster files are not stored. This plan replaces that rule, and the lesson now says "at most 150 days, on disk, never in git", with the reading of E2 and E7 marked as a reading. `SECURITY.md` names the route. No capture is made with the layer on.
- **Acceptance:** the cases pass; `git ls-files | grep -iE "\.(jpe?g|png|webp)$"` shows no new file; `grep -rniE "never stored|not stored" README.md NOTICE src` finds no sentence that is now false; the full gate prints `PASS`.

---

## Verification Contract

| # | Check | When | Pass |
|---|---|---|---|
| V1 | `bash scripts/gate.sh` | end of each unit | prints `PASS` |
| V2 | `bash scripts/gate.sh --full` | once, end of U6 (and once on PR 1 before its merge) | prints `PASS` |
| V3 | changed files under the "may not touch" list against the merge base | end of each PR | none, apart from the named tests |
| V4 | hostile requests of U2 | U2, repeated in review | 0 outside requests |
| V5 | the walk through all pages on the server without a token | U4 to U6 | 0 image requests, no "TMDB" text, boxes as today |
| V6 | the same request with and without TMDB rows | U3 | the same five ids |
| V7 | the contrast matrix of U6 | U6 | lowest value ≥ 4.5 |
| V8 | the full catalogue on the live folder | rollout, on the owner's word | see Rollout |

A failed browser check is run once more alone. Then it is reported, not repeated.

## Definition of Done

- Six commits in unit order, two pull requests, each with one review. Nobody merges without an explicit instruction.
- R1 to R11 each have a check above that failed before its unit.
- Without a token no screen, request or test changed.
- The documents name the switch, the cap, the purge, what TMDB can see and what is only our reading of the terms.
- No tracked file holds a real image, the TMDB logo, a token, a personal name or a local path.

## Rollout and Rollback

After both merges, on the owner's word. The live folder already has TMDB rows, so it has a token; the new columns are empty until step 5.

1. Note the commit the live folder runs now. Make a backup in Admin.
2. Check that `public/tmdb-logo.svg` is the approved logo and that the disk has more than 2 GB free.
3. Stop the server with its own stop command. Pull `main`, run `npm ci` and `npm run build` (the logo must be there before the build), start the server. The migration runs at the start. For now posters are on where rows have a poster path, and wide places keep their scenes.
4. Check: the health address answers, a mood returns five films, the saved list is unchanged, `/about` has the credit.
5. Run `npm run tmdb:enrich` with the server up, or start the job in Admin. Expect at most 12,600 requests and 11 to 35 minutes. It can be cancelled and run again.
6. Check: a popular film shows its backdrop; the footer has the credit; the browser's network list has no outside host; the folder `tmdb-images` grows by less than 1 MB for each new screen of picks.

**To switch on later:** set `FILM_IMAGES=off` before step 3 and remove it when wanted.

**Rollback, from small to large:** (1) `FILM_IMAGES=off` and a restart: today's screens, ratings stay. (2) The noted commit, `npm ci`, `npm run build`, start: the old code ignores the two columns, no database step; delete the folder `tmdb-images` by hand, because the old code does not know it. (3) `npm run tmdb:purge`: all rows and files go. The profile is untouched in each case.

---

## Owner Steps

| Step | Cost | Default without it |
|---|---|---|
| Ask TMDB in writing: may a free, open, self-hosted app that ranks with a local model on other data show TMDB images, and may it keep the files for up to 150 days? | free | the plan goes on as KTD1 and KTD2 say |
| Save the approved "short" blue logo as `public/tmdb-logo.svg` before the build | free | no logo, no images; screens as today |
| Say "go" for the rollout | - | the live folder stays on its version |

No money and no new account are needed. The token of the live folder is enough.

## Risks and Decisions

| Risk or question | Decision |
|---|---|
| TMDB reads "in connection with" an AI based application strictly (E7) | KTD2: go on with an off-by-default layer, ask, and remove the layer on a "no" |
| TMDB does not allow local copies of files (E3) | KTD1: with a "no", images are off. Direct images need a new owner decision, because they break "no outside request" |
| The asked files are a weak hint of taste | stated in README and on About; the switch turns it off. A full copy of the catalogue costs more than it protects |
| The live disk can be nearly full | the cap, the 1 GB floor and the answer from memory. Step 2 of the rollout checks it |
| Backdrop sizes rest on one film | the cap holds whatever the mean is. A mean twice as large only halves the number of kept films |
| The size list came from a documented example | step 6 of the rollout shows a wrong size at once: that place keeps its scene. The table is one constant |
| TMDB changes the path of an image | the row changes at the next enrich run; the hash then changes, the old file is swept |
| Someone walks the catalogue on an open server | the budget of KTD5: at most 3,000 files a day, about 0.9 GB in the worst case |
| A bright poster beside dark text | posters stand beside words, never under them. Only backdrops lie under words |
| The new layout makes pages dynamic | without a token it reads one setting and no database; `first-paint.spec.ts` guards it |
| Real posters are less calm than the drawn set | the owner sees it in step 4 to 6 of the rollout and has the switch |
| The releases branch still changes `FilmArt` and `FilmRow` | PR 2 starts from the merged branch |
| Two servers with one cache folder | not supported, as for the database folder. A file that is gone is fetched again |

**For the independent check, in this order:** E7 against KTD2; E2, E3 and E4 against KTD1; a request that makes the route call an address that is not in the table; a path by which a file or a row outlives 180 days.

## Independent recheck and decision (2026-12-25)

Independent recheck of KTD1 and KTD2 against the published texts. Each quotation stands word for word on its page. The API terms are at `https://www.themoviedb.org/api-terms-of-use`.

| Point | What the text says | What TMDB staff said in public (support forum, marked STAFF) | Decision |
|---|---|---|---|
| KTD2, the ML/AI clause | API terms (last updated 2023-10-20), 1.C: no use "in connection with, including for training, a machine learning (ML) or artificial intelligence (AI) based Application"; 1.A reserves the same to TMDB. No definition of such an application. Read literally, the clause covers the whole application, display-only use and a personal token included. | 2026-10-14: "This clause is meant for people using our data to train models" (`https://www.themoviedb.org/talk/6ac6e8dcdb64b82dfdf5eba7`). 2026-11-06, on an app that makes AI suggestions and then fetches TMDB titles and artwork: "That should be fine. The language in our terms is more around us not permitting the use of TMDB when training AI models." (`https://www.themoviedb.org/talk/6ac52980139e3595c9d6817c`) 2026-06-08, on semantic search over embedded overviews: "You are good to go." (`https://www.themoviedb.org/talk/6a15289d321e33029fc21e56`) | The text is open; the staff reading covers this use, which is narrower than the accepted cases (no TMDB value enters a model, an embedding, the ranking or a prompt). The work goes on for personal, non-commercial, display-only use. The rule that keeps TMDB data out of every model path is now a condition of the terms, not only of design: its lint rule and test may never be relaxed. |
| KTD1, local copies | 1.C: no caching "for longer than 6 months" of "any information"; image files are not named. Serving a cached image from another address is not stated. | 2018-04-10, on proxying posters and backdrops through one's own server with a cache: "ya, you're free to have a local cache." (`https://www.themoviedb.org/talk/5accf23b0e0a267f9a00fc6d`; older than the current terms) | Keep KTD1: one fetch per image, at most 150 days on disk, files follow the rows on purge. |

Remaining risk, stated to the owner: no statement by TMDB names this application; staff statements on a forum are not a licence change. An optional step for the owner (free): ask on the TMDB support forum for this application by name.

Consequences for the units:
- README and the About page state: the layer is optional and off by default; each person uses their own token under their own agreement with TMDB; TMDB data is display only and never reaches a model; the links to the terms and to the staff statements.
- U3 adds one switch that turns every TMDB display off, the rating included, without removing the token.
- Stop condition added: a change of the terms page date, or a staff statement to the contrary, stops the work and turns the layer off by default.

## Deviations

| Unit | Deviation | Reason |
|---|---|---|
| U1 | `src/data/server-job.ts` gets `runOnLiveServer` and `src/server/admin/net.ts` gets the TMDB client and the logo path; neither file is in the unit's list | both commands hand their work to the server in the same way, and a test needs its own logo file |
| U1 | A film that TMDB answers with 404 loses its old row | before, the delete at 150 days removed such a row; without this, it would stay visible and be asked for in each run |
| U1 | A film with an id that TMDB does not know has no row, so each run asks for it again, as before this plan | "a second run asks nothing" holds for every film that TMDB knows |
| U1 | The Jobs page of Admin has no card for the two jobs | the unit's list has no screen, and a purge needs a confirmation first. Step 5 of the rollout uses the command; the Jobs page shows the run and can cancel it |
| U2 | `src/data/tmdb/image-address.ts` is one more file: the kinds, the sizes and `filmImageAddress` | the page needs them too, and `images.ts` reads files of the server |
| U2 | `gated` in `src/server/gate.ts` takes any result; the image route counts only its database read as a request in flight | a slow image host (8 s for each download, and a queue) would hold a restore past its 15 s limit and cancel it |
| U2 | A download that failed (network, time, 429, 5xx) is not tried again for 10 minutes; one that was refused, for a day, like a missing file | KTD5 names only the missing file; without a wait, each view would ask a broken host again |
| U2 | The route checks `TMDB_API_TOKEN` itself, before the switch | no token can never lead to a request, whatever the switch of U3 says |
| U2 | An image is served by film id to every profile; the age rule does not apply (changed by U5 of the app fixes plan: the route follows the age rule of the lookups) | Search shows every film to every profile, and the route may read no session. The answer is the same for everybody |
| U3 | The switch for all TMDB display is `TMDB_DISPLAY=off\|on`, on when empty and a token is set | the plan asks for the switch and gives no name |
| U3 | Stored rows without a token show nothing; before, the rating stayed visible | "off without a token" now holds for all TMDB data |
| U3 | `FILM_IMAGES` is off when empty; KTD7 says on | no screen shows an image yet. U4 turns the default |
| U3 | The answer "is the layer on" is not kept for 60 seconds: `filmImagesOn()` reads no database, `filmImagesShown(db)` reads one row | nothing can be out of date after enrich, purge or restore |
| U3 | No sweep at the first image request of a new day; the job `new-releases-refresh` sweeps in its place | a request must not delete files. The repository has no daily job of its own, and this is the one run most often. A file over 150 days is never served in any case |
| U3 | The sweep is `src/server/film-images/sweep.ts`, the age rule `rows.ts`, the logo path `src/data/tmdb/logo.ts` | the page bundle does not pull in the commands |
| U3 | A sweep also stops the storing of a download that still waited for its turn (a defect of U2) | after a purge such a file would stay without a row |
| U3 | The unit tests use their own cache folder (`vitest.config.ts`) | a purge in a test would empty the image folder of the install |
| U1-U3 (review) | An image folder that cannot be read fails the purge; before, the command said "0 files" and ended well. A file is served for less than 150 days, and not at all when its day is still to come | a purge must not pass for done; "at most 150 days" |
| U1-U3 (review) | The lint ban and the source test also cover the profile, search, theme and text modules of `src/server` and the Wikidata and Wikipedia readers | they feed or word a pick too |
| U1-U3 (review) | About links the terms only. The links to the staff statements and the hint of taste are in README; both come to About in U4 | no screen shows an image yet, so the server fetches none for a person who only uses the pages |
| U4 | On a laptop the backdrop of the open film takes the right 68% of the whole 675 px scene, with a soft left edge; the planned size is 979×540 | the present shades end at 675 px. At 540 px the picture would end in a line above the page colour. The file is the same, `w1280` |
| U4 | A file may be 6% narrower than its target | the size table gives `w780` for a target of 800 and 826 |
| U4 | The open film of New releases stays a scene (`drawn` on `FilmArt`) | the scope leaves those screens as they are, and no contrast was measured there |
| U4 | An image that waits for the first act draws its scene, and starts at that act | KTD8 says scene; without the later start such a box would stay a scene for the whole visit |
| U4 | The page state and the credit read the switches first and open no database while images are off | a page without the layer costs nothing more |
| U5 | `PickThumbs.tsx`, `FilmRow.tsx`, `HiddenFilms.tsx`, `ReleaseRow.tsx` and `SeriesCard.tsx` are not changed | `FilmArt` chooses the poster for each small picture, and the style sheet gives the portrait boxes under `.credited-page`, the mark of a page with film images on. Loading places get the same size that way |
| U5 | The poster of the details is asked for only when it is on the screen, with no look-ahead | the details of a pick are open from the start. On a phone the open film and five choices use the six starts, so a poster under the fold would take one or add a seventh picture |
| U6 | `scripts/e2e.sh` starts its two servers two more times, once with `TMDB_DISPLAY=off` and once with `FILM_IMAGES=off` beside the token, and runs `e2e/film-images-off.spec.ts` against each | only a browser with a token present proves that the switch, and not the missing token, turns the layer off. It runs for the whole suite and for `film-images` |
| U6 | The fixture rows with images also have a TMDB rating | without a rating, "no rating with the layer off" would prove nothing |
| U6 | On a phone narrower than 379 px and no higher than 600 px the gap over the choices is 9 px, not 22 px | the portrait choices ended 13 px lower than before images. They now end no lower. They ended under the top of the dock before images too; that is left for a later fix |
| U6 | With text at 200%, the pill over the open film shows only the way back and "1/5", and a fact of the details stands under its name | "Change" left its pill and stood on the picture; the details beside the poster were wider than the phone. The words of the three actions are cut at 200% with and without images; that is left for a later fix |
| U4-U6 (review) | At most four images load at one time; the others stand in line, with their scene after 400 ms | a browser opens six connections to one server. With an image host that hung for 8 s, six images held them all: a tap was answered after 6.5 s, and no scene could come |
| U4-U6 (review) | In the lists of new releases a message under a row starts where the text of the row starts, also without a token | the place came from the wider pictures of the other lists, so the message stood 23 px (phone) or 54 px (laptop) too far to the right |
