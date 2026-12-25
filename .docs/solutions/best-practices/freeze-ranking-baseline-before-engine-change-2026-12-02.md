---
title: Freeze the ranking baseline before the engine change
module: engine
date: 2026-12-02
problem_type: best_practice
component: testing_framework
severity: high
symptoms: []
root_cause: inadequate_documentation
resolution_type: test_fix
tags: [ranking, snapshots, regression]
---

# Freeze the ranking baseline before the engine change

**Lesson:** capture the unchanged path before adding the engine feature, then keep that snapshot frozen.

## Practice
- `src/engine/__tests__/no-viewer-identity.test.ts` compares against a snapshot written before the age layer. It is never edited.
- `src/engine/__tests__/no-about-identity.test.ts` does the same for empty About you answers, including viewers with a birth year.
- Compare picks, scores, components and reasons. Both tests exclude the engine version and weights from the comparison; those may change.
- Cover moods, profiles with and without taste, company, seeds, genres, query vectors, axis targets and constraints. The About test includes birth years 1990 and 2016.

## When the baseline was rebuilt
The strict guard for arm D failed despite identical picks. The checksum includes row timestamps and appears in the top-20 file. A rebuild can change both without moving a score. The original folder was gone, so row equality was unknown.

Before measuring the admission floor or seeing any new pick, the plan recorded what D had to prove: the ranking must reproduce. Strict comparison stays the default in `src/eval/arms.ts`.

Run `npm run eval:arms -- --guard D --checksum-apart --dir data/fresh/cat-d`. Require identical picks and top 20 with scores. Only the checksum is reported separately. Never use this result as proof of identical data.

## Lock the method before the first experimental pick
Wait for review and merge of the code that runs a one-time catalogue refresh. Arm G needed the New releases changes first. A second refresh would change the input, not just repeat a command.

1. Commit the conditions, inputs and failure rules (`d7e171f`), then the unchanged G0 answers (`def92e7`). The baseline guard must skip the new chooser, not compute its answer and discard it.
2. Review the rule and score against the frozen text. Commit the lock alone (`301f25a`). It names the conditions, baseline and reviewed code with their hashes.
3. Check the lock before the first real pick (`ed61831`). Keep shared refactors out until the score exists.
4. On failure remove the rule and its reads. Keep the frozen files. `--score` compares a replay with the record. Lock, freeze G, guard G, pool and save refuse with one line, not a new run.

## Keep the commits the record names
Use a merge commit without rebasing the recorded branch. After the score a rebase left the files intact but changed the ids. The plan needed a translation: registration `bd0cd10` → `d7e171f`, baseline `1ec5014` → `def92e7`, reviewed code `24ae4b6` → `f466493`. Only four of six code hashes still matched. The base had changed `types.ts` and `candidates.ts`. An id table explains the difference. It does not restore the locked bytes.

## Detect it again
Run both identity tests without regenerating their fixtures. The merged changes also left the empty-answer golden scores unchanged: main 0.642, relevance 0.560 and mood 0.433.

2026-12-25: Compare the same request and rows with the earlier code, not just with an empty table on the new branch. In `layer.test.ts`, five ordered ids match for mood and text with and without TMDB data. That does not prove identical replies across versions. Compare `src/server/films.ts` at `b238c3d^1` and `b238c3d`: a fresh row used to supply `tmdb.posterUrl` (an address or null), `voteAverage` and `voteCount` even without a token. Without a token the whole `tmdb` field now disappears. With display on and a token, the two rating fields remain but `posterUrl` is gone even with images off. With images enabled, available pictures have tags under `images`, not outside addresses.
