# Security policy

## Supported versions

CineMatch has no releases yet. Security fixes go to the `main` branch.

## Report a vulnerability

**Do not open a public issue.** Report it privately through GitHub:

1. Open the repository's **Security** tab.
2. Select **Report a vulnerability** (GitHub private vulnerability reporting).

Include what an attacker can do, the steps or code to reproduce it, and the commit you tested.
You get an answer in the advisory thread. A fix is published together with the advisory.

## Scope

CineMatch is built to run on your own machine. These are in scope:

- the HTTP API under `/api/v1` and the device cookie that binds a profile;
- the data build (requests to Wikidata and Wikipedia, the response cache);
- the optional layers (TMDB, the LLM) and how they handle keys;
- the film image route, `/api/v1/film-images/`. It must fetch only from the one TMDB image host, only paths
  from the database, and stay within its limits of size, time and number. A way to make it fetch another
  address, serve another file or pass on the token is a vulnerability;
- the "Where to watch" route, `/api/v1/films/{id}/watch`. It answers from the database only. A way to make it
  ask another host, or to learn from it that a film is hidden by the age rule, is a vulnerability;
- secrets or personal data in the repository or its history.

Exposing the development server to the internet without a proxy, authentication and HTTPS is not
a supported setup.
