# Evaluation

[Front page](../README.md) · [All documentation](README.md) · [Ranking and explanations](algorithm.md)

Precision@5 averages the number of labelled fits in the first five slots divided by five, over the requests of a set.
Coverage is the share of those picks that have a label. An unlabelled pick counts as a miss.

These are regression checks on provisional labels. They are no viewer approval ratings and no independent
benchmark. Each section below is a record of its own time; later changes do not rewrite it.

- [Latest recorded run](#latest-recorded-run)
- [What blocks and what is reported](#what-blocks-and-what-is-reported)
- [Catalogue and ranking, arms A to D](#catalogue-and-ranking-arms-a-to-d)
- [Fresh films, arms E and F](#fresh-films-arms-e-and-f)
- [A marked fresh card, arm G](#a-marked-fresh-card-arm-g)
- [Age prior](#age-prior)
- [About you](#about-you)
- [Typed requests](#typed-requests)
- [Mood and age tags](#mood-and-age-tags)
- [Performance](#performance)
- [Reproduce the checks](#reproduce-the-checks)

## Latest recorded run

The run of 2026-12-26 in [`eval/usability/result.json`](../eval/usability/result.json), on 12,584 films:

| Set | Requests | P@5 before the rule changes | P@5 after | Requests with changed rules | New picks without a label |
|---|---|---|---|---|---|
| Main | 48 | 0.854 | 0.838 | 8 | 11 |
| Relevance | 20 | 0.740 | 0.730 | 11 | 14 |
| Mood | 24 | 0.933 | 0.933 | 0 | 0 |

All of it comes from the queries whose rule changed on purpose.
Their 95 picks have 25 films without a label, none before, and an unlabelled film counts as a miss.
No label was added after the picks were seen.

## What blocks and what is reported

`npm run eval:gate` runs on your local catalogue. `npm run gate:full` includes it.

| Check | Effect |
|---|---|
| Judged top-5 coverage of every system on the main set is at least 0.9 | blocks |
| Main Precision@5 beats the popularity baseline and the genre baseline | blocks |
| Age properties P1, P3 and P4 | blocks |
| About-you properties, without A7 and A8 | blocks |
| Typed-request properties X1–X7 | blocks |
| No list for children holds an untagged fresh film | blocks |
| Main Precision@5 against the 0.6 target | reported |
| Precision@5 of the relevance and mood sets | reported |
| Age property P2, About-you A7 and A8, cinephile requests X8 | reported |
| MovieLens check, when its data can be reached | reported |

## Catalogue and ranking, arms A to D

The earlier comparison measured Precision@5 and coverage for arms A–D.
Arm D had 12,528 films.
A is the starting catalogue; B adds catalogue changes; C adds tags; D adds the ranking rules.
The old-label scores are report-only. They do not set the gate.

```text
pooled labels
arm  set        engine P@5  coverage  popular  genre
A    main       0.663       1.000     0.204    0.546
A    relevance  0.710       1.000       -        -
A    mood       0.783       1.000       -        -
B    main       0.696       1.000     0.188    0.567
B    relevance  0.700       1.000       -        -
B    mood       0.800       1.000       -        -
C    main       0.858       1.000     0.171    0.542
C    relevance  0.760       1.000       -        -
C    mood       0.933       1.000       -        -
D    main       0.854       1.000     0.188    0.600
D    relevance  0.740       1.000       -        -
D    mood       0.933       1.000       -        -

old labels (report only)
arm  set        engine P@5  coverage  popular  genre
A    main       0.650       0.966     0.204    0.525
A    relevance  0.560       0.571       -        -
A    mood       0.433       0.433       -        -
B    main       0.592       0.870     0.063    0.367
B    relevance  0.550       0.556       -        -
B    mood       0.375       0.375       -        -
C    main       0.563       0.640     0.058    0.354
C    relevance  0.590       0.596       -        -
C    mood       0.450       0.450       -        -
D    main       0.575       0.646     0.058    0.400
D    relevance  0.540       0.540       -        -
D    mood       0.475       0.475       -        -
bootstrap main: D - A 0.192 [0.133, 0.250]
bootstrap relevance: D - A 0.030 [-0.050, 0.110]
bootstrap mood: D - A 0.150 [0.075, 0.233]
```

Bootstrap lines show the D minus A difference and its interval.
All arms and sets have pooled coverage 1.000. The A–D evaluation passed.
No With-kids pick exceeded the checked limits. The first score failed only that property;
the stricter tag-age rule removed the two films before the final score.
The judging rounds covered 637 pairs plus 60 controls, then 13 pairs plus the same controls.
Control agreement was 53 of 60 (binding); round 2 was 51 of 60 (report-only).

The frozen picks of every arm are in [`eval/arms/`](../eval/arms), such as [`D.json`](../eval/arms/D.json).

## Fresh films, arms E and F

Arm E adds 56 films to D, bringing the catalogue to 12,584. Precision@5 was unchanged
on every set. Of 92 golden queries, 86 kept the same five picks. Four got one different film,
among them the Adrenaline and Scary buttons, and two changed only the order. None of the 12 moods
showed a fresh film in the first two cards. The target was at least 10 of 12.

Arm F tested putting a matching fresh film on the first or second card. The minimum
allowed lower bound for the mood Precision@5 difference from D was -0.05.

| Experiment | Fresh cards in the first two slots across all moods | Lower bound |
|---|---|---|
| F, minimum mood fit in the candidate set | 11/24 | -0.058 |
| F, median mood fit (the only planned retry) | 9/24 | -0.083 |

Both attempts failed. The preset failure rule required removal, so **E ships, not F**.
Testing `moodTaste` at 0 and 0.2 did not improve mood precision. It stays at 0.1.
The records are [`E.json`](../eval/arms/E.json), [`F.json`](../eval/arms/F.json) and [`fresh-rule.json`](../eval/arms/fresh-rule.json).

Different judges assessed the 650 earlier pairs and the 93 new pairs in separate rounds.
In the binding round for the new pairs, 52 of 60 hidden controls agreed with earlier labels.
Treat these provisional labels as a regression check, not an independent benchmark.
Unlabelled picks count as misses.

## A marked fresh card, arm G

Arm G kept the first pick, put one extra card marked "Fresh pick" second, and moved the other picks down. It was
measured once, against rules fixed before any pick was made, and the baseline G0. **It failed and was removed.**

| Line that blocks | Result | Needed | Met |
|---|---|---|---|
| Lower bound of the Precision@5 difference, new mood set | -0.108 (mean -0.067) | at least -0.05 | no |
| Lower bound of the difference, main set | -0.050 (mean -0.025) | at least -0.05 | yes |
| Lower bound of the difference, relevance set | 0.000 | at least -0.05 | yes |
| Moods with a fresh film in the first two cards | 12 of 12 | at least 10 | yes |
| Moods with a fresh film there that fits | 8 of 12 | at least 10 | no |
| Hidden controls that agree with earlier labels | 51 of 60 | at least 48 | yes |

Precision of the first five cards on the new mood set fell from 0.908 to 0.842. The full record is
[`g-result.json`](../eval/arms/g-result.json), and the fixed rules are [`g-rule.json`](../eval/arms/g-rule.json).
`npm run eval:arm-g -- --score` scores the record again from the committed files.

## Age prior

The checks are P1 (suitability), P3 (explicit-request equality) and P4 (family-leaning
child picks); these block the full gate. P2 reports the release-year shift and remains report-only.
Suitability means passing the app's rule, not a human assessment of each film. The child rule
uses the strict family signal; the teen rule also reads the tag age. `eval:age` writes `eval/reports/age.json` locally.

## About you

`npm run eval:about` checks fixed profiles with `aboutKids = 0.08`. A1–A6 and A9–A17 block the full gate;
A7 (era shift) and A8 (company lean) are report-only. A10 checks the Kids-only preset's family
share of 1.00 and that explicit Solo adds no kids lean. A12 allows the kids reason only on family
films. A15 checks that company counts once; A16 checks that the next page repeats no film and
keeps the limits. A17 checks that a stated era holds: a profile that likes films from 2010 on gets at least 3 of
5 picks from there.

The numbers below are of 2026-12-03, on 12,000 films. A13 checks the soft lean: Parents' mood fit is 0.886 with answers and 0.905 without, a ratio of
0.979 against the 0.9 floor. The Kids-only hard filter's mood fit, 0.721 / 0.847, is report-only.
Golden scores of that day, with the first labels, were 0.650 / 0.560 / 0.433. The identity snapshots stayed unchanged; kids rows are
checked by property, and every other row matched its snapshot.

## Typed requests

`npm run eval:usability` holds the registered checks of the typed conditions on a copy of the catalogue:
`--guard` compares the picks with the frozen lists, and `--check` asks every registered request and tests each pick
against the stored facts. The recorded run made 899 asks with 1,794 requests and saw 6,805 picks. No pick broke a
condition or the age rule. It asks through the path of the app, with a test profile. The last numbers are in `eval/usability/result.json`.

`eval:text` uses fixed labels. X1–X7 block `npm run eval:gate`; X8 reports the cinephile requests.
These are measured readings, not a claim that every request is understood.

| Check | Result |
|---|---|
| X1 people | Surnames 24/24, full names 4/4, no person 23/23 |
| X2 titles | Right 46/49, wrong 0, series as film 0, false seeds 0/16, misses 3, did you mean 1/3 |
| X3 moods | Right 18/42, wrong 0, dropped though acceptable 4, rightly none 20 |
| X4 phrases | 77/77 |
| X5 bounds | 181/181 picks of 38 bound cases |
| X6 unread | Unread probes stay unread; golden read 18/18, mood texts read 22/22 |
| X7 frozen | 35/35 unchanged |

Moana and Inside Out, which several films share, read as the best-known film. Arival, Casablanka
and Inceptoin are missed titles; one of the three gets the right correction. "nothing too long"
also gets a close film suggestion, but no picks until the person accepts it. A title typed alone in its original
language reads as the film's own title: "Le Salaire de la peur" gets the picks of "The Wages of Fear".
A romanised title the catalogue does not store, such as "Sen to Chihiro no Kamikakushi", is not read.

## Mood and age tags

Mood axes, moods, a family flag and a minimum age come from offline tagging.
The tagger used its own knowledge and the stored Wikipedia excerpt. No human reviewed these tags.
Of 12,584 films, 3,992 have text-only tags in the committed file. The same offline tools
tagged all 56 additions from text. A second tagger rated the films relevant to children.
The minimum age is an estimate, not a rating.
A second independent tagger checked 300 films. Weighted agreement was 0.853 for tone, 0.754 for pace,
0.672 for intensity and 0.525 for complexity; family agreement was κ 0.959.

One threshold failed on the first validation: intensity differed by two or more levels for 19 of
300 films, against a limit of 15. The pre-registered remedy ran once. Films tagged from text alone
were tagged again with the full plot section where available. The second validation passed at
the limit: 15 of 300. The rubric and thresholds did not change.
For the first pass, delivery of each film's text to the tagger was not verified. Its rows remain
only for films the tagger marked as known. For the second pass, delivery of every part of every
batch is recorded.

The committed rows are [`catalog/film-tags.jsonl`](../catalog/film-tags.jsonl).

## Performance

An in-memory similarity-scale cache reuses calculations without changing picks: the measured warm
median with 30 ratings fell from 2,932 ms to 165 ms; the taste vector still updates on each request.

## Reproduce the checks

Stop the server first: one process may hold a catalogue folder. Work on a copy, and use it for every check. Run this
as one block: the brackets keep the settings together, and a failed copy stops it before any check. Each run makes a
new copy as large as the catalogue; its last line prints the folder to delete.

```bash
(
COPY=$(mktemp -d data/eval-copy.XXXXXX) || exit 1
cp -R data/pglite/. "$COPY/" || exit 1
export DATABASE_URL="pglite:$COPY"
npm run eval:age -- --dir "$COPY"
npm run eval:about -- --dir "$COPY"
npm run eval:text -- --dir "$COPY"
npm run eval:reasons -- --dir "$COPY"
npm run eval:golden
npm run eval:golden -- --set relevance
npm run eval:golden -- --set mood
npm run eval:usability -- --guard --dir "$COPY"
npm run eval:usability -- --check --dir "$COPY"
npm run eval:gate
echo "Copy: $COPY"
)
```

| Command | What to expect |
|---|---|
| `eval:age` | P1, P3 and P4 are OK; P2 is report only |
| `eval:about` | A1 to A6 and A9 to A17 are OK; A7 and A8 are report only |
| `eval:text` | X1 to X7 are OK |
| `eval:reasons` | the reason lines of every mood, no repeats: OK |
| `eval:golden` | Precision@5 on the main, relevance and mood sets; it reads `DATABASE_URL` |
| `eval:usability` | the typed requests |
| `eval:gate` | the blocking checks; it reads `DATABASE_URL` |
