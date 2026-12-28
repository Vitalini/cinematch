# Limitations

[Front page](../README.md) · [All documentation](README.md) · [Guide](guide.md)

Check what the parser, data and age rules can miss.

- [Typed requests](#typed-requests)
- [Coverage and estimates](#coverage-and-estimates)
- [Age and suitability](#age-and-suitability)
- [Storage and tabs](#storage-and-tabs)
- [Releases](#releases)
- [Series](#series)

## Typed requests

- **Typed conditions follow a fixed grammar.** After "no horror, thriller" the thriller is a wish, because a
  comma alone starts a new one; "no horror or thriller" refuses both. A refusal the grammar does not know is
  named as not used and never guessed, so a wish joined to it with "and" is lost too: "nothing new and scary" sets no limit. "No violence", "at least 90 minutes" and "between 90 and 120 minutes" are named as not used.
- **A request holds at most 300 characters**, and a title search 100. The field says when it is full.
- **"Less widely known" beside other words** also ranks by the words themselves. The control in the form
  only sets the bound, so the order can differ.
- **The line about a typed service knows a fixed list of names**, such as Netflix and Hulu. A request with
  another service gets no such line. The words of both can still affect the text match.
- **Romanised titles still have gaps.** Alternate-title matching does not resolve every spelling.
- **A phrase that is exactly a film's alternate title reads as that film.** Typed alone, "Merry
  Christmas" (an alternate title of Joyeux Noël) puts Joyeux Noël first. One Latin-script word, or a
  text with a mood, genre, era, person, company, length or negation, keeps its normal reading.
- **With loved eras, a page can hold two films of one series or genre more than usual**, when the eras have few
  films that fit. A short page with one genre can show fewer films of the loved eras than the catalogue has.

[How a request is read](algorithm.md#typed-requests) has the rules and more examples.

## Coverage and estimates

- **Catalogue coverage is limited.** The main catalogue requires at least 16 Wikidata sitelinks
  for films and 20 for animated films. The fresh film refresh uses article views instead.
  Films without a runtime on Wikidata are not admitted. A festival date can count as the release.
- **Country and language come from Wikidata.** Every film has a country and 99.6% have a language. They say
  who made a film and what is spoken in it, not where it is set. A co-production counts for each of its
  countries.
- **Tags are one model's estimates.** No human reviewed them. The first pass did not verify
  complete text delivery; its rows remain only for films marked as known.
- **Mood and similarity are estimates.** Shared moods and audience ages do not guarantee the same feel.
- **Genre trees can differ.** The animated films use the Wikidata genre tree of their add;
  the other films keep the tree of their build.
- English only, one device profile per browser. Evaluation judges differed between rounds.

## Age and suitability

- **Films that the refresh added** and that have no tags yet never appear in With kids picks, or in picks
  and Search for viewers under 18.
- **Age is not a parental control.** The year is self-reported and editable, with no lock or PIN.
  For a profile under 18, Search, the title picker, "Films like this" and a typed request leave out the
  films the picks refuse, and all series: they carry no age data. My list and History keep the films the
  profile marked itself.
- **With kids and an adult's own words.** An adult who turns "With kids" on can type a film that is not for
  children: its title is shown, the picks stay suitable for children. The public API refuses such a title.
- **Titles inside a refusal, under 18.** An ordinary word that is also the title of a refused film can become
  "…" too. A title the catalogue does not have, or keeps hidden, stands as it was typed. An adult always reads the typed words.
- **Suitability data are incomplete.** Ratings do not cover every film. Estimated ages can differ
  from an independent tagger's ages. Known ratings remain part of the suitability check.
- **About you answers are recommendation inputs, not a parental control.** Never genres and
  intensity do not filter search, title pages, History or My list.

[Viewer age](algorithm.md#viewer-age) and [With kids](algorithm.md#with-kids) have the rules.

## Storage and tabs

- **A new year of birth or another profile loads every open tab again.** Text typed there and not saved
  goes. A save on its way gets ten seconds to finish; if it then fails, no "Try again" shows. A browser
  that blocks its storage cannot tell its other tabs, and keeps no request between two screens. When
  the tab with Admin is closed during a restore, the others load at its start and not at its end.
- **The About you answers and year of birth stay on the CineMatch server**, in the profile row.
  They are not in browser storage, cookies, recommendation logs or the marks export, and are not
  sent to the optional LLM. The admin profile list shows an age band and whether answers are
  filled, not their values. An admin backup download contains the About you answers and year of
  birth. Clearing answers or the year, resetting or deleting the profile removes the corresponding
  data from the live profile; existing backups keep their snapshot.

The [app API](app-api.md#known-limits) lists the limits of saves, Undo and lost answers.

## Releases

- **"New releases" is not a cinema programme.** It holds the 100 most viewed films by their first reported
  release day, anywhere. Days and channels are as complete as Wikipedia and Wikidata.

[Release lists](releases.md#what-a-release-row-means) explains dates and channels.

## Series

- **Series are not in the picks.** They appear in search, History and Stats only.
- **Episode runtime is estimated for about half of the series**: Wikidata has no runtime for
  about 46% of them, so the app uses a genre default and labels the time "about".
