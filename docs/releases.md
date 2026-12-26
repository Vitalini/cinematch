# Release lists and fresh films

[Front page](../README.md) · [All documentation](README.md) · [Setup](setup.md)

Two refreshes exist. They do different work:

| Command | Changes | Effect on the picks |
|---|---|---|
| `npm run releases:refresh` | the lists "New releases" and "Coming soon" | none on ordinary Tonight picks; it can change the cinema-only results of [`POST fresh`](api.md#new-films-paging-and-versions) and of the MCP tool `fresh_films` |
| `npm run fresh:refresh` | the catalogue: adds much-read films of the last 24 months | the added films can be picked |

A full `npm run setup` tries to fill the release lists once. If it reports `not refreshed`, run
`npm run releases:refresh` later. Setup never adds fresh films.

## New releases and Coming soon

Tonight shows up to three eligible releases, and `/new-releases` holds the two full lists: films first released in
the last 8 weeks, and films expected in the next 90 days. Both are worldwide and hold at most 100
films, those with the most English Wikipedia article views over 7 days. They say when a film first came
out. They are not a cinema programme: no source here holds showtimes, so a film in the list can have left
the cinemas, and an older one can still be there.

The lists stand beside the catalogue. They do not change ordinary Tonight picks, and most of their films are not
in the catalogue. Such a film opens a panel of facts with no rating and no reason. "For your taste"
orders the films that are in the catalogue and says how many were compared.

## Daily refresh of the lists

Fill the lists once a day:

```bash
npm run releases:refresh
```

A schedule is up to you. This crontab line runs it at 06:30 on a machine whose clock is in UTC; the
article views of the day before are ready after about 06:00 UTC. Set `CINEMATCH_DIR` to the full path of your clone:

```text
CINEMATCH_DIR=<full path of your clone>
30 6 * * * cd "$CINEMATCH_DIR" && npm run releases:refresh
```

With the server running, the command submits the job to it. Admin has the same job, **Refresh new
releases**. A run that fails keeps the last good lists. Each list shows the day of its data, in UTC,
and says when that day is more than 2 days old.

If a refresh fails, run it again later. A week-old list still works and shows its day.

## What a release row means

- **Sources.** Release days, places and the gross come from English Wikipedia infoboxes and from Wikidata
  statements. When both date the same country, the infobox day counts.
- **The day is the first reported one.** Both sources can miss an earlier opening. Four films of the
  first check opened 1 to 7 days before the listed day. Festival days are shown, but do not count.
- **"Cinema release" needs evidence:** a stated theatrical release, or a gross. It means that the film ran
  in cinemas somewhere. Without a statement the panel says "Channel not stated".
- **"At home" needs a statement too:** a stated streaming, TV or video release, in any country. It says how
  the film came out, not where it streams now. The page counts the films with no stated channel, because
  nothing is known about them. With both filters on, a film must have both kinds of release.
- **Age.** A profile under 18, and With kids, see only films with a suitable age rating, so their list is
  short. "Coming soon" is empty for them, because upcoming films have no age rating yet.

[Where to watch](configuration.md#where-to-watch) is a different thing: it names services of one region as of the data date it shows.

## Fresh films in the catalogue

Use **Jobs → Add fresh films** or run `npm run fresh:refresh`. With the server running,
the command submits the job to it. The job first makes a backup of about 420 MB, and CineMatch
keeps the last five. Without a running server, the command makes no backup.
`npm run setup` alone adds no fresh films: run the refresh after it.

The refresh admits films with at least 54,000 English Wikipedia article views over 30 days.
The floor is the rounded median for fresh films already in the catalogue. On 2026-12-23,
only 29 days of counts were available. The refresh added 56 films, bringing the number
of fresh films to 282. A second run that day added 0.

[Evaluation](evaluation.md#fresh-films-arms-e-and-f) measures the effect on the picks.
