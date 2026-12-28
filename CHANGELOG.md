# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). The project has
no releases yet.

## [Unreleased]

### Changed

- The request field on Tonight says when it is full, so the end of a long text is not lost without a word.
- The title fields take the 100 characters that a search reads, and say when they are full.
- Escape closes an open film in a list, "More about this film" and the limits on Tonight, and the focus goes back
  to the button that opened them.
- "Show all" under the badges moves the focus to the first badge it adds, and "Show fewer" back to its button.
- The links of You keep their place when the line under "About you" comes: it shows two lines at most.
- The text of the Classics badges is shorter ("pre-1970 films"), so it stays on one line on a wide window.
- The credit of a TMDB rating is words alone when the server has no TMDB logo, in place of a broken picture.
- A long word without spaces no longer widens Search or Tonight.
- A day of a film in "Coming soon" that is already past, such as a festival, stands under "Release days", not
  under "Expected release days".
- You shows three numbers (films rated, films loved, time watched) and the theme badges at once, and stands
  in two columns on a wide window. The stats screen is named "Your stats" and has no badges.
- On a wide window the title and the field of Search, and the title and the views of My list, stand in the middle.
- The README is a short front page. The guide, the setup, the APIs, the evaluation and the limitations have
  pages of their own in `docs/`, and `npm run links` checks every link between them.
- New look: a cinema street at sunset opens Tonight, and every film has a scene of its own, drawn in the
  browser from its genre, year and tone. The pages are night blue or warm white, with one coral accent. Text
  is larger (14 px at least), no screen but Admin has text in capitals, every control has a wide focus ring,
  and nothing moves when the system asks for reduced motion.
- The line on a card is one full sentence: the loved film it is close to, or two words for how it
  feels. The five lines never repeat each other, and critic scores and awards are no longer in them.
- One of the five picks is open at a time, over its scene: title, facts, the reason and three actions: Add
  to list, Seen it, Not this. The others stand in a row of pictures, and a tap opens one. "More about this
  film" holds the other reasons, the credits, how the film feels on four scales next to the films you loved,
  the facts and your rating.
- Undo, Try again and other messages about a pick show on its card. When no other film fits, the card
  stays and offers to change the limits.
- Tonight asks with twelve moods, a text field that is always there and one line with the limits, all on
  the first phone screen. When the films arrive the request folds into one line that leads
  back to the moods, so the first film stands at the top.
- A new limit asks again at once. A failed request says so in place, with Try again, and keeps the last
  films. A slow one says so after eight seconds. A short set says how many films fit.
- Tonight keeps the last request while you visit other screens. A reload clears it.
- Five tabs with words: Tonight, Taste, My list, Search and You. You holds the profile's answers, the
  stats, the hidden films, the theme and Reset profile.
- Taste shows each film as a scene with its three ratings on it. The theme packs and the title search open
  from two buttons. The first set after it says how many picks the new ratings changed.
- My list has two views, Saved and History. Saved films stand on their scenes. A row opens in place, and a
  removed film can come back with Undo.
- Search finds films, series and people in rows with a small scene, and starts with the recent searches and
  loved films.
- With a year of birth under 18, every lookup follows the age rule of the picks: Search, a person's films,
  the title picker, "Films like this", a typed request and the reason lines on My list name no film the picks
  refuse, and no series. Search says "Teen-safe titles only" or "Child-safe titles only". Films you marked
  yourself stay.
- A new year of birth clears the last request and the recent searches of this browser and loads the page
  in full, in every open tab. So do "Reset profile", "Use on this device" in Admin and the restore of a
  backup. When the films of Taste do not load after a save, Taste shows the error and no old film.
- A film can be rated and on My list at once: "Add to list" keeps the rating. "Seen it" is saved at once
  without a rating, keeps the film out of the picks and shows it in History. Every Undo takes back exactly
  its own change, also after a lost connection.
- The picks and the new releases on Tonight show the same marks of a film, and a rating in Search stays
  through the next search. Taste drops a film that the age rule refuses as soon as its rating is taken away.
- "Show my picks" opens the picks made with the new ratings, and the moods when there is nothing to pick by.
- No reason names a loved film that the age rule refuses.
- A film image follows the same age rule: a profile gets no image of a film that its rule refuses.
- A typed request shows each part it read as a chip, and a tap on a chip takes that part back. Words for
  facts the catalog does not hold, such as "silent", are named.
- With fewer than five films, Tonight shows those that fit, says how many they are and offers each limit
  for removal. A limit in the text and the same limit in the form are two items.
- A refusal holds for its whole list ("no westerns, musicals or horror") and to the end of its clause. No word
  in it is read as a wish: what the grammar does not know there is named as not used.
- "For the kids" in the text and "With kids" in the form are two items, and one tap takes away one of them.
- For a profile under 18, a refusal that names a film the picks refuse shows "…" in place of the title. The
  examples and hints of the pages name no film.
- The closed line of limits says the length that "shorter" comes to, not "Any length".
- A typed country, language, left-out genre, time limit and "less widely known" are hard conditions: no
  pick breaks one. Each is one item of `understood.conditions` with an id, and `drop` with that id takes
  back that one only. "Under 90 minutes" now means 89 at most.
- A genre left out is checked against what the film is: "not animated" leaves out an animated film without
  the genre animation, and "no romance" leaves out a romantic comedy. The genres left out in the profile
  follow the same rule, in the lists of new releases too.
- When some words of a request were not used, the line of a short list says that the films meet the limits
  CineMatch used, not all your limits.
- Each country or language left out has its own chip, so one can come back while the others stay out.
- A changed limit or a chosen company starts at the first five films of its list. The same request again gives
  the next five.
- Until the countries and languages are loaded (`npm run setup -- --only origin`), a request that needs them
  gives no picks, and `understood.notReady` names those conditions.
- Loved eras choose the lead and at least four of the first five picks, and "Some tension" opens with a calm
  film, when enough films fit. "Like X" puts films that keep half of the genres of X first.
- `npm run recommend` uses the parsing rules and the ranking core of the app. It never adds the optional LLM
  reading, so its picks can differ from an app that has one.
- The optional LLM parser reads the feel, the seed and the company of a text. It no longer sets a limit.
- The public API answers with `understood.conditions`, `understood.unused` and `understood.notReady`.
- About says where a profile is kept: on the server, opened by an anonymous cookie.
- Pages fit phones down to 320 px, and an unknown address shows a page in the style of the app.
- A profile starts with the first mark or answer, not with a visit. `POST /api/v1/session` is the only
  request that starts one. Without a profile, picks are answered and not stored (`requestId` is `null`),
  and a request that saves gets 409 `no_profile`.
- Reset profile and `DELETE /api/v1/profile` leave the cookie, which then opens nothing. The next save
  starts a new profile. Profiles that hold nothing and were not seen for a day are deleted.

### Added

- "Where to watch" in the film details, with the optional TMDB layer: the services that stream, rent or sell the
  film in your region, the day of the data and the credit of JustWatch. The region starts from the languages or
  the time zone of your browser. You can change it, and your choice stays in your browser. The services never
  choose a film: for "on Netflix" in a request, the page says so and says where the services are. Run `npm run tmdb:enrich` once more to get the data, then every 25 days.
- "At home" on New releases: films with a stated streaming, TV or video release. The page also says how many
  films state no channel.
- New releases and Coming soon: films first released worldwide in the last 8 weeks, and films expected in
  the next 90 days, from open data. Tonight shows up to three of them, marks the films that are new since the last
  visit, and links to the full lists at `/new-releases`. A film opens in place, or beside the list on a wide
  screen. The lists can be ordered by article views or by taste and cut to cinema releases. They are not
  a cinema programme, and they do not change the ordinary picks of Tonight.
- `npm run releases:refresh` and the Admin job "Refresh new releases" fill both lists. `GET /api/v1/fresh`
  and `GET /api/v1/profile/fresh` serve them.
- A public API at `/api/public/v1/` for other applications: picks for a mood or a typed wish, picks like
  one film, a title search, film facts with the licence of each field, and an OpenAPI description. It reads
  no profile and saves no taste or request history. `PUBLIC_API` says who may call: this machine only by default.
- Picks of new films in the public API: the last two years, or the cinema releases of the last 56 days.
- An MCP server (`npm run --silent mcp`) with five tools, so an AI assistant can ask a running CineMatch
  for films. The README has the setup.
- "Films like this" on every film: five picks close to it, with Lighter, Darker, Shorter and Newer.
- `POST /api/v1/recommend` takes `drop`, the parts of a request to leave out, and answers with the words it
  did not use and with the limits that keep every film out.
- Fresh films: the Admin job and `npm run fresh:refresh` add recent releases based on English
  Wikipedia article views. The first refresh added 56 films. Cards mark recent releases as Fresh.
- Ranking check of a marked fresh film in second place (arm G): it failed its pre-registered gates, so
  the rule is not in the app. On the new mood set the mean change was -0.067 with a lower bound of -0.108
  (limit -0.05), and the fresh film fitted on 8 of 12 moods (limit 10).
- Typed requests read "new", "recent", "latest" and a year as release limits, and leave a refused year
  or refused new films out of the limits.
- Animated and anime catalogue additions: 528 new films.
- Committed mood axes, mood fits, family flags and estimated ages for all 12,584 films.
- Alternate titles in search and typed requests; title choices show years.

- Typed requests read people, titles, series, eras, pace and negation words, and show dropped words or unread text.
  A negated genre leaves that genre out of the picks.
- Five more pages through picks without repeats, with a restart and an end note.
- Added with Undo confirms a film selection in About you and Taste without leaving the form.

- About you: seven optional questions, up to three favourite films saved as Loved it, and a
  starting-point sentence with Edit on Taste and Stats. Existing profiles see an invitation.
- Never-genre filters, an optional intensity ceiling, and loved-genre and era priors that fade
  with ratings. Watch company adds a small lean; an explicit request wins within the age rules.
- `eval:about` checks the fixed answer properties; blocking checks join the full gate.

- Three one-tap ratings for films and series: Loved it, It was OK and Not for me. Tap the checked
  level to clear it; clearing a film rating restores an earlier watchlist mark.
- Theme packs and badges for 10 rated and 10 loved titles per visible theme.
- Optional, skippable year of birth, editable and removable in About you and History. Minor profiles
  use suitability rules; generic mood requests get a mild era prior, and children a mood prior
  and a lean to family genres.
- Rule-based age evaluation for suitability, the family lean, release-year shifts and
  explicit-request equality.

- Admin console: local or token access, catalog overview, title overrides and hides, Wikidata additions,
  maintenance jobs with progress and cancellation, profile marks import/export and PGlite backups
  with restore. Browser specs cover local and token modes with recorded HTTP fixtures.

- Data build (`npm run setup`): about 12,000 films and about 3,000 TV series from the Wikidata
  Query Service, the lead and plot section of each film's English Wikipedia article, local
  embeddings (`bge-base-en-v1.5`), zero-shot mood axes and mood fits, quality and popularity
  percentiles. Resumable, cached, serial requests with a descriptive User-Agent.
- Recommendation engine: hard filters (runtime, company, age rating), a score from taste, mood,
  quality, popularity and content similarity, diversity by maximal marginal relevance with series
  and genre caps, and structured reasons for every pick.
- Free-text requests parsed by rules and the local embedding model, including "like <film>" with
  lighter, darker, shorter or newer modifiers.
- Evaluation: three golden sets (main, relevance, mood) with Precision@5 and coverage against a
  most-popular and a genre-only baseline, a weight-tuning pass and an optional MovieLens check.
- Web app: Tonight (five picks for a mood or a request), Similar, onboarding, My list, History,
  Taste, About; three-level ratings; search by title, director or actor; a Stats page;
  TV series with seasons seen and watch time; light and dark themes; installable as a PWA.
- HTTP API under `/api/v1` and a command-line `npm run recommend`.
- Film images, optional: with a TMDB token, an approved TMDB logo and `npm run tmdb:enrich`, films show
  TMDB backdrops in the wide places and posters in the small ones, and each such page has the TMDB credit.
  A film without an image, or whose image cannot be fetched, keeps its drawn scene. The server
  fetches an image once and uses its copy for at most 150 days; the browser never asks TMDB. The picks do not change.
- `FILM_IMAGES=off` turns the film images off, and `TMDB_DISPLAY=off` hides all TMDB data, while the token
  stays set. Without a token, stored TMDB data is hidden.
  `/api/v1` answers no longer hold the address of a TMDB poster (`tmdb.posterUrl`).
- Optional layers, off by default: a TMDB rating (display only), LLM parsing and
  reason wording, and an LLM batch tagger.
- Quiet gate (`npm run gate`): secret scan over the tree and history, personal-data scan, type
  check, lint and unit tests; `npm run gate:full` adds the evaluation gate and e2e specs.
- Open-source files: README, contributing guide, code of conduct, security policy, issue and pull
  request templates, Dependabot and a CI workflow.

### Changed

- Films with equal titles are ordered by popularity, then acclaim within 10% of the top sitelink count.
- Films that the refresh added are excluded, until they have tags, from With kids picks and picks for viewers under 18.
- Updated dependencies within their ranges: Next.js 16.5, ESLint 10.17 and Playwright 1.66.
  TypeScript stays at 6.

- With kids requires a tag age of 7 or lower and a family signal. Close-mood fills keep the same limits and carry labels.
- Stated eras reserve picks when enough films fit. Generic picks spread across eras without leaving avoidable short lists.
- "Like X" uses shared moods and audience age for tagged seeds, with a similarity share of 0.35.

- Reason lines lead with a film fact, without restating the mood.
- Selected controls share one style.
- "Not this" and "Hide this film" replace one card in place; Undo restores it.
- Films do not repeat across moods in one visit; returning to a mood restores its five picks.
- Rating packs put primary genres first, with one film per franchise; Animation uses its bucket.
- Stats omits an unrated series split; films rated Not for me still count toward time watched.
- Cached similarity scales make picks faster with a profile, without changing their order.
- Slow requests show a waiting note; timeouts offer Try again.
- About you puts never genres and eras behind More questions.

- With kids is a hard family filter; child suitability also uses the viewer’s age.
- A single About-you company answer presets the Watching chip; changing it does not change the profile.

- The year step is now part of About you. The Taste year field moved into the form; History
  keeps its year field. Taste films and theme order follow the answers.
- The profile API reads and updates `about`; onboarding returns it with the year. Admin profile
  rows expose only whether answers are filled. Marks exports exclude answers; backups contain them.

- Taste shows about 30 films, saves every rating immediately and allows Show my picks at any count.
- Stats shows the three-way rating split, most-loved genres and badges instead of numeric averages
  and a histogram. Counts, watch time, favourites, decades and the timeline remain.

- Dependabot no longer proposes minor or major `@electric-sql/pglite` updates: 0.6 cannot open data
  folders written by 0.5.x. Patch updates still come.

### Removed

- The Similar and History tabs, the "More" menu, the search field in the header and the generated covers.
  "Films like this" and the History view of My list take the place of the two tabs.
- The separate Seen button, Haven't seen and the 1–10 picker from the film-rating UI. Legacy
  numeric ratings display in three bands; the HTTP API still accepts numeric ratings.

### Security

- Admin access fails closed: an `ADMIN_TOKEN` shorter than 24 characters turns the admin off for
  every request (with one warning) instead of falling back to local mode; a production server
  needs `ADMIN_LOCAL=1` for local mode, because a proxy on the same machine can make requests look
  local; every admin API request a page of another site starts (`Sec-Fetch-Site: cross-site`) is
  refused, GET included.

### Fixed

- A request from this machine that arrives while the server starts gets its answer: the first waiting HTTP
  request of each connection. The public API answered it with 403, and the local admin with 404. An early
  request over HTTPS (dev server only), or one queued behind another on its connection, is still refused:
  send it again after the start.
- The first marks of a new browser stay in one profile when several are saved at once. Only two tabs that
  save first at the same moment on an address without HTTPS can still start two.
- Undo of a rating in Search puts back what the film had before: its older rating, or its place on My list.
- Tonight, Stats and New releases keep their places while the profile loads: "Change limits", the numbers and
  the order control no longer move.
- Text over a picture keeps its contrast: the title of Tonight on screens over 1440 px wide, the offer to
  change the limits, and the lower part of a row on Taste.
- With text at 200%, the actions of a film and the words of the tabs stay inside their buttons. On a phone of
  320x568 the row of films ends above the tabs.
- Admin shows the whole focus ring of each section tab, and starts a job with the options the form shows.
- A strip about new films that was closed under "With kids" stays closed after a reload.
- A typed wish for the kids shows only the kids' films under New releases, also before the first picks come.
- A failed save says when the browser blocks the cookie that keeps the marks.
- On Taste, a rating that was not saved is named over the films when its own row is no longer there, and
  "Show my picks" also waits for the ratings made after it was pressed.
- A deleted profile leaves no line in the request log, also when picks arrive at the same moment.
- The file `data/secret` is written in one step, and several processes that start at once read the same
  secret. A damaged file stops the start with an error that names it, and is not replaced.
- Viewers under 18 no longer get films with an estimated minimum age above their own, whatever the rating and intensity.
- An original or alternate title typed alone, such as "Le Salaire de la peur", reads as the film's own title.
- Pick cards and Taste rows show Animation for an animated film instead of its primary genre.
- Never genres are strict: naming one genre lifts only that genre, not other never genres on the same film.
- Search says when it shows closest titles instead of an exact or prefix match.

- The first-visit buttons on Tonight no longer move when the web fonts arrive after the first
  paint: the Latin fonts start loading before it.
- A client-side navigation to Tonight (the end of the taste flow) no longer renders the first-paint
  script, which development builds reported as a console error.
- `npm run build` no longer warns that the backup folder path traces the whole project.
- The gate's personal-data scan accepts the sign-off line of Dependabot commits.
- The README seed example uses a film that the 300-film sample also has, and shows how to change
  the port.
