/**
 * `npm run tags:validate -- [--run data/plan-b/tagging] --dir <catalogue copy> [--second data/plan-b/second] [--report catalog/film-tags-report.txt]`
 * `npm run tags:validate -- [--run ...] --second-export data/plan-b/second`
 * `npm run tags:validate -- [--run ...] --sessions`
 *
 * The validation of the tag run (pre-registered). Layer 1: the checker passed every accepted batch;
 * flags, the smoke-alarm table and the age-against-rating shares are listed. Layer 2: anchors tagged
 * again agree with their first tagging (within one level >= 95%, exact >= 70%). Layer 3: a second tagger
 * on 300 films agrees with the main tags (weighted kappa, within one, two or more per axis; Cohen's
 * kappa on `family`; almost no main `family` 1 among films the second tagger ages 13 or more). The
 * verdict line is `validation: GO` or `validation: NO-GO (<failed checks>)`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { sql } from 'drizzle-orm';
import { isMain, runCli } from '../../../cli.ts';
import { openDb } from '../../../db/client.ts';
import { readFixture } from '../../../db/load-fixture.ts';
import { shuffle } from '../../../eval/prng.ts';
import { byQid } from '../../wikidata/queries.ts';
import type { TagRow } from '../tagfile.ts';
import { firstRows } from './assemble.ts';
import { AXES, parseLine, type Axis, type TagLine } from './check.ts';
import { DEFAULT_RUN, readRun, type Run } from './export.ts';
import { matchListed, RUBRIC_FILE, rubricAnchors, SMOKE_ALARM } from './lists.ts';
import { readJournal, type JournalLine } from './next.ts';
import { acceptedRows } from './save.ts';

export const SEED_SECOND = 43;
export const SECOND_PER_STRATUM = 150;
export const SECOND_PART_SIZE = 100;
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

/** Writes the second tagger's three input files and the sample. */
export function secondExport(run: Run, out: string): { films: number; parts: number } {
  if (existsSync(out)) throw new Error(`${out} exists; the second sample is exported once`);
  const first = firstRows(run);
  const sample = shuffle(drawSecondSample(secondCandidates(run, first)), SEED_SECOND);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'sample.json'), JSON.stringify(sample, null, 1) + '\n');
  const rubric = readFileSync(RUBRIC_FILE, 'utf8');
  let parts = 0;
  for (let k = 0; k < sample.length; k += SECOND_PART_SIZE) {
    const n = ++parts;
    const blocks = sample.slice(k, k + SECOND_PART_SIZE).map((id) => {
      const f = run.films.get(id)!;
      return `=== ${id}\nTitle: ${f.title} (${f.year ?? 'unknown'}), ${f.runtime ?? 'unknown'} min\nDirectors: ${f.directors.join(', ')}\nGenres: ${f.genres.join(', ')}\nText: ${f.text}`;
    });
    const top = `Tag every film by the rubric. Write ${join(out, `part-${n}.out.txt`)} with one line per film in the input order. Read no other file.`;
    writeFileSync(join(out, `part-${n}.txt`), `${top}\n\n${rubric}\n${blocks.join('\n\n')}\n`);
  }
  return { films: sample.length, parts };
}

export interface Check {
  name: string;
  value: string;
  ok: boolean | null;
}

export interface Agreement {
  pairs: number;
  axes: Record<Axis, { kappa: number; exact: number; withinOne: number; twoOrMore: number }>;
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
      return [a, { kappa: weightedKappa(x, y), exact: share(d.map((v) => v === 0)), withinOne: share(d.map((v) => v <= 1)), twoOrMore: share(d.map((v) => v >= 2)) }];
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

/** The layer-3 checks of one agreement, `prefix` naming the sample or the stratum. */
export function layer3Checks(g: Agreement, prefix = 'layer 3'): Check[] {
  const out: Check[] = [];
  for (const a of AXES) {
    const t = THRESHOLDS.axes[a];
    out.push({ name: `${prefix} ${a} kappa`, value: g.axes[a].kappa.toFixed(3), ok: g.axes[a].kappa >= t.kappa });
    out.push({ name: `${prefix} ${a} within one`, value: p(g.axes[a].withinOne), ok: g.axes[a].withinOne >= t.withinOne });
    if (t.twoOrMore != null) out.push({ name: `${prefix} ${a} two or more`, value: p(g.axes[a].twoOrMore), ok: g.axes[a].twoOrMore <= t.twoOrMore });
  }
  out.push({ name: `${prefix} family kappa`, value: g.familyKappa.toFixed(3), ok: g.familyKappa >= THRESHOLDS.familyKappa });
  out.push({ name: `${prefix} family 1 at second age 13+`, value: `${p(g.familyAtTeenAge)} of ${g.teenAgeFilms}`, ok: g.familyAtTeenAge < THRESHOLDS.familyAtTeenAge });
  return out;
}

/** Anchors tagged again against their first tagging (by batch number): every (repeat, axis) pair in the given batches. */
export function anchorAgreement(run: Run, batches: readonly number[] = run.plan.batches.map((b) => b.n)): { pairs: number; withinOne: number; exact: number } {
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
  return { pairs: d.length, withinOne: share(d.map((x) => x <= 1)), exact: share(d.map((x) => x === 0)) };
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
export function readSecond(dir: string): TagLine[] {
  const sample = JSON.parse(readFileSync(join(dir, 'sample.json'), 'utf8')) as string[];
  const out: TagLine[] = [];
  for (let n = 1; (n - 1) * SECOND_PART_SIZE < sample.length; n++) {
    const file = join(dir, `part-${n}.out.txt`);
    if (!existsSync(file)) throw new Error(`no ${file}`);
    const ids = sample.slice((n - 1) * SECOND_PART_SIZE, n * SECOND_PART_SIZE);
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

export async function validateRun(run: Run, opts: { catalogue: string; second?: string }): Promise<string[]> {
  const first = firstRows(run);
  const lines: string[] = [];
  const checks: Check[] = [];

  // Layer 1.
  const acceptedBatches = run.plan.batches.filter((b) => acceptedRows(run.dir, b.n) != null).map((b) => b.n);
  const accepted = acceptedBatches.length;
  const journal = readJournal(run.dir);
  const saves = journal.filter((l) => l.event === 'save');
  const reopens = journal.filter((l) => l.event === 'pooled' || l.event === 'reopen' || l.event === 'release').length;
  checks.push({ name: 'layer 1 accepted batches', value: `${accepted} of ${run.plan.batches.length}`, ok: accepted === run.plan.batches.length });
  const missing = [...new Set([...run.films.keys(), ...readFixture().map((f) => f.id)])].filter((id) => !first.has(id)).length;
  checks.push({ name: 'layer 1 films without a row', value: String(missing), ok: missing === 0 });
  lines.push(`layer 1: saves ${saves.length}, rejected ${saves.filter((l) => l.result === 'REJECT').length}; reopened or released ${reopens}; tagged films ${first.size}`);
  // A batch's flags and checker version are those of its last save or recheck, unless it was reopened since.
  const last = new Map(journal.filter((l) => l.event !== 'start').map((l) => [l.batch, l]));
  const flags = [...last.values()].flatMap((l) => (l.result === 'PASS' ? (l.flags ?? []) : []));
  const byVersion = (ls: JournalLine[]) => {
    const n = new Map<number, number>();
    for (const l of ls) n.set(l.checker ?? 1, (n.get(l.checker ?? 1) ?? 0) + 1);
    return [...n].sort((a, b) => a[0] - b[0]).map(([v, k]) => `version ${v} ${k}`).join(', ');
  };
  lines.push(`layer 1 checker: journal lines ${byVersion(journal)}; accepted batches last checked by ${byVersion(acceptedBatches.map((n) => last.get(n)!))}`);
  lines.push(`layer 1 flags: ${flags.length}`);
  for (const f of flags) lines.push(`  flag ${f}`);
  const rated = [...first.values()].filter((r) => run.facts[r.id]?.rating != null);
  const gap = (r: TagRow) => r.age - run.facts[r.id]!.rating!;
  lines.push(`layer 1 ages: rated films ${rated.length}; within ${AGE_GAP} years of the rating age ${p(share(rated.map((r) => Math.abs(gap(r)) <= AGE_GAP)))}; more than ${AGE_GAP} years below ${p(share(rated.map((r) => gap(r) < -AGE_GAP)))}`);
  const { db, close } = await openDb(`pglite:${opts.catalogue}`);
  try {
    const stored = await db.execute<{ id: string; title: string; year: number | null; tone: number | null; pace: number | null; intensity: number | null; complexity: number | null }>(
      sql`select f.id, f.title, f.year, m.tone, m.pace, m.intensity, m.complexity from film f left join film_mood m on m.film_id = f.id`,
    );
    const smoke = matchListed(stored.rows, SMOKE_ALARM);
    lines.push(`layer 1 smoke-alarm films: ${smoke.size} of ${SMOKE_ALARM.length} in the catalogue (stored t p i c -> tags t p i c, family, age, known)`);
    for (const r of stored.rows.filter((x) => smoke.has(x.id)).sort((a, b) => byQid(a.id, b.id))) {
      const t = first.get(r.id);
      lines.push(`  smoke ${r.id} ${r.year ?? ''}: ${r.tone} ${r.pace} ${r.intensity} ${r.complexity} -> ${t ? `${t.t} ${t.p} ${t.i} ${t.c}, ${t.fam}, ${t.age}, ${t.known}` : 'no row'}`);
    }
  } finally {
    await close();
  }

  // Layer 2.
  const anchors = anchorAgreement(run);
  checks.push({ name: 'layer 2 anchors within one', value: `${p(anchors.withinOne)} of ${anchors.pairs} pairs`, ok: anchors.pairs > 0 && anchors.withinOne >= THRESHOLDS.anchorWithinOne });
  checks.push({ name: 'layer 2 anchors exact', value: p(anchors.exact), ok: anchors.pairs > 0 && anchors.exact >= THRESHOLDS.anchorExact });

  // Layer 3.
  if (opts.second) {
    const second = readSecond(opts.second);
    const g = agreement(first, second);
    const layer3 = layer3Checks(g);
    checks.push(...layer3);
    lines.push(`layer 3 report only: exact ${AXES.map((a) => `${a} ${p(g.axes[a].exact)}`).join(', ')}; min_age mean absolute difference ${g.ageMad.toFixed(2)}; mood overlap ${g.moodOverlap.toFixed(2)}`);
    if (layer3.some((c) => !c.ok)) {
      const stratum = (known: 0 | 1) => layer3Checks(agreement(first, second.filter((s) => first.get(s.id)?.known === known)), `known ${known}`);
      const [k1, k0] = [stratum(1), stratum(0)];
      const retry = k1.every((c) => c.ok) && k0.some((c) => !c.ok);
      lines.push(`layer 3 strata: known 1 ${k1.every((c) => c.ok) ? 'passes' : 'fails'}, known 0 ${k0.every((c) => c.ok) ? 'passes' : 'fails'}; plot-only retry ${retry ? 'applies' : 'does not apply'}`);
    }
  } else {
    checks.push({ name: 'layer 3', value: 'not run', ok: null });
  }
  for (const c of checks) lines.push(`${c.name}: ${c.value} ${c.ok === true ? 'OK' : c.ok === false ? 'FAIL' : 'MISSING'}`);
  lines.push(verdict(checks));
  return lines;
}

async function main() {
  const { values } = parseArgs({
    options: {
      run: { type: 'string', default: DEFAULT_RUN },
      dir: { type: 'string' },
      second: { type: 'string' },
      'second-export': { type: 'string' },
      sessions: { type: 'boolean', default: false },
      report: { type: 'string' },
    },
  });
  const run = readRun(values.run);
  if (values['second-export']) {
    const r = secondExport(run, values['second-export']);
    console.log(`tags:validate: ${r.films} films in ${r.parts} parts in ${values['second-export']}`);
    return;
  }
  if (values.sessions) {
    for (const l of sessionsCheck(run)) console.log(l);
    return;
  }
  if (!values.dir) throw new Error('usage: tags:validate -- --dir <catalogue copy> [--second <folder>] [--report <file>]');
  const lines = await validateRun(run, { catalogue: values.dir, second: values.second });
  for (const l of lines) console.log(l);
  if (values.report) writeFileSync(values.report, lines.join('\n') + '\n');
}

if (isMain(import.meta.url)) runCli(main);
