# Guide: the screens

[Front page](../README.md) · [All documentation](README.md)

Use this guide to get a pick, refine it and save what you watched. By default the ranking runs on the
CineMatch server that you start, with no account and no API key.

You need a running app: see [setup](setup.md). Open <http://127.0.0.1:4310>.

- [Pick a mood](#pick-a-mood)
- [Type a request](#type-a-request)
- [Get a short list or none](#get-a-short-list-or-none)
- [Page through more films](#page-through-more-films)
- [Ask for films like one you know](#ask-for-films-like-one-you-know)
- [Rate and teach your taste](#rate-and-teach-your-taste)
- [Tell it about you](#tell-it-about-you)
- [Search films, people and series](#search-films-people-and-series)
- [Save, revisit and count](#save-revisit-and-count)
- [Browse new releases](#browse-new-releases)
- [Themes, phone and data](#themes-phone-and-data)

## Pick a mood

**Up to five picks for a mood or a request.** Tap one of 12 moods or type "a dark thriller under 2
hours". Set a runtime limit and the company (solo, couple, kids). Each pick carries its reasons.

1. On **Tonight**, tap a mood. The first pick opens with its reason; the other picks stand beside it.
2. Tap another pick to open it.
3. On the open pick, tap **Add to list**, **Seen it** or **Not this**. "Not this" replaces the film if another one fits.
4. Open **Change limits** for the company, the length and how well known the films should be.

**A request folds over its films.** When the films arrive, the moods, the text field and the limits fold into
one bar, on a phone and on a laptop. Select the folded request to reopen the controls. A new limit asks again at once, and a failed request leaves the last films on the page.

[How the ranking works](algorithm.md) explains the order and the reasons.

## Type a request

1. Type the request under **Or in your own words** and press **Find**. For example: "a quiet drama from Japan".
2. Read the chips under **Understood as**. They show what CineMatch read.
3. Tap the remove mark of a chip to take that one part back. The rest of the sentence stays.
4. Look for the words marked **Not used**. They set no limit, but can still affect the text match.
   CineMatch does not list every word it could not read.

"French" means the country a film comes from. "In French" means its language. "Under 90 minutes" means
89 at most.

- [How a request is read](algorithm.md#typed-requests)
- [What the parser can miss](limitations.md#typed-requests)

## Get a short list or none

**When fewer than five films fit, the page says so.** It shows the films that fit, says how many they are and
names each limit of the request. A tap on a limit asks again without it. No limit leaves
without a tap, and the age rules and never genres of a profile are never offered.

An empty list offers the same: tap one limit to look again without it.

## Page through more films

**"Show five more" asks for the next page.** It requests up to five more films with the same limits and
no title repeated from earlier pages. Asking the same request again also advances when a next page
is available. A changed limit starts at the first five of the new list, also when the chooser is still open. A tap on
a limit that already holds changes nothing. Back to the first five restarts the request; rejected films stay out. When no film
remains, the page says so and offers a restart.

## Ask for films like one you know

**"Films like this".** From any film, ask for films close to it, and make them lighter, darker,
shorter or newer.

1. Open a film and tap **Films like this**, or type "like" and the title on Tonight.
2. Tap **Lighter**, **Darker**, **Shorter** or **Newer** to change the direction.

For films you may not know, choose **Less widely known** under **Change limits**. It sets an upper bound on
how known a film is.

<p align="center">
  <a href="../.github/assets/discovery-dark.webp"><img src="../.github/assets/discovery-dark.webp" width="330"
     alt="Change limits, open: As a couple, Up to 120 min and Less widely known are chosen."></a>
</p>

<p align="center">
  <sub><i>Set how familiar the films should be.</i></sub>
</p>

## Rate and teach your taste

**Three one-tap ratings** on cards, list rows and Taste rows: Loved it, It was OK, Not for me.
"Seen it" alone keeps a film out of the picks, with no opinion.
Tap the checked level to clear it. Rated films count as seen and leave the next picks.

"It was OK" keeps a film out of the picks without steering your taste.

**Taste**: about 30 well-known films, title search and theme packs of up to 24 films. Every tap
saves at once; Show my picks works at any count. Each theme has badges for 10 rated and 10 loved;
the **You** screen shows them.

1. Open **Taste**. Rate the films you have seen and leave the rest.
2. Choose a theme pack, or tap **Find a film** to add one by title.
3. Tap **Show my picks**.

## Tell it about you

**About you**: seven optional questions shape the first Taste films and mood picks. Skip saves
nothing; the **You** screen shows them in a line and links back to edit them.

**Optional year of birth**: skip it, change it or remove it in About you. It enables
suitability rules for minors and a mild age prior for generic mood requests.

This is [no parental control](limitations.md#age-and-suitability). The rules for each age are in
[Ranking and explanations](algorithm.md#viewer-age).

## Search films, people and series

**Search** every title by name, or a director or an actor. It ignores case and accents and
tolerates a typo or two.

1. Open **Search** and type a title, a director or an actor.
2. Open a row to rate the film, save it or ask for something like it. **Escape** closes it, as in every list.

**TV series**: mark a series seen in full or by seasons and rate it; watch time counts toward
Stats.

For a series, choose **Seen in full** or **Some seasons**, then a rating. Series are not in the film picks.

## Save, revisit and count

**My list** has two parts:

- **Saved** holds the films you added. Order them by date, length or title.
- **History** holds what you have seen, by month. Open a film to change its rating or remove it.

Hidden films are under **You**. "Show again" lets one come back.

**You** shows the films you rated, the films you loved, the time you watched and your badges. The
time is left out when a title you have seen has no known length.

**Your stats**: films and series seen, time watched, a three-way rating split, most-loved
genres, favourite genres, directors, actors and decades.

Open it from **You → Your stats**. The time of series is marked "about" where it is
[an estimate](limitations.md#series).

<p align="center">
  <picture>
    <source media="(max-width: 640px)" srcset="../.github/assets/stats-phone-dark.webp">
    <img src="../.github/assets/stats-dark.webp" width="800"
         alt="Your stats: five films seen, the time watched, and the split of loved, OK and not for me.">
  </picture>
</p>

<p align="center">
  <sub><i>Demo profile: 5 films · 9 h 33 min · 2 loved, 2 OK, 1 not for me.</i></sub>
</p>

## Browse new releases

Tonight ends with up to three new films. **New releases** holds the full lists: **Last 8 weeks** and **Coming soon**.

1. Order the list by article views or **For your taste**.
2. Use **Cinema releases** or **At home** to keep films with that kind of reported release.
3. Open a film for its dates, countries and channels.

"At home" means a reported streaming, TV or video release in some country. It does not say where a film
streams now. [Release lists](releases.md) holds the rules and the daily refresh.

<p align="center">
  <a href="../.github/assets/at-home-light.webp"><img src="../.github/assets/at-home-light.webp" width="330"
     alt="New releases with At home on: two films with their release dates and channels, and a note about films without a stated channel."></a>
</p>

<p align="center">
  <sub><i>At home shows reported release channels, not live availability.<br>
  Dates and titles here are test data.</i></sub>
</p>

**Where to watch** is another, optional section in the film details. It names the services of your region when they
are known. The region starts from the languages or the time zone of your browser, and you can change it there. [Turn it on](configuration.md#where-to-watch). Services never filter the picks.

## Themes, phone and data

**A drawn scene for every film**, made in the browser from its genre, year and tone. The browser
loads the artwork from the CineMatch server. [Film images from TMDB](configuration.md#film-images-from-tmdb) are optional.

**Light and dark themes**, a phone layout, installable as a PWA. In the browser menu of a phone, choose the
command that adds the page to the home screen. [Open the app on a phone](setup.md#on-a-phone) says how to reach it.

**No account.** The profile is anonymous and bound to a signed cookie on your
device. The fonts and icons ship with the app, so no page asks another host for anything. The profile itself is stored on the CineMatch server that you use.

**You → Your data** deletes the profile with its ratings, saved films, hidden films and answers.

Other screens and interfaces:

- **[Admin](admin.md)**: curate titles, add from Wikidata, run maintenance jobs, manage profiles and restore backups.
- **For other programs**: a [public API](api.md) with no key, and an
  [MCP server](mcp.md) for AI assistants.
