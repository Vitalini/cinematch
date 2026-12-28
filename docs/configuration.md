# Optional connections and storage

[Front page](../README.md) · [All documentation](README.md)

Copy `.env.example` to `.env`; each variable there has a comment. All external services are optional. Without
the key of its layer, `npm run tag:haiku` prints `SKIP: <reason>` and exits 0, and so does
`npm run tmdb:enrich` when no server holds the data folder. When a server holds it, `tmdb:enrich` and
`tmdb:purge` run on that server and need access to its admin; without access they stop with an error. The
enrichment then uses the settings of the server. `npm run tmdb:purge` needs no TMDB token: it deletes the stored
TMDB rows and images.

- [The optional layers](#the-optional-layers)
- [TMDB: rules and what it can see](#tmdb-rules-and-what-it-can-see)
- [Film images from TMDB](#film-images-from-tmdb)
- [Where to watch](#where-to-watch)
- [TMDB data: storage, expiry and removal](#tmdb-data-storage-expiry-and-removal)
- [LLM wording and tagging](#llm-wording-and-tagging)
- [Where your data is](#where-your-data-is)

Settings of other parts: [public API](api.md#who-may-call), [admin, cookies and backups](admin.md#access).

## The optional layers

All of them are off by default.

| Layer | Turn it on | What it adds |
|---|---|---|
| TMDB ratings | `TMDB_API_TOKEN`, an approved TMDB logo saved as `public/tmdb-logo.svg`, then `npm run tmdb:enrich` | a TMDB rating in the film details, with the TMDB credit |
| Film images | on with the TMDB layer; `FILM_IMAGES=off` turns them off | TMDB backdrops in the wide places and posters in the small ones, with the TMDB credit on each page with film pictures. A film without an image keeps its drawn scene. See [below](#film-images-from-tmdb) |
| Where to watch | on with the TMDB layer | the services of a film in your region, in the film details, with the JustWatch credit. See [below](#where-to-watch) |
| LLM wording | `ANTHROPIC_API_KEY` and `LLM_ENABLED=true` (`LLM_MODEL`, default `claude-haiku-5-5`; `LLM_DAILY_CALL_CAP`, default 300) | the server reads the feel, the seed and the company of a text with the LLM (never a limit) and rewords the first reason line of each pick |
| LLM tagging | `ANTHROPIC_API_KEY` and `LLM_ENABLED=true` (`TAG_COST_CAP_USD`, default 10), then `npm run tag:haiku` | mood axes and mood fits from the Message Batches API instead of the zero-shot tagger |

## TMDB: rules and what it can see

- **TMDB data** is display-only: it never reaches the embeddings, the mood axes, the ranking, the
  reasons, the evaluation, an LLM prompt or the public API. A lint rule and tests enforce this.
  `TMDB_DISPLAY=off` hides all of it, the rating and the services too, while the token stays set. The
  enrichment then asks TMDB for nothing.
- **Your own TMDB agreement**: without a token the layer is off. Each person who turns it on uses
  their own token, under their own agreement with TMDB, and TMDB asks for a separate agreement for
  commercial use. TMDB has not reviewed or approved this application. Read the
  [API terms of use](https://www.themoviedb.org/api-terms-of-use) first: they bar use in connection
  with machine learning and AI applications, and CineMatch ranks films with a local model that gets
  no TMDB data. TMDB staff wrote in their public forum how they read that rule
  ([1](https://www.themoviedb.org/talk/6ac6e8dcdb64b82dfdf5eba7),
  [2](https://www.themoviedb.org/talk/6ac52980139e3595c9d6817c),
  [3](https://www.themoviedb.org/talk/6a15289d321e33029fc21e56)), and about
  [a local cache of images](https://www.themoviedb.org/talk/5accf23b0e0a267f9a00fc6d). A forum post
  does not change the terms.
- **What TMDB can see**: the address of your server, the films the enrichment asks for and, unless film
  images are off, which image files the server fetched, each usually once in 150 days. That is a weak hint
  of which films people here looked at. The browser never asks TMDB. No rating of
  yours, answer, profile, region or cookie is sent. When you open the link of a credit, your browser opens
  a page of TMDB; the link names the film, never your region.

## Film images from TMDB

- **Turn on film images**: for non-commercial use, with your own token.
  1. Get an API Read Access Token from your own TMDB account and accept TMDB's terms there. Set it as
     `TMDB_API_TOKEN`.
  2. Save an approved TMDB logo as `public/tmdb-logo.svg` **before** the server starts: a file that
     comes later is not served until a restart. The repository does not hold the logo. Without it no image
     shows, and the credit of a TMDB rating is words alone.
  3. Run `npm run tmdb:enrich`. It asks TMDB for the rating and the image paths of the films. It downloads
     no image. When a running server holds the data folder, the server does the work, as the job `tmdb-enrich`,
     with its own token. Its admin must be on, else the command stops with an error.
     Only the server reads `.env.local`. A command in a terminal does not. With no server, put `TMDB_API_TOKEN`
     in the environment of that terminal, else the command prints `SKIP` and stores nothing. `DATABASE_URL`, and
     the `ADMIN_TOKEN` of a running server that asks for one, must be in that environment too.
  4. Open the app. The server fetches an image when a page first needs it. The browser asks only your
     server. When the image host is slow or fails, the film keeps its drawn scene.

  Series, new releases outside the catalogue and the open film of New releases always keep their scenes. To turn the images off, set
  `FILM_IMAGES=off`; to hide the rating too, `TMDB_DISPLAY=off`. Then restart the server. Neither deletes
  what is stored.

## Where to watch

- **Where to watch**: the film details name the services that stream, rent or
  sell the film in one region. TMDB gets this data from JustWatch, and every place with a service name says
  so: "Watch data by JustWatch, through TMDB".
  - `npm run tmdb:enrich` stores the services of all regions, so nobody is asked about one film or one region
    later. An installation that had the TMDB layer before must run it once more. Until then no film has the section.
  - The region starts from your browser: the first of its languages that names a region (`en-CA` is Canada),
    else its time zone. The page works this out itself. It uses no IP address, asks for no location and stores nothing.
    The section says "Region from your browser". When the browser names no region, it asks you to choose one.
  - The browser can be wrong: one set to `en-US` in another country starts with the United States. Change the
    region in the section. Your choice always wins and stays in the storage of your browser, not in your profile.
  - The region goes only to your own server. In development mode (`npm run dev`) that
    server prints each request with its region in its own terminal.
  - The section shows the day of the data. After 30 days the data is not shown, so run the command every 25
    days: it renews all services older than 15 days. "No service known" means that the data names none, not that no service has the film.
  - The services never choose a film. A service name in a typed request sets no limit. The page says so for
    the services of a fixed list. The words can still affect the text match.

## TMDB data: storage, expiry and removal

- **What is stored**: the rating, the TMDB id, the two image paths and the services of each film in the database, and
  the image files in `data/cache/tmdb-images`, at most 512 MB. Then the files not used for the longest
  time leave first.
- **How long it stays**: a TMDB row is not used after 180 days, the services of a film not after 30, and an image file not after 150. The
  rows go while a person uses the app, at most once an hour. The rows and the files go at the start of the server, after
  `npm run tmdb:enrich`, after a restore, and after a refresh of the new releases that the server runs. A server
  that runs for months with none of these needs a restart to delete old files. Run `npm run tmdb:enrich` again to renew ratings over 150 days old and
  services over 15 days old.
- **How to remove it**: `npm run tmdb:purge` deletes all rows and image files at once; with a Postgres database, stop the
  server first. A browser can keep an image for one more day, and a backup made earlier still holds
  the rows: delete those backups too. The command needs no TMDB token, and it does not read `.env.local`
  either: step 3 of [Film images](#film-images-from-tmdb) says what that means for `DATABASE_URL` and `ADMIN_TOKEN`.

## LLM wording and tagging

With the wording layer on, the external language model receives the text you type and the facts of the picks. With tagging
on, it receives the text of the films.

- **LLM wording** has a 4-second timeout, no retry and a daily call cap. On any error the request
  falls back to the rules and templates. A reworded line that mentions a film, person or figure
  outside the pick's own facts is dropped.
- **LLM tagging** stops before a batch whose projected cost passes `TAG_COST_CAP_USD` and resumes
  an open batch after an interruption.

## Where your data is

The CineMatch server stores your profile, ratings and request history in its database. A signed cookie in the browser
opens the profile. When the app runs on another host, that host holds this data.
[Storage limits](limitations.md#storage-and-tabs) names what a backup and a deleted profile keep.
