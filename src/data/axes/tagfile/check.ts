/**
 * Layer 1 of the tag validation: the compact-line parser and the checker every batch passes before
 * it is accepted (checker version 2). It rejects only on structure (R1 schema, R2 coverage) and on
 * rating-free batch statistics (R3 drift of the axis means, R4 lazy tagging). No rule steers a field's
 * content: the comparison of tagged ages with hidden ratings (R5) is a report, written as flags. Flags go
 * to the journal and never reject.
 */
import { MOOD_IDS } from '../../../engine/moods.ts';

/** Written on every journal line; lines without it come from version 1 (R5 rejected, moods out of order rejected). */
export const CHECKER_VERSION = 2;

export const AXES = ['t', 'p', 'i', 'c'] as const;
export type Axis = (typeof AXES)[number];
const AXIS_NAMES: Record<Axis, string> = { t: 'tone', p: 'pace', i: 'intensity', c: 'complexity' };

/** One parsed line: the four axes, known, family, the minimum age and up to three moods. */
export interface TagLine {
  id: string;
  t: number;
  p: number;
  i: number;
  c: number;
  known: 0 | 1;
  fam: 0 | 1;
  age: number;
  m: Array<[string, number]>;
}

/** Hidden facts of a film for the checker: the age of its rating (G 0, PG 8, ...) and its genre buckets. */
export interface CheckFacts {
  rating: number | null;
  genres: string[];
}

/** R3: the largest allowed distance of a batch's axis mean from the reference mean. */
export const DRIFT_MAX = 0.6;
/** R3: batches up to this one are checked together, against their pooled mean, once all of them are in. */
export const POOLED_BATCHES = 10;
/** R4: the most common level of an axis may cover at most this share of the batch. */
export const LAZY_MAX_SHARE = 0.7;
export const LAZY_MIN_LEVELS = 3;
/** R5 report: three or more films aged more than this many years below their rating age give a flag. */
export const RATING_GAP = 4;
export const RATING_GAP_FILMS = 3;

const MOOD_ORDER = new Map<string, number>(MOOD_IDS.map((id, k) => [id, k]));

/** Moods best first: by fit, ties in the order of the mood list. */
export const sortMoods = (m: ReadonlyArray<[string, number]>) => m.toSorted((a, b) => b[1] - a[1] || MOOD_ORDER.get(a[0])! - MOOD_ORDER.get(b[0])!);

/**
 * Parses one compact line (`Q1 3243 1 0 16 dark_gritty:0.90 tense:0.80`); throws with the reason.
 * Moods are put best first (by fit, ties in the order of the mood list); `reordered` tells when their
 * fits were written out of order.
 */
export function parseLine(line: string): TagLine & { reordered: boolean } {
  const tokens = line.trim().split(/\s+/);
  const [id, axes, known, fam, age, ...moods] = tokens;
  if (!id || !/^Q\d+$/.test(id)) throw new Error(`"${id ?? ''}" is not a film id`);
  if (!axes || !/^[1-5]{4}$/.test(axes)) throw new Error(`axes "${axes ?? ''}" are not four digits 1-5`);
  if (known !== '0' && known !== '1') throw new Error(`known "${known ?? ''}" is not 0 or 1`);
  if (fam !== '0' && fam !== '1') throw new Error(`family "${fam ?? ''}" is not 0 or 1`);
  if (!age || !/^\d{1,2}$/.test(age) || Number(age) > 18) throw new Error(`min_age "${age ?? ''}" is not a whole number 0-18`);
  if (moods.length > 3) throw new Error(`${moods.length} moods, at most 3`);
  const m = moods.map((token): [string, number] => {
    const match = /^([a-z_]+):(\d\.\d{2})$/.exec(token);
    if (!match) throw new Error(`mood "${token}" is not <mood>:<fit with two decimals>`);
    const fit = Number(match[2]);
    if (!MOOD_ORDER.has(match[1]!)) throw new Error(`"${match[1]}" is not a mood id`);
    if (fit < 0.6 || fit > 1) throw new Error(`fit ${match[2]} is outside 0.60-1.00`);
    return [match[1]!, fit];
  });
  if (new Set(m.map(([mood]) => mood)).size !== m.length) throw new Error('a mood appears twice');
  const sorted = sortMoods(m);
  const [t, p, i, c] = [...axes].map(Number) as [number, number, number, number];
  const reordered = m.some(([, fit], k) => k > 0 && m[k - 1]![1] < fit);
  return { id, t, p, i, c, known: Number(known) as 0 | 1, fam: Number(fam) as 0 | 1, age: Number(age), m: sorted, reordered };
}

const mean = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0) / Math.max(xs.length, 1);
const fixed = (x: number) => x.toFixed(2);

/** Axis means of rows; null when there is no row. */
export function axisMeans(rows: readonly TagLine[]): Record<Axis, number> | null {
  if (rows.length === 0) return null;
  return Object.fromEntries(AXES.map((a) => [a, mean(rows.map((r) => r[a]))])) as Record<Axis, number>;
}

/** R3 reasons of one batch's rows against reference means. */
export function driftReasons(rows: readonly TagLine[], reference: Record<Axis, number>, label: string): string[] {
  const own = axisMeans(rows);
  if (!own) return [];
  return AXES.filter((a) => Math.abs(own[a] - reference[a]) > DRIFT_MAX).map(
    (a) => `R3 drift: ${AXIS_NAMES[a]} mean ${fixed(own[a])} is more than ${DRIFT_MAX} from ${fixed(reference[a])} (${label})`,
  );
}

export interface CheckInput {
  /** The batch's ids in order, anchors included. */
  ids: readonly string[];
  anchors: ReadonlySet<string>;
  text: string;
  facts: Readonly<Record<string, CheckFacts>>;
  /**
   * Accepted non-anchor rows of the other batches for R3, or null when this batch has no drift check
   * at save time (a batch up to `POOLED_BATCHES` before the pooled check has run).
   */
  reference: readonly TagLine[] | null;
}

export interface CheckResult {
  result: 'PASS' | 'REJECT';
  /** What a rejection is about: the line format (R1, R2) or the batch statistics (R3, R4). */
  kind: 'structure' | 'statistics' | null;
  reasons: string[];
  flags: string[];
  rows: TagLine[];
}

export function checkBatch(input: CheckInput): CheckResult {
  const reasons: string[] = [];
  const rows: TagLine[] = [];
  const reordered: string[] = [];
  input.text.split('\n').forEach((line, k) => {
    if (line.trim() === '') return;
    try {
      const { reordered: moved, ...row } = parseLine(line);
      rows.push(row);
      if (moved) reordered.push(row.id);
    } catch (err) {
      reasons.push(`R1 schema: line ${k + 1}: ${(err as Error).message}`);
    }
  });
  if (reasons.length > 0) return { result: 'REJECT', kind: 'structure', reasons, flags: [], rows };

  const got = rows.map((r) => r.id);
  if (got.join() !== input.ids.join()) {
    const missing = input.ids.filter((id) => !got.includes(id));
    const extra = got.filter((id) => !input.ids.includes(id));
    const order = missing.length === 0 && extra.length === 0 ? '; the order differs from the input' : '';
    reasons.push(`R2 coverage: ${got.length} lines for ${input.ids.length} films${missing.length ? `; missing ${missing.join(' ')}` : ''}${extra.length ? `; not in the batch ${extra.join(' ')}` : ''}${order}`);
    return { result: 'REJECT', kind: 'structure', reasons, flags: [], rows };
  }

  const own = rows.filter((r) => !input.anchors.has(r.id));
  const refMeans = input.reference ? axisMeans(input.reference) : null;
  if (refMeans) reasons.push(...driftReasons(own, refMeans, 'all accepted rows'));

  for (const a of AXES) {
    const counts = new Map<number, number>();
    for (const r of rows) counts.set(r[a], (counts.get(r[a]) ?? 0) + 1);
    const top = Math.max(...counts.values());
    if (top > LAZY_MAX_SHARE * rows.length) reasons.push(`R4 laziness: ${AXIS_NAMES[a]} uses one level for ${top} of ${rows.length} films`);
    if (counts.size < LAZY_MIN_LEVELS) reasons.push(`R4 laziness: ${AXIS_NAMES[a]} uses ${counts.size} levels, at least ${LAZY_MIN_LEVELS}`);
  }

  const flags: string[] = reordered.map((id) => `${id}: moods put best first`);
  const gaps: string[] = [];
  for (const r of rows) {
    const rating = input.facts[r.id]?.rating;
    if (rating == null) continue;
    if (r.age < rating - RATING_GAP) gaps.push(r.id);
    if (rating === 0 && r.age >= 13) flags.push(`${r.id}: rated G, tagged age ${r.age}`);
    if (rating === 8 && r.age >= 16) flags.push(`${r.id}: rated PG, tagged age ${r.age}`);
  }
  if (gaps.length >= RATING_GAP_FILMS) flags.push(`R5 gap: ${gaps.length} films tagged more than ${RATING_GAP} years below their rating age (${gaps.join(' ')})`);

  for (const r of rows) {
    const genres = input.facts[r.id]?.genres ?? [];
    if (genres.includes('horror') && r.i <= 2) flags.push(`${r.id}: horror with intensity ${r.i}`);
    if (r.fam === 1 && (genres.includes('horror') || genres.includes('war'))) flags.push(`${r.id}: family 1 with ${genres.includes('horror') ? 'horror' : 'war'}`);
    if (r.fam === 1 && r.age > 10) flags.push(`${r.id}: family 1 with age ${r.age}`);
    if (r.fam === 1 && r.age <= 8 && r.i >= 4) flags.push(`${r.id}: family 1, age ${r.age}, intensity ${r.i}`);
  }
  return reasons.length === 0 ? { result: 'PASS', kind: null, reasons, flags, rows } : { result: 'REJECT', kind: 'statistics', reasons, flags, rows };
}
