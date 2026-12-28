# Public API and exposure rules

[Front page](../README.md) · [All documentation](README.md) · [OpenAPI description](openapi/public-v1.json) · [MCP](mcp.md)

Another program can ask CineMatch for films at `/api/public/v1/`. The answer depends on the request
alone: the API needs no key, reads no profile and sets no cookie. It saves no taste and no request history.
For the [rate limit](#limits), the server keeps caller addresses and call times in memory. It counts the last
60 seconds. Older entries stay until the next permitted call, so an idle server can hold them until it stops. Your
program keeps the ratings of its users and sends them with each request.

- [Calls and examples](#calls-and-examples)
- [New films, paging and versions](#new-films-paging-and-versions)
- [Who may call](#who-may-call)
- [Limits](#limits)
- [Errors](#errors)
- [Age bands](#age-bands)
- [Licences of the answers](#licences-of-the-answers)

## Calls and examples

| Call | Gives |
|---|---|
| `POST recommend` | picks for a mood or for a wish in plain English |
| `POST similar` | picks like one film, by title or id |
| `POST fresh` | picks of the last two years, or among the last cinema releases |
| `GET films/search` | films by title |
| `GET films/{id}` | the facts of one film |
| `GET openapi.json` | the OpenAPI description, also in [`docs/openapi/public-v1.json`](openapi/public-v1.json) |

Films have [Wikidata](https://www.wikidata.org/) ids, such as `Q20382729` for *Arrival*. Three
examples against a [running server](setup.md):

1. A mood:

```bash
curl -s localhost:4310/api/public/v1/recommend -H 'content-type: application/json' \
  -d '{"mood":"cozy","maxRuntimeMin":120}'
```

2. A typed wish with a taste. `loved` and `disliked` steer the picks; no film of `taste` comes back:

```bash
curl -s localhost:4310/api/public/v1/recommend -H 'content-type: application/json' \
  -d '{"text":"a funny film under two hours","ageBand":"adult","taste":{"loved":["Q484048"],"seen":["Q25043"]}}'
```

3. A search for the id, then the facts:

```bash
curl -s 'localhost:4310/api/public/v1/films/search?q=arrival'
curl -s localhost:4310/api/public/v1/films/Q20382729
```

## New films, paging and versions

**New films.** `POST fresh` picks films released in the last two years; `mood` is optional. With
`"cinemaRelease": true` it picks among films first released in the last 56 days that a source reports
in cinemas in some country. That is no cinema programme: it does not say that a cinema shows a film
today. New films that the catalogue does not have yet are left out, so the list is often short.
`npm run releases:refresh` updates it.

**More picks.** Send the ids you have shown in `exclude`. It takes 100 ids, and the paging ends
there. A shorter or empty list means that no more films fit. A search has no next page.

**Versions.** `v1` only grows: an answer may get new fields and an enum new values, so ignore what
you do not know. An unknown field in a request is an error. `catalogVersion` names the build of the
film data, and `engineVersion` the ranking rules: when one of them changes, the same request may
give other picks. An edit of a title on the server changes no version.

## Who may call

`PUBLIC_API` in `.env` sets it. Restart the server after a change.

| Value | Who gets an answer |
|---|---|
| `local` (default) | programs and pages on the same machine |
| `open` | every address that reaches the port, and every web page. There is no login. Needs `PUBLIC_API_TRUST_PROXY` |
| `off` | nobody |

`local` is no barrier behind a proxy or a tunnel on the same machine, because the requests they
forward can look local. Before you start one, set `off`, or `open` on purpose.

While the server starts, a local call over HTTPS, or one pipelined behind another on its connection,
can get 403: send it again after the start.

> [!WARNING]
> `PUBLIC_API=open` opens the public path only, but the screens and `/api/v1/` use the same port and
> have no login. Never expose the port itself. Put a proxy in front that passes `/api/public/v1/`
> alone.

To open the API to others:

1. Give the service its own folder with film data only, not the one with your profile.
2. Set `PUBLIC_API=open` and `PUBLIC_API_TRUST_PROXY=1`.
3. Start the server for this machine only: `npm run build`, then `npm start -- -H 127.0.0.1`.
4. Run a proxy with TLS on the same machine. It passes `/api/public/v1/` alone, writes the address
   of the caller as the last `X-Forwarded-For` entry, and drops cookies. It also limits the
   connections, the time for a body and the total rate.

`PUBLIC_API_TRUST_PROXY=0` is for a server without a proxy. Behind one, all callers would share one
limit.

## Limits

| Limit | Value | Over it |
|---|---|---|
| Calls of one address | 60 in a minute (`PUBLIC_API_RATE_PER_MIN`) | 429 `rate_limited` |
| Calls of all addresses | 600 in a minute (`PUBLIC_API_TOTAL_PER_MIN`) | 503 `busy` |
| `recommend`, `similar` and `fresh` | 1 runs, 4 wait up to 10 seconds | 503 `busy` |
| `films` and `openapi.json` | 2 run, 20 wait up to 5 seconds | 503 `busy` |
| Work on one call | 10 seconds | 503 `busy` |
| Body | 16 KB, sent within 5 seconds | 413 `body_too_large`, 408 `request_timeout` |

A 429, a `busy` and a `maintenance` answer have `Retry-After` in seconds. In `open` mode one address
gets one running and one waiting call for each of the two groups. People behind one address share
its limit, and an IPv6 network (`/64`) counts as one address. A restart clears the counts. The
limits keep one caller from taking the server; they do not protect it from a flood, which is the
work of the proxy.

## Errors

An error is `{ "error": { "code", "message", "issues"? } }`. Read `code`; `message` may change.

| Status | `code` | When |
|---|---|---|
| 400 | `invalid_json` | The body is not valid JSON. |
| 400 | `invalid_request` | A field or a parameter does not fit; `issues` names it. An unknown name counts too. |
| 403 | `forbidden` | The `PUBLIC_API` setting of the server does not allow this caller. |
| 404 | `unknown_film` | No such film, or not for this age band. The answer does not say which. |
| 408 | `request_timeout` | The body did not arrive within 5 seconds. |
| 413 | `body_too_large` | The body is larger than 16 KB. |
| 415 | `unsupported_media_type` | The body is not sent as `application/json`. |
| 429 | `rate_limited` | Too many calls of this caller in the last minute. |
| 500 | `server_error` | The server failed. The message is always the same. |
| 503 | `busy` | Too much work at once, or too many calls of all callers together. |
| 503 | `maintenance` | The database is being restored. |
| 503 | `model_unavailable` | Typed text needs the language model, and it did not load. A mood works without it. |

## Age bands

`ageBand` is `under_10`, `10_12`, `13_15`, `16_17` or `adult`. Without it the band is `16_17`,
and `audience` in the answer says `{ "ageBand": "16_17", "assumed": true }`. Send `adult` for films
for adults. Your program declares the band, and nobody checks it. Some ages are estimates
(`minAge.basis` is `estimate`), and a film without a known age counts by its genres and tags.
**This is no parental control.**

## Licences of the answers

| Fields | Source | Licence |
|---|---|---|
| `id`, `title`, `year`, `releaseDate`, `runtimeMin`, `genres`, `directors`, `cast`, `wikipediaUrl`, `minAge` with the basis `rating` | Wikidata | CC0 1.0 |
| `moods`, `axes`, `fresh`, `reason`, `reasons`, `minAge` with the basis `estimate` | CineMatch | CC0 1.0 |
| `excerpt` in `GET films/{id}` | English Wikipedia contributors | CC BY-SA 4.0 |

CC0 asks for no credit; `attribution` has a line you can show. Whoever shows or stores an `excerpt`
must keep its credit, the licence with its link, the link to the article, and the note that the text
is cleaned and shortened. A changed excerpt stays under CC BY-SA 4.0. The API serves no TMDB value
and no plot text. Titles that you add or edit in the admin show in public answers; hidden ones never do.
