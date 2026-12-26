---
title: Check each documented claim against the file that keeps it
module: docs
date: 2026-12-26
problem_type: best_practice
component: documentation
severity: medium
applies_when: "Writing or moving a sentence that states what a command or a route does"
symptoms:
  - "A faithful move of the README into docs pages carried claims that the code did not keep"
root_cause: inadequate_documentation
resolution_type: documentation_update
tags: [documentation, readme, links, screenshots]
---

# Check each documented claim against the file that keeps it

**Lesson:** a sentence that states what a command or a route does is checked against the file that does it, in the same change that writes or moves the sentence. A documented command is run once on scratch data.

## Problem
The README went from 1,156 lines to 243, and the long material moved to 14 pages under `docs/`. The move kept the code blocks and table rows, and `scripts/check-links.ts`, run by `scripts/gate.sh`, resolves every relative link and anchor of the tracked Markdown files. Neither shows that the text is correct.

## What was found
A read of each moved claim against the source found claims the code did not keep. The old README held them too.

| Claim to get right | What the code does | File |
|---|---|---|
| Optional layers without credentials | `tmdb:purge` does not skip: it needs no TMDB token and deletes the stored rows and image files | `src/data/tmdb/purge.ts` |
| What the public API keeps | Caller addresses and call times stay in memory for the rate limit | `src/server/public/limiter.ts` |
| `npm run setup -- --limit 300` | A target at ingest, not a cap on the total of titles | `src/data/setup.ts` |
| Same request, same picks | The app, the public API and the command line share parsing rules and ranking; equal text does not mean equal picks | `docs/algorithm.md`, "One reader for every interface" |

A fix can bring in a new false sentence: a copy command that nests the folder on a second run, or a launch command that needs a build first.

## How to check
- For each moved or new claim, open the named file. `git grep` the command, option or route in `src/` and `docs/`, and correct every copy of the sentence, including `docs/openapi/`.
- Look for words of absence or equality: "nothing", "only", "needs no", "same", "at most". Each needs a line of code behind it.
- Run a changed command once on scratch data, and a second time if it creates files.
- `bash scripts/gate.sh` finds broken links and anchors, not false sentences.

## Picture captions
Captions of the README pictures state titles and counts. `e2e/readme.capture.ts` (`npm run shots -- readme`) asserts them, so a capture fails when a stated value changes. It also fails on any request to another host, which keeps third-party images out of the pictures. Add an assertion for each new fact in a caption.

For promises about screens, see [Check each screen claim against the running interface](check-screen-claims-against-the-interface-2026-12-24.md).
