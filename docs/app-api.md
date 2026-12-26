# App API

[Front page](../README.md) · [All documentation](README.md)

The screens use these routes under `/api/v1/`. They read and write the profile of the browser and may change with the app.
For another program, use the [public API](api.md).

- [Routes](#routes)
- [Sessions](#sessions)
- [Requests again with `drop`](#requests-again-with-drop)
- [Known limits](#known-limits)
- [Behind a proxy](#behind-a-proxy)
- [Profile fields](#profile-fields)
- [Example](#example)

## Routes

| Route | Does |
|---|---|
| `POST /api/v1/session` | starts the anonymous profile of this browser and sets its cookie; with the cookie of a stored profile it changes nothing. Send `content-type: application/json`; a page of another origin gets 403. No other route starts a profile |
| `POST /api/v1/recommend` | `{ moodId?, text?, maxRuntimeMin?, company?, familiarity?, seed?, k?, exclude?, drop?, taken? }` → up to `k` picks (five by default) with reason lines; `familiarity: "less"` keeps only less widely known films, up to a fixed bound; `taken` lists the `whyKey` of the cards that stay, so a new card says something else; `drop` lists parts of the request to leave out, such as `runtime` or `newer`; `company` is the one the text names, and the form changes its own field; `understood.typedKids?` is true when the text itself asks for a film with kids; `understood.unknown?` names words that set no limit; `understood.limits?` lists, when fewer than five films fit, each limit that can be taken away; `understood.without?` lists active never genres and `understood.ceiling?` reports the intensity ceiling. Without a profile the picks are not stored and `requestId` is `null` |
| `POST /api/v1/recommend/changed` | `{ requestId, ratingsBefore }` → `changedByRatings`: the shown films that the same request does not give with the earlier ratings; ranks only, stores nothing |
| `GET /api/v1/search?q=&limit=` | films, series and the titles of matching people, with the profile's seen state and rating |
| `GET /api/v1/stats` | counts, time on films and series, ratings, favourites, decades and a 12-month timeline |
| `GET /api/v1/films/search?q=` | up to eight films by title, for the onboarding and seed pickers |
| `GET`/`POST /api/v1/onboarding` | films, ratings, minMarks, birthYear, about and ordered theme offers; `refused` names the films that stand there only for their rating, because the age rule refuses them; `?pack=<themeId>` loads a pack without never genres; POST saves ratings |
| `GET /api/v1/films/{id}/watch?region=CA` | the stored regional listings of one film: the services that stream, rent or sell it. It never asks TMDB, and answers 404 while the layer is off. See [Where to watch](configuration.md#where-to-watch) |
| `GET /api/v1/film-images/{filmId}/{kind}/{size}` | an optional film image: `poster` in `w154` or `w342`, `backdrop` in `w780` or `w1280`. It answers 404 while the layer is off. See [Film images](configuration.md#film-images-from-tmdb) |
| `GET /api/v1/fresh?window=now\|soon&audience=family\|teen` | films by first reported public release: `now` holds the last 56 days, `soon` the next 90, at most 100 each, with days, countries, channels, article views and an age tag. `now` does not mean that a cinema shows the film today. The same for everybody: no cookie, an `ETag`, cached for 5 minutes |
| `GET /api/v1/profile/fresh?window=&company=&order=views\|taste` | the same lists for the profile, with its age rule, its lists and its never genres; `company` takes `any` too, and without it the server applies the "About you" preset; `taste` orders the catalogue films of `now` |
| `GET /api/v1/badges` | rated and loved progress for each visible theme |
| `POST /api/v1/reactions` | `{ filmId, kind, rating?, requestId?, tapId? }` with kind `watchlist`, `seen`, `watched`, `not_this`, `hide`, `love` or `dislike`; the latest reaction per film wins, and a rating still counts under a later `watchlist`. `watched` marks a film as seen without a rating; on a film already seen it writes nothing. A `tapId` that came before writes nothing again. The answer holds `state`, the marks of the film, and `changed` |
| `DELETE /api/v1/reactions` | `{ filmId, list, tapId? }` takes a film off `watchlist`, `history`, `hidden` or `not_this`; `{ undo: tapId }` takes back exactly what that request did, once, or answers 404 `unknown_tap`. While a later removal holds the mark it answers 409 `removed_since`: take that removal back first |
| `PUT`/`DELETE /api/v1/series/watch` | marks a series seen in full or by seasons and rates it, or un-marks it |
| `GET /api/v1/profile/lists` | watchlist, history, hidden and "not this" films, and watched series |
| `GET`/`PATCH`/`DELETE /api/v1/profile` | GET returns summary, birthYear and about; PATCH replaces either or both (null clears); DELETE deletes the profile, its marks and its request log, and leaves the cookie, which then opens nothing |
| `GET /api/v1/health` | film and series counts and the language-model state |

## Sessions

A profile starts with the first mark or answer, not with a visit. Without one, the routes that read
answer as for a new visitor, store nothing and set no cookie. A route that saves answers 409
`no_profile` and stores nothing: call `POST /api/v1/session`, then send the request again with the
cookie. `cookie: true` in that answer means that the cookie is valid and its profile was deleted. A
request that only removes something answers 200 and removes nothing; a PATCH that only clears is one. At
most once an hour, a new start also deletes the profiles that hold nothing and were not seen for a day.

## Requests again with `drop`

A request goes again with `drop`, the parts to leave out: the server reads the same text, then
takes those parts away (`src/server/request-parts.ts`). An id of `understood.conditions`, such as
`country_in:JP`, takes away that one condition (`src/server/conditions.ts`). A length, a company or a
`familiarity` sent in its own field stays. The embedded text does not change. A limit chosen in the form is
cleared in the form itself. When fewer than five films pass, the page shows them, says how many they are,
and offers each limit for removal (`understood.limits`); no limit leaves by itself. `understood.unused` names
only some phrases that the grammar does not support: what the catalogue holds no fact about is a fixed list in
`parse-text.ts`. Other unread words are not named. Neither kind sets a hard limit, but both can still affect the
text match.

## Known limits

Known limit: a save that crosses a reset made in another tab, within the time of one request, can be lost
with the old profile. It can also start one more profile, for example when the browser has no room to store
the mark of the reset. When the browser refuses only the cookie of the profile, two saves close together can
start two empty profiles. Nothing of this reaches another person.

Known limit: the server keeps the last 2000 changes of marks in its memory for Undo. After a restart, or
after 2000 later changes, an Undo answers that the change is not known, and the marks stay. "Try again"
after a restart is a new change: a clear whose answer was lost then also removes a rating made since. A
clear of a rating removes all ratings of that film, also one made in another tab; its Undo brings them back.

Known limit: marks are sent one after the other, and a mark that still waits lives only in its page. A
reload or a closed tab before its turn loses it, although the page showed it.

Known limit: a second tap on a rating clears it. When the answer to the first tap was lost, the second tap
sends nothing and the film shows no rating, but the server can hold it. "Try again" or a reload shows it.

## Behind a proxy

A proxy must pass the `Host` of the browser with its port, or name it in `X-Forwarded-Host`. With another
host, `POST /api/v1/session` can answer 403 `cross_origin`, and a new browser cannot save.

## Profile fields

PATCH accepts `{ birthYear?, about? }` with at least one key. The year is an integer from 1900
through the current UTC year, or null. An `about` object requires all five fields:

```ts
{
  watchWith: ['partner'],        // alone, partner, kids, friends
  lovedGenres: ['comedy'],       // at most five, kept in chosen order
  neverGenres: ['thriller'],     // disjoint from lovedGenres
  eras: ['1990s_2000s'],         // classics, 1970s_80s, 1990s_2000s, 2010s_now
  intensity: 'gentle'            // gentle, some_tension, anything, or null
}
```

Genres are action, comedy, drama, science_fiction, horror, thriller, romance, animation,
documentary, crime and fantasy. Lists cannot contain duplicates; empty lists and null intensity
mean no answer. All-empty answers become null. Watch company, never genres and eras use fixed
list order. Unknown keys and invalid values return 400 with issue paths. PATCH returns only the
count summary, never the answers or year. A never-genre pack returns 404. Admin profile rows
add only `aboutFilled`, not answer values. Favourite films use `POST /api/v1/reactions` with
`kind: 'love'`, not a new profile field.

## Example

```bash
curl -s -X POST localhost:4310/api/v1/recommend -H 'content-type: application/json' \
  -d '{"moodId":"cozy","maxRuntimeMin":100,"company":"couple"}'
```
