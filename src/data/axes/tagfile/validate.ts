/**
 * `npm run tags:validate -- [--run data/plan-b/tagging] --dir <catalogue copy> [--second data/plan-b/second] [--report catalog/film-tags-report.txt]`
 * `npm run tags:validate -- [--run ...] --second-export data/plan-b/second`
 * `npm run tags:validate -- [--run ...] --sessions`
 * The plot-only retry (one retry):
 * `npm run tags:validate -- --retry data/plan-b/tagging-retry --second data/plan-b/second --second-export data/plan-b/second-retry`
 * `npm run tags:validate -- --retry data/plan-b/tagging-retry --second data/plan-b/second --second-retry data/plan-b/second-retry --check-inputs`
 * `npm run tags:validate -- --dir <catalogue copy> --second data/plan-b/second --retry data/plan-b/tagging-retry --second-retry data/plan-b/second-retry [--report ...]`
 * `npm run tags:validate -- --run data/plan-b/tagging-retry --delivery`
 * The films new to the catalogue (`untagged.ts`): the second tagger's input, and the anchors against their committed rows:
 * `npm run tags:validate -- --run data/fresh/tagging --second-export <new folder>`
 * `npm run tags:validate -- --merge-check [--run data/fresh/tagging] [--report <file>]`
 *
 * The validation of the tag run (pre-registered). Layer 1: the checker passed every accepted batch;
 * flags, the smoke-alarm table and the age-against-rating shares are listed. Layer 2: anchors tagged
 * again agree with their first tagging (within one level >= 95%, exact >= 70%). Layer 3: a second tagger
 * on 300 films agrees with the main tags (weighted kappa, within one, two or more per axis; Cohen's
 * kappa on `family`; almost no main `family` 1 among films the second tagger ages 13 or more). The
 * verdict line is `validation: GO` or `validation: NO-GO (<failed checks>)`.
 *
 * With the retry, the retry's row replaces the first run's row of every plot-only film and the second
 * tagger's retry line replaces its first-run line of every plot-only sample film; the strata stay those
 * of the first run. The retry is scored once: the command refuses while a retry batch or a second-tagger
 * line is missing, and the report starts with the SHA-256 of what it scores. The first run's layer 3 is
 * listed for the record, the verdict comes from the merged rows with the same thresholds, and a failing
 * merged layer 3 gets no second retry. `--check-inputs` compares, per plot-only sample film, the input
 * of the retry run with the second tagger's retry input.
 *
 * Delivery: an accepted batch has a complete read record when the journal holds a read line for every
 * part of the batch by the session that saved it, before that save (`delivery.ts`). The rule is
 * rating-free. A retry batch without that record is void: the retry is not scored while one is accepted.
 * `--delivery` lists the accepted batches of `--run` without the record (`void: <n> ...` or `void: none`).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { sql } from 'drizzle-orm';
import { isMain, runCli } from '../../../cli.ts';
import { openDb, type Db } from '../../../db/client.ts';
import { readFixture } from '../../../db/load-fixture.ts';
import { shuffle } from '../../../eval/prng.ts';
import { byQid } from '../../wikidata/queries.ts';
import { wordCount } from '../../wikipedia/text.ts';
import { parseTagFile, type TagRow } from '../tagfile.ts';
import { firstRows, listed, rowsText } from './assemble.ts';
import { AXES, parseLine, POOLED_BATCHES, type Axis, type TagLine } from './check.ts';
import { batchParts, unreadParts } from './delivery.ts';
import { DEFAULT_RUN, DEFAULT_UNTAGGED, readRetry, readRun, runPaths, type Run, type TagInput } from './export.ts';
import { matchListed, RUBRIC_FILE, rubricAnchors, SMOKE_ALARM } from './lists.ts';
import { readJournal, type JournalLine } from './next.ts';
import { acceptedRows } from './save.ts';

export const SEED_SECOND = 43;
export const SECOND_PER_STRATUM = 150;
export const SECOND_PART_SIZE = 100;
/** The retry's films carry the whole plot section, so a part holds fewer of them. */
export const SECOND_RETRY_PART_SIZE = 50;
/** Age-rating shares (Reading 5): within this many years, and more than this many years below. */
export const AGE_GAP = 4;

/** Pre-registered thresholds. */
export const THRESHOLDS = {
  anchorWithinOne: 0.95,
  anchorExact: 0.7,
  /** Per axis: weighted kappa, within one, and (tone, intensity) two or more at most. */
  axes: {
    t: { kappa: 0.6, withinOne: 0.9, twoOrMore: 0.05 },
    i: { kappa: 0.6, withinOne: 0.9, twoOrMore: 0.05 },
    p: { kappa: 0.5, withinOne: 0.85, twoOrMore: null },
    c: { kappa: 0.5, withinOne: 0.85, twoOrMore: null },
  } as Record<Axis, { kappa: number; withinOne: number; twoOrMore: number | null }>,
  familyKappa: 0.8,
  /** Among films the second tagger ages 13 or more, the share with main `family` 1 stays under this. */
  familyAtTeenAge: 0.01,
  /** The run-length rule: the mean batch-3 minus batch-1 shift of every axis stays within this. */
  sessionShift: 0.2,
  sessions: 10,
} as const;

/** Quadratic-weighted kappa of two ratings on 1-5: 1 - sum(w O) / sum(w E), w = (i - j)^2 / 16. */
export function weightedKappa(a: readonly number[], b: readonly number[]): number {
  const n = a.length;
  const O = Array.from({ length: 5 }, () => new Array<number>(5).fill(0));
  const ra = new Array<number>(5).fill(0);
  const rb = new Array<number>(5).fill(0);
  a.forEach((x, k) => {
    O[x - 1]![b[k]! - 1]! += 1 / n;
    ra[x - 1]! += 1 / n;
    rb[b[k]! - 1]! += 1 / n;
  });
  let wo = 0;
  let we = 0;
  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 5; j++) {
      const w = (i - j) ** 2 / 16;
      wo += w * O[i]![j]!;
      we += w * ra[i]! * rb[j]!;
    }
  }
  return wo === 0 ? 1 : 1 - wo / we;
}

/** Cohen's kappa of two 0/1 ratings: (p_o - p_e) / (1 - p_e). */
export function cohenKappa(a: readonly number[], b: readonly number[]): number {
  const n = a.length;
  const po = a.filter((x, k) => x === b[k]).length / n;
  const pa = a.filter((x) => x === 1).length / n;
  const pb = b.filter((x) => x === 1).length / n;
  const pe = pa * pb + (1 - pa) * (1 - pb);
  return pe === 1 ? 1 : (po - pe) / (1 - pe);
}

const share = (xs: readonly boolean[]) => xs.filter(Boolean).length / Math.max(xs.length, 1);
const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const p = (x: number) => `${(100 * x).toFixed(1)}%`;

/** Largest-remainder allocation of `total` places in proportion to the counts. */
export function allocate(counts: ReadonlyMap<string, number>, total: number): Map<string, number> {
  const sum = [...counts.values()].reduce((s, x) => s + x, 0);
  const exact = [...counts].map(([k, c]) => ({ k, q: (total * c) / sum }));
  const out = new Map(exact.map(({ k, q }) => [k, Math.floor(q)]));
  let left = total - [...out.values()].reduce((s, x) => s + x, 0);
  for (const { k } of [...exact].sort((x, y) => y.q - Math.floor(y.q) - (x.q - Math.floor(x.q)) || (x.k < y.k ? -1 : 1))) {
    if (left-- <= 0) break;
    out.set(k, out.get(k)! + 1);
  }
  return out;
}

const decadeOf = (year: number | null) => (year == null ? 'unknown' : `${Math.floor(year / 10) * 10}s`);

/** The second sample: 150 tagged films with main `known` 1 and 150 with `known` 0, decades in proportion inside each. */
export function drawSecondSample(candidates: ReadonlyArray<{ id: string; year: number | null; known: 0 | 1 }>, perStratum = SECOND_PER_STRATUM): string[] {
  const order = shuffle([...candidates].sort((a, b) => byQid(a.id, b.id)), SEED_SECOND);
  const out: string[] = [];
  for (const known of [1, 0] as const) {
    const stratum = order.filter((f) => f.known === known);
    const counts = new Map<string, number>();
    for (const f of stratum) counts.set(decadeOf(f.year), (counts.get(decadeOf(f.year)) ?? 0) + 1);
    const quota = allocate(counts, Math.min(perStratum, stratum.length));
    for (const f of stratum) {
      const d = decadeOf(f.year);
      if (quota.get(d)! > 0) {
        quota.set(d, quota.get(d)! - 1);
        out.push(f.id);
      }
    }
  }
  return out;
}

/** Films the second sample may hold: tagged, and not an anchor, a rubric anchor film or a smoke-alarm film. */
function secondCandidates(run: Run, first: ReadonlyMap<string, TagRow>) {
  const films = [...run.films.values()];
  const excluded = new Set([
    ...run.plan.batches.flatMap((b) => b.anchors),
    ...matchListed(films, SMOKE_ALARM),
    ...matchListed(films, rubricAnchors().map((a) => [a.title, a.year] as const)),
  ]);
  return films.filter((f) => first.has(f.id) && !excluded.has(f.id)).map((f) => ({ id: f.id, year: f.year, known: first.get(f.id)!.known }));
}

/** One film as the second tagger reads it. */
const secondBlock = (f: TagInput) =>
  `=== ${f.id}\nTitle: ${f.title} (${f.year ?? 'unknown'}), ${f.runtime ?? 'unknown'} min\nDirectors: ${f.directors.join(', ')}\nGenres: ${f.genres.join(', ')}\nText: ${f.text}`;

/** Writes the sample and the second tagger's part files (the rubric, then one block per film); returns the words of each part. */
export function writeSecondParts(out: string, sample: readonly string[], films: ReadonlyMap<string, TagInput>, partSize = SECOND_PART_SIZE): number[] {
  if (existsSync(out)) throw new Error(`${out} exists; the second sample is exported once`);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'sample.json'), JSON.stringify(sample, null, 1) + '\n');
  const rubric = readFileSync(RUBRIC_FILE, 'utf8');
  const words: number[] = [];
  for (let k = 0; k < sample.length; k += partSize) {
    const n = words.length + 1;
    const blocks = sample.slice(k, k + partSize).map((id) => secondBlock(films.get(id)!));
    const top = `Tag every film by the rubric. Write ${join(out, `part-${n}.out.txt`)} with one line per film in the input order. Read no other file.`;
    const text = `${top}\n\n${rubric}\n${blocks.join('\n\n')}\n`;
    writeFileSync(join(out, `part-${n}.txt`), text);
    words.push(wordCount(text));
  }
  return words;
}

/** Writes the second tagger's three input files and the sample. */
export function secondExport(run: Run, out: string): { films: number; parts: number } {
  const sample = shuffle(drawSecondSample(secondCandidates(run, firstRows(run))), SEED_SECOND);
  return { films: sample.length, parts: writeSecondParts(out, sample, run.films).length };
}

const readSample = (dir: string) => JSON.parse(readFileSync(join(dir, 'sample.json'), 'utf8')) as string[];

/** The sample films of the plot-only stratum (first-run `known` 0), in sample order. */
const plotOnlySample = (first: ReadonlyMap<string, TagRow>, secondDir: string) => readSample(secondDir).filter((id) => first.get(id)?.known === 0);

/** The plot-only sample films, in sample order; every one must be a film of the retry. */
function retrySample(first: ReadonlyMap<string, TagRow>, retry: Run, secondDir: string): string[] {
  const films = plotOnlySample(first, secondDir);
  const missing = films.filter((id) => !retry.films.has(id));
  if (missing.length > 0) throw new Error(`${missing.length} plot-only sample films are not in ${retry.dir} (${listed(missing)})`);
  return films;
}

/** The second tagger's input for the retry: every plot-only sample film, in sample order, with the retry's input, 50 to a part. */
export function secondRetryExport(run: Run, retry: Run, secondDir: string, out: string): { films: number; words: number[] } {
  const films = retrySample(firstRows(run), retry, secondDir);
  return { films: films.length, words: writeSecondParts(out, films, retry.films, SECOND_RETRY_PART_SIZE) };
}

/**
 * Per plot-only sample film, the SHA-256 of its retry input as the second tagger reads it against that of
 * its block in the second tagger's retry part files; returns the films whose hashes differ or whose block
 * is missing.
 */
export function checkRetryInputs(run: Run, retry: Run, secondDir: string, secondRetryDir: string): { films: number; differ: string[] } {
  const films = retrySample(firstRows(run), retry, secondDir);
  const parts: string[] = [];
  for (let n = 1; existsSync(join(secondRetryDir, `part-${n}.txt`)); n++) parts.push(readFileSync(join(secondRetryDir, `part-${n}.txt`), 'utf8'));
  // A block runs from its header to the blank line before the next block, or to the newline that ends its part.
  const written = (id: string) => {
    for (const part of parts) {
      const start = part.indexOf(`=== ${id}\n`);
      if (start === -1) continue;
      const end = part.indexOf('\n\n=== ', start);
      return part.slice(start, end === -1 ? part.length - 1 : end);
    }
    return null;
  };
  const differ = films.filter((id) => {
    const block = written(id);
    return block == null || sha256(block) !== sha256(secondBlock(retry.films.get(id)!));
  });
  return { films: films.length, differ };
}

export interface Check {
  name: string;
  value: string;
  ok: boolean | null;
}

export interface Agreement {
  pairs: number;
  /** `twoOrMoreFilms`: the count behind the `twoOrMore` share. */
  axes: Record<Axis, { kappa: number; exact: number; withinOne: number; twoOrMore: number; twoOrMoreFilms: number }>;
  familyKappa: number;
  familyAtTeenAge: number;
  teenAgeFilms: number;
  ageMad: number;
  moodOverlap: number;
}

/** Agreement of the main tags with the second tagger's lines. */
export function agreement(main: ReadonlyMap<string, TagLine | TagRow>, second: readonly TagLine[]): Agreement {
  const pairs = second.filter((s) => main.has(s.id)).map((s) => [main.get(s.id)!, s] as const);
  const axes = Object.fromEntries(
    AXES.map((a) => {
      const x = pairs.map(([m]) => m[a]);
      const y = pairs.map(([, s]) => s[a]);
      const d = x.map((v, k) => Math.abs(v - y[k]!));
      return [
        a,
        { kappa: weightedKappa(x, y), exact: share(d.map((v) => v === 0)), withinOne: share(d.map((v) => v <= 1)), twoOrMore: share(d.map((v) => v >= 2)), twoOrMoreFilms: d.filter((v) => v >= 2).length },
      ];
    }),
  ) as Agreement['axes'];
  const teen = pairs.filter(([, s]) => s.age >= 13);
  const moods = (r: { m: ReadonlyArray<readonly [string, number]> }) => new Set(r.m.map(([id]) => id));
  const overlap = pairs.map(([m, s]) => {
    const [a, b] = [moods(m), moods(s)];
    const union = new Set([...a, ...b]).size;
    return union === 0 ? 1 : [...a].filter((x) => b.has(x)).length / union;
  });
  return {
    pairs: pairs.length,
    axes,
    familyKappa: cohenKappa(
      pairs.map(([m]) => m.fam),
      pairs.map(([, s]) => s.fam),
    ),
    familyAtTeenAge: share(teen.map(([m]) => m.fam === 1)),
    teenAgeFilms: teen.length,
    ageMad: pairs.reduce((s, [m, x]) => s + Math.abs(m.age - x.age), 0) / Math.max(pairs.length, 1),
    moodOverlap: overlap.reduce((s, x) => s + x, 0) / Math.max(overlap.length, 1),
  };
}

/** The layer-3 checks of one agreement, `prefix` naming the sample or the stratum; `counts` adds the film count to the two-or-more shares. */
export function layer3Checks(g: Agreement, prefix = 'layer 3', counts = false): Check[] {
  const out: Check[] = [];
  for (const a of AXES) {
    const t = THRESHOLDS.axes[a];
    out.push({ name: `${prefix} ${a} kappa`, value: g.axes[a].kappa.toFixed(3), ok: g.axes[a].kappa >= t.kappa });
    out.push({ name: `${prefix} ${a} within one`, value: p(g.axes[a].withinOne), ok: g.axes[a].withinOne >= t.withinOne });
    const count = counts ? ` (${g.axes[a].twoOrMoreFilms} of ${g.pairs})` : '';
    if (t.twoOrMore != null) out.push({ name: `${prefix} ${a} two or more`, value: `${p(g.axes[a].twoOrMore)}${count}`, ok: g.axes[a].twoOrMore <= t.twoOrMore });
  }
  out.push({ name: `${prefix} family kappa`, value: g.familyKappa.toFixed(3), ok: g.familyKappa >= THRESHOLDS.familyKappa });
  out.push({ name: `${prefix} family 1 at second age 13+`, value: `${p(g.familyAtTeenAge)} of ${g.teenAgeFilms}`, ok: g.familyAtTeenAge < THRESHOLDS.familyAtTeenAge });
  return out;
}

/** The number of compared axis values and the shares within one level and exact, from their distances. */
export const distances = (d: readonly number[]) => ({ pairs: d.length, withinOne: share(d.map((x) => x <= 1)), exact: share(d.map((x) => x === 0)) });

/** The thresholds on anchors tagged again. */
export const anchorChecks = (a: ReturnType<typeof distances>, prefix: string): Check[] => [
  { name: `${prefix} anchors within one`, value: `${p(a.withinOne)} of ${a.pairs} pairs`, ok: a.pairs > 0 && a.withinOne >= THRESHOLDS.anchorWithinOne },
  { name: `${prefix} anchors exact`, value: p(a.exact), ok: a.pairs > 0 && a.exact >= THRESHOLDS.anchorExact },
];

/** Anchors tagged again against their first tagging (by batch number): every (repeat, axis) pair in the given batches. */
export function anchorAgreement(run: Run, batches: readonly number[] = run.plan.batches.map((b) => b.n)): ReturnType<typeof distances> {
  const reference = new Map<string, { n: number; row: TagRow }>();
  for (const b of run.plan.batches) for (const r of acceptedRows(run.dir, b.n) ?? []) if (b.anchors.includes(r.id) && !reference.has(r.id)) reference.set(r.id, { n: b.n, row: r });
  const d: number[] = [];
  for (const n of batches) {
    const anchors = run.plan.batches[n - 1]!.anchors;
    for (const r of acceptedRows(run.dir, n) ?? []) {
      const ref = reference.get(r.id);
      if (!anchors.includes(r.id) || !ref || ref.n === n) continue;
      for (const a of AXES) d.push(Math.abs(ref.row[a] - r[a]));
    }
  }
  return distances(d);
}

/** The run-length rule over the first sessions: anchor agreement on their batches and the batch-3 minus batch-1 shift. */
export function sessionsCheck(run: Run): string[] {
  const journal = readJournal(run.dir);
  const order: string[] = [];
  const passed = new Map<string, number[]>();
  for (const l of journal) {
    if (l.event === 'start' && l.session && !order.includes(l.session)) order.push(l.session);
    if (l.event === 'save' && l.result === 'PASS' && l.session) passed.set(l.session, [...(passed.get(l.session) ?? []), l.batch]);
    if (l.event === 'pooled' || l.event === 'reopen') for (const [s, ns] of passed) passed.set(s, ns.filter((n) => n !== l.batch));
  }
  const sessions = order.slice(0, THRESHOLDS.sessions).filter((s) => (passed.get(s) ?? []).length >= 3);
  const lines = [`sessions: ${order.length} started; ${sessions.length} of the first ${THRESHOLDS.sessions} saved 3 batches`];
  if (sessions.length < THRESHOLDS.sessions) return [...lines, `sessions: the rule needs ${THRESHOLDS.sessions} sessions with 3 accepted batches; 3 batches per session`];
  const anchors = anchorAgreement(run, sessions.flatMap((s) => passed.get(s)!));
  const own = (n: number) => (acceptedRows(run.dir, n) ?? []).filter((r) => !run.plan.batches[n - 1]!.anchors.includes(r.id));
  const mean = (rows: TagRow[], a: Axis) => rows.reduce((s, r) => s + r[a], 0) / Math.max(rows.length, 1);
  const shift = Object.fromEntries(AXES.map((a) => [a, sessions.reduce((s, x) => s + mean(own(passed.get(x)![2]!), a) - mean(own(passed.get(x)![0]!), a), 0) / sessions.length])) as Record<Axis, number>;
  const ok = anchors.withinOne >= THRESHOLDS.anchorWithinOne && anchors.exact >= THRESHOLDS.anchorExact && AXES.every((a) => Math.abs(shift[a]) <= THRESHOLDS.sessionShift);
  return [
    ...lines,
    `sessions: anchors within one ${p(anchors.withinOne)}, exact ${p(anchors.exact)} (${anchors.pairs} pairs)`,
    `sessions: batch 3 minus batch 1 means ${AXES.map((a) => `${a} ${shift[a] >= 0 ? '+' : ''}${shift[a].toFixed(2)}`).join(', ')}`,
    `sessions: 6 batches per session ${ok ? 'allowed' : 'not allowed'}`,
  ];
}

/** Reads the second tagger's output files of the exported sample. */
export function readSecond(dir: string, partSize = SECOND_PART_SIZE): TagLine[] {
  const sample = readSample(dir);
  const out: TagLine[] = [];
  for (let n = 1; (n - 1) * partSize < sample.length; n++) {
    const file = join(dir, `part-${n}.out.txt`);
    if (!existsSync(file)) throw new Error(`no ${file}`);
    const ids = sample.slice((n - 1) * partSize, n * partSize);
    const lines = readFileSync(file, 'utf8')
      .split('\n')
      .filter((l) => l.trim() !== '')
      .map((l, k) => {
        try {
          return parseLine(l);
        } catch (err) {
          throw new Error(`${file}:${k + 1}: ${(err as Error).message}`);
        }
      });
    if (lines.map((l) => l.id).join() !== ids.join()) throw new Error(`${file}: the lines do not match the ${ids.length} films of the part in order`);
    out.push(...lines);
  }
  return out;
}

/** GO when every check passed; NO-GO names the failed and the missing checks. */
export function verdict(checks: readonly Check[]): string {
  const failed = checks.filter((c) => c.ok !== true).map((c) => (c.ok === null ? `${c.name} missing` : c.name));
  return failed.length === 0 ? 'validation: GO' : `validation: NO-GO (${failed.join('; ')})`;
}

export const checkLine = (c: Check) => `${c.name}: ${c.value} ${c.ok === true ? 'OK' : c.ok === false ? 'FAIL' : 'MISSING'}`;

/** Layer 1 of one run folder: every batch accepted and every film with a row; saves, checker versions and flags. */
export function layer1(run: Run, rows: ReadonlyMap<string, TagRow>, films: Iterable<string>, prefix: string): { checks: Check[]; lines: string[] } {
  const acceptedBatches = run.plan.batches.filter((b) => acceptedRows(run.dir, b.n) != null).map((b) => b.n);
  const journal = readJournal(run.dir);
  const saves = journal.filter((l) => l.event === 'save');
  const reopens = journal.filter((l) => l.event === 'pooled' || l.event === 'reopen' || l.event === 'release').length;
  const missing = [...new Set(films)].filter((id) => !rows.has(id)).length;
  const checks: Check[] = [
    { name: `${prefix} accepted batches`, value: `${acceptedBatches.length} of ${run.plan.batches.length}`, ok: acceptedBatches.length === run.plan.batches.length },
    { name: `${prefix} films without a row`, value: String(missing), ok: missing === 0 },
  ];
  // A batch's flags and checker version are those of its last save or recheck, unless it was reopened since.
  const last = new Map(journal.filter((l) => l.event !== 'start' && l.event !== 'read').map((l) => [l.batch, l]));
  const flags = [...last.values()].flatMap((l) => (l.result === 'PASS' ? (l.flags ?? []) : []));
  const byVersion = (ls: JournalLine[]) => {
    const n = new Map<number, number>();
    for (const l of ls) n.set(l.checker ?? 1, (n.get(l.checker ?? 1) ?? 0) + 1);
    return [...n].sort((a, b) => a[0] - b[0]).map(([v, k]) => `version ${v} ${k}`).join(', ');
  };
  const lines = [
    `${prefix}: saves ${saves.length}, rejected ${saves.filter((l) => l.result === 'REJECT').length}; reopened or released ${reopens}; tagged films ${rows.size}`,
    `${prefix} checker: journal lines ${byVersion(journal)}; accepted batches last checked by ${byVersion(acceptedBatches.map((n) => last.get(n)!))}`,
    `${prefix} flags: ${flags.length}`,
    ...flags.map((f) => `  flag ${f}`),
  ];
  return { checks, lines };
}

/** Layer 3 on one set of main rows; when a check fails, whether each stratum (`known` as given) passes on its own. */
function layer3(main: ReadonlyMap<string, TagRow>, second: readonly TagLine[], known: ReadonlyMap<string, 0 | 1>, prefix = 'layer 3', counts = false) {
  const g = agreement(main, second);
  const checks = layer3Checks(g, prefix, counts);
  const report = `${prefix} report only: exact ${AXES.map((a) => `${a} ${p(g.axes[a].exact)}`).join(', ')}; min_age mean absolute difference ${g.ageMad.toFixed(2)}; mood overlap ${g.moodOverlap.toFixed(2)}`;
  if (checks.every((c) => c.ok)) return { checks, report, strata: null, applies: false };
  const passes = (k: 0 | 1) => layer3Checks(agreement(main, second.filter((s) => known.get(s.id) === k)), `known ${k}`).every((c) => c.ok);
  const [k1, k0] = [passes(1), passes(0)];
  return { checks, report, strata: `${prefix} strata: known 1 ${k1 ? 'passes' : 'fails'}, known 0 ${k0 ? 'passes' : 'fails'}`, applies: k1 && !k0 };
}

/** Statistics rejects of a run by rule; a batch the pooled drift check reopened counts as an R3 reject. */
function statisticsRejects(run: Run): string {
  const journal = readJournal(run.dir);
  const rejected = journal.filter((l) => l.event === 'save' && l.result === 'REJECT');
  const by = (rule: string) => rejected.filter((l) => l.reasons?.some((r) => r.startsWith(rule))).length;
  const pooled = journal.filter((l) => l.event === 'pooled').length;
  return `R3 drift ${by('R3') + pooled} (${pooled} by the pooled check of batches 1-${POOLED_BATCHES}), R4 laziness ${by('R4')}`;
}

/** Accepted batches without a complete read record: a read line for every part, by the session that saved the batch, before that save. */
export function voidBatches(run: Run): number[] {
  const journal = readJournal(run.dir);
  return run.plan.batches
    .map((b) => b.n)
    .filter((n) => {
      if (!existsSync(runPaths(run.dir).tags(n))) return false;
      const at = journal.findLastIndex((l) => l.event === 'save' && l.batch === n && l.result === 'PASS');
      const session = journal[at]?.session;
      return session == null || unreadParts(journal.slice(0, at), n, session, batchParts(run, n).length).length > 0;
    });
}

/**
 * The retry is scored once, after both outputs are complete: refuses while an accepted retry batch is
 * void (`unproven`: no complete read record), a retry batch has no accepted output, or the second
 * tagger's retry lines miss a plot-only sample film. Returns those lines and the report header: the
 * SHA-256 of the retry rows (each film's first accepted retry row, as the tag file holds them) and of
 * each second-tagger output file.
 */
function freezeRetry(retry: Run, rows: ReadonlyMap<string, TagRow>, sample: readonly string[], secondRetry: string, unproven: readonly number[]): { header: string[]; second: TagLine[] } {
  if (unproven.length > 0) {
    throw new Error(`${unproven.length} of ${retry.plan.batches.length} retry batches are accepted without a complete read record (${unproven.join(' ')}); they are void and are tagged again before the retry is scored`);
  }
  const open = retry.plan.batches.filter((b) => acceptedRows(retry.dir, b.n) == null).map((b) => b.n);
  if (open.length > 0) throw new Error(`${open.length} of ${retry.plan.batches.length} retry batches have no accepted output (${listed(open)}); the retry is scored once, after every batch is accepted`);
  const second = readSecond(secondRetry, SECOND_RETRY_PART_SIZE);
  if (second.map((l) => l.id).join() !== sample.join()) throw new Error(`${secondRetry} must hold the ${sample.length} plot-only sample films, in sample order`);
  const outputs = Array.from({ length: Math.ceil(sample.length / SECOND_RETRY_PART_SIZE) }, (_, k) => `part-${k + 1}.out.txt`);
  return {
    header: [
      `retry freeze: retry rows sha256 ${sha256(rowsText(rows.values()))} (${rows.size} films, ${retry.plan.batches.length} batches accepted)`,
      ...outputs.map((f) => `retry freeze: second tagger ${f} sha256 ${sha256(readFileSync(join(secondRetry, f)))}`),
    ],
    second,
  };
}

export interface ValidateOptions {
  /** The catalogue copy, for the smoke-alarm table. */
  db: Db;
  /** The second tagger's folder of the first run. */
  second?: string;
  /** The plot-only retry folder; needs `second` and the second tagger's retry folder. */
  retry?: Run;
  secondRetry?: string;
}

export async function validateRun(run: Run, opts: ValidateOptions): Promise<string[]> {
  const { retry } = opts;
  if (retry && !(opts.second && opts.secondRetry)) throw new Error('--retry needs --second and --second-retry: the retry is scored once, after both outputs are complete');
  if (opts.secondRetry && !retry) throw new Error('--second-retry needs --retry');
  const first = firstRows(run);
  const lines: string[] = [];
  const checks: Check[] = [];
  const add = (part: { checks: Check[]; lines: string[] }) => {
    checks.push(...part.checks);
    lines.push(...part.lines);
  };

  const sample = retry ? retrySample(first, retry, opts.second!) : [];
  const retried = retry ? firstRows(retry) : new Map<string, TagRow>();
  const unproven = retry ? voidBatches(retry) : [];
  const frozen = retry ? freezeRetry(retry, retried, sample, opts.secondRetry!, unproven) : null;
  if (frozen) lines.push(...frozen.header);
  // The retry's row replaces the first run's row of every film it tagged again.
  const rows = new Map([...first, ...retried]);
  // Retry films whose input is their first-run input: no plot section, or a plot of 250 words or fewer.
  const identical = new Set([...(retry?.films.values() ?? [])].filter((f) => f.text === run.films.get(f.id)?.text).map((f) => f.id));

  // Layer 1.
  add(layer1(run, first, [...run.films.keys(), ...readFixture().map((f) => f.id)], 'layer 1'));
  const rated = [...rows.values()].filter((r) => run.facts[r.id]?.rating != null);
  const gap = (r: TagRow) => r.age - run.facts[r.id]!.rating!;
  lines.push(`layer 1 ages: rated films ${rated.length}; within ${AGE_GAP} years of the rating age ${p(share(rated.map((r) => Math.abs(gap(r)) <= AGE_GAP)))}; more than ${AGE_GAP} years below ${p(share(rated.map((r) => gap(r) < -AGE_GAP)))}`);
  const stored = await opts.db.execute<{ id: string; title: string; year: number | null; tone: number | null; pace: number | null; intensity: number | null; complexity: number | null }>(
    sql`select f.id, f.title, f.year, m.tone, m.pace, m.intensity, m.complexity from film f left join film_mood m on m.film_id = f.id`,
  );
  const smoke = matchListed(stored.rows, SMOKE_ALARM);
  lines.push(`layer 1 smoke-alarm films: ${smoke.size} of ${SMOKE_ALARM.length} in the catalogue (stored t p i c -> tags t p i c, family, age, known)`);
  for (const r of stored.rows.filter((x) => smoke.has(x.id)).sort((a, b) => byQid(a.id, b.id))) {
    const t = rows.get(r.id);
    lines.push(`  smoke ${r.id} ${r.year ?? ''}: ${r.tone} ${r.pace} ${r.intensity} ${r.complexity} -> ${t ? `${t.t} ${t.p} ${t.i} ${t.c}, ${t.fam}, ${t.age}, ${t.known}` : 'no row'}`);
  }
  if (retry) {
    add(layer1(retry, retried, retry.films.keys(), 'layer 1 retry'));
    const unknown = [...first.values()].filter((r) => r.known === 0).length;
    lines.push(`layer 1 retry films: ${retry.films.size} of ${unknown} plot-only films tagged again; ${retry.films.size - identical.size} with the whole plot section, ${identical.size} with their first-run input`);
    lines.push(`layer 1 retry statistics rejects: ${statisticsRejects(retry)}`);
    const accepted = retry.plan.batches.length;
    lines.push(`layer 1 retry delivery: ${accepted - unproven.length} of ${accepted} accepted batches have a complete read record`);
  }

  // Layer 2.
  checks.push(...anchorChecks(anchorAgreement(run), 'layer 2'));
  if (retry) {
    const a = anchorAgreement(retry);
    lines.push(`layer 2 retry anchors (report only): within one ${p(a.withinOne)} of ${a.pairs} pairs, exact ${p(a.exact)}`);
  }

  // Layer 3. A film's stratum is its first-run `known`, with or without the retry.
  if (opts.second) {
    const known = new Map([...first].map(([id, r]) => [id, r.known]));
    const second = readSecond(opts.second);
    if (frozen) {
      const firstRun = layer3(first, second, known, 'first run layer 3', true);
      lines.push(firstRun.report, ...(firstRun.strata ? [firstRun.strata] : []), ...firstRun.checks.map(checkLine));
      const again = new Map(frozen.second.map((l) => [l.id, l]));
      const l3 = layer3(
        rows,
        second.map((l) => again.get(l.id) ?? l),
        known,
        'layer 3',
        true,
      );
      checks.push(...l3.checks);
      lines.push(l3.report);
      if (l3.strata) lines.push(`${l3.strata}; plot-only retry already used (one retry)`);
      // Report only: the identical-input sample films held on their first-run rows and second-tagger lines.
      const held = new Set(sample.filter((id) => identical.has(id)));
      const heldRows = new Map([...rows].map(([id, r]) => [id, held.has(id) ? first.get(id)! : r]));
      const heldLines = second.map((l) => (held.has(l.id) ? l : (again.get(l.id) ?? l)));
      const failed = layer3Checks(agreement(heldRows, heldLines), 'layer 3', true).filter((c) => !c.ok);
      lines.push(
        `layer 3 sensitivity (report only, the ${held.size} identical-input sample films on their first-run rows and lines): ${failed.length === 0 ? 'passes' : `fails ${failed.map((c) => `${c.name.replace('layer 3 ', '')} ${c.value}`).join('; ')}`}`,
      );
    } else {
      const l3 = layer3(rows, second, known);
      checks.push(...l3.checks);
      lines.push(l3.report);
      if (l3.strata) lines.push(`${l3.strata}; plot-only retry ${l3.applies ? 'applies' : 'does not apply'}`);
    }
  } else {
    checks.push({ name: 'layer 3', value: 'not run', ok: null });
  }
  for (const c of checks) lines.push(checkLine(c));
  lines.push(verdict(checks));
  return lines;
}

async function main() {
  const { values } = parseArgs({
    options: {
      run: { type: 'string' },
      'merge-check': { type: 'boolean', default: false },
      dir: { type: 'string' },
      second: { type: 'string' },
      'second-export': { type: 'string' },
      sessions: { type: 'boolean', default: false },
      report: { type: 'string' },
      retry: { type: 'string' },
      'second-retry': { type: 'string' },
      'check-inputs': { type: 'boolean', default: false },
      delivery: { type: 'boolean', default: false },
    },
  });
  const print = (lines: readonly string[]) => {
    for (const l of lines) console.log(l);
    if (values.report) writeFileSync(values.report, lines.join('\n') + '\n');
  };
  if (values['merge-check']) {
    // Loaded here: `untagged.ts` uses the checks of this module.
    const { committedText, mergeCheck, readUntagged } = await import('./untagged.ts');
    print(mergeCheck(readUntagged(values.run ?? DEFAULT_UNTAGGED), parseTagFile(committedText())));
    return;
  }
  const run = readRun(values.run ?? DEFAULT_RUN);
  if (values.delivery) {
    const v = voidBatches(run);
    console.log(`void: ${v.length > 0 ? v.join(' ') : 'none'}`);
    return;
  }
  const retry = values.retry ? readRetry(values.retry) : undefined;
  const out = values['second-export'];
  if (out && retry) {
    if (!values.second) throw new Error('usage: tags:validate -- --retry <retry folder> --second <second tagger folder> --second-export <new folder>');
    const r = secondRetryExport(run, retry, values.second, out);
    console.log(`tags:validate: ${r.films} plot-only sample films in ${r.words.length} parts (${r.words.join(', ')} words) in ${out}`);
    return;
  }
  if (values['check-inputs']) {
    if (!(retry && values.second && values['second-retry'])) throw new Error('usage: tags:validate -- --retry <retry folder> --second <second tagger folder> --second-retry <second tagger retry folder> --check-inputs');
    const r = checkRetryInputs(run, retry, values.second, values['second-retry']);
    if (r.differ.length === 0) console.log(`retry inputs: ${r.films} of ${r.films} identical OK`);
    else {
      console.log(`retry inputs: ${r.films - r.differ.length} of ${r.films} identical; differ: ${r.differ.join(' ')}`);
      process.exitCode = 1;
    }
    return;
  }
  if (out) {
    const r = run.plan.untagged ? (await import('./untagged.ts')).secondUntaggedExport(run, out) : secondExport(run, out);
    console.log(`tags:validate: ${r.films} films in ${r.parts} parts in ${out}`);
    return;
  }
  if (values.sessions) {
    for (const l of sessionsCheck(run)) console.log(l);
    return;
  }
  if (!values.dir) throw new Error('usage: tags:validate -- --dir <catalogue copy> [--second <folder>] [--retry <folder> --second-retry <folder>] [--report <file>]');
  const { db, close } = await openDb(`pglite:${values.dir}`);
  let lines: string[];
  try {
    lines = await validateRun(run, { db, second: values.second, retry, secondRetry: values['second-retry'] });
  } finally {
    await close();
  }
  print(lines);
}

if (isMain(import.meta.url)) runCli(main);
