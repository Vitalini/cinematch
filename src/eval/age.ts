/**
 * The age evaluation: fixed queries and viewers, and properties checked by rule, so it needs no labels.
 *
 *   npm run eval:age                                      # the configured database
 *   npm run eval:age -- --dir data/pglite-full
 *   npm run eval:age -- --age-era 0.15 --kids-mood 0.05   # a tuning run inside the allowed range
 *
 * P1 (blocking): every top-5 pick for a minor passes that viewer's suitability rule: a family film
 *   (`familyFilm`: a family genre, a G rating, or animation rated PG) under 13, the teen rule from 13 to 17.
 * P2 (reported): on the generic queries, the median of per-query top-5 median release years, with
 *   the prior against the same viewer at ageEra = 0: up for 2016, down for 1960, not down for the rest.
 * P3 (blocking): explicit queries get no prior: an adult's top 5 equals the top 5 with no year,
 *   a minor's equals the same viewer's top 5 with ageEra = 0 and kidsMood = 0.
 * P4 (blocking): on a generic query whose top 30 for a viewer under 13 holds at least five films
 *   with a family-leaning genre, every top-5 pick has one.
 * Explicit queries need the local language model; without it they are skipped and counted.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { isMain, runCli } from '../cli.ts';
import { getEmbedder, type Embedder } from '../data/embed/model.ts';
import { openDb } from '../db/client.ts';
import { ADULT_AGE, ageFloor, familyLeaning, minorRule, TEEN_AGE } from '../engine/age.ts';
import { familyFilm, teenOk } from '../engine/filters.ts';
import { MOODS } from '../engine/moods.ts';
import { recommend } from '../engine/recommend.ts';
import type { Candidate, MoodId, RecommendRequest, Viewer } from '../engine/types.ts';
import { DEFAULT_WEIGHTS, type Weights } from '../engine/weights.ts';
import { fromRoot } from '../paths.ts';
import { parseText } from '../server/parse-text.ts';
import { loadTextNames, type TextNames } from '../server/text-names.ts';
import { buildProfile } from '../server/profile.ts';
import { parseJsonl } from './golden.ts';
import { loadEvalCatalog, REPORTS_DIR, writeReport, type EvalCatalog } from './run.ts';

export const REF_YEAR = 2026;
/** The direction P2 expects for each birth year, against the same viewer with no era prior. */
export const P2_DIRECTION = { 2016: 'up', 2011: 'not_down', 2008: 'not_down', 1990: 'not_down', 1960: 'down' } as const;
export type BirthYear = keyof typeof P2_DIRECTION;
export const BIRTH_YEARS = Object.keys(P2_DIRECTION).map(Number).sort((a, b) => b - a) as BirthYear[];
/** The range each prior weight may be tuned in. */
export const TUNING = { ageEra: [0.05, 0.2], kidsMood: [0.02, 0.1] } as const;
const K = 5;
/** P4 reads this many of a child's picks to see whether enough family-leaning films fit the query. */
export const FAMILY_POOL = 30;

const moodIds = MOODS.map((m) => m.id) as [MoodId, ...MoodId[]];
export const evalQuerySchema = z.discriminatedUnion('kind', [
  z.object({ id: z.string(), kind: z.literal('generic'), moodId: z.enum(moodIds) }).strict(),
  z.object({ id: z.string(), kind: z.literal('explicit'), text: z.string().min(1) }).strict(),
]);
export type AgeQuery = z.infer<typeof evalQuerySchema>;

export const AGE_QUERIES_FILE = fromRoot('eval', 'age', 'queries.jsonl');
export const loadAgeQueries = (file = AGE_QUERIES_FILE): AgeQuery[] => parseJsonl(readFileSync(file, 'utf8'), evalQuerySchema, 'eval/age/queries.jsonl');

/** The median; the mean of the two middle values for an even count; null when there is none. */
export function median(xs: readonly number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** The median of the per-query medians of release years. Unknown years, and queries with none known, are left out. */
export function medianOfMedians(perQuery: ReadonlyArray<ReadonlyArray<number | null>>): number | null {
  return median(perQuery.flatMap((years) => median(years.filter((y): y is number => y != null)) ?? []));
}

/** The picks that fail the viewer's suitability rule; none for an adult. */
export function unsuitable(picks: readonly Candidate[], viewer: Viewer): Candidate[] {
  const rule = minorRule(viewer);
  return picks.filter((c) => (rule.kids ? !familyFilm(c) : rule.teenAge != null ? !teenOk(c, rule.teenAge) : false));
}

/**
 * The top picks with no family-leaning genre, or null when the wider list holds fewer than `K`
 * films with one, so the rule cannot ask for a top 5 of them.
 */
export function familyMisses(top: readonly Candidate[], wide: readonly Candidate[]): Candidate[] | null {
  return wide.filter(familyLeaning).length < K ? null : top.filter((c) => !familyLeaning(c));
}

/** The 1-based rank where two top lists first differ, or null when they are equal. */
export function firstDifference(a: readonly string[], b: readonly string[]): number | null {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) return i + 1;
  return null;
}

/** Whether the median year moved the way P2 expects; null when either median is unknown. */
export function p2Holds(birthYear: BirthYear, prior: number | null, noPrior: number | null): boolean | null {
  if (prior == null || noPrior == null) return null;
  const direction = P2_DIRECTION[birthYear];
  return direction === 'up' ? prior > noPrior : direction === 'down' ? prior < noPrior : prior >= noPrior;
}

export interface AgeRow {
  birthYear: number | null;
  ageFloor: number | null;
  /** Top-5 picks checked against a minor's rule, generic and explicit queries alike. */
  suitability: { checked: number; passed: number };
  /** Top-5 picks of a viewer under 13 on the generic queries where P4 applies, and those with a family-leaning genre. */
  familyLean: { checked: number; passed: number };
  medianYear: { prior: number | null; noPrior: number | null; noBirthYear: number | null };
  /** Explicit queries whose top 5 equals the reference; each difference names its first differing rank. */
  explicitEqual: { equal: number; total: number; skipped: number; differences: Array<{ queryId: string; rank: number }> };
  p1: boolean | null;
  p2: boolean | null;
  p3: boolean | null;
  p4: boolean | null;
}

export interface AgeReport {
  catalogVersion: string;
  catalogChecksum: string;
  refYear: number;
  weights: { ageEra: number; kidsMood: number; kidsFamily: number };
  rows: AgeRow[];
}

type Prepared = { query: AgeQuery; request: RecommendRequest };

/** Runs every query for every viewer and weight variant and computes P1-P3 per birth year. */
export async function runAgeEval(
  catalog: EvalCatalog,
  queries: readonly AgeQuery[],
  deps: { embedder: Embedder | null; names: TextNames },
  weights: Weights = DEFAULT_WEIGHTS,
): Promise<AgeReport> {
  const prepared: Prepared[] = [];
  let skipped = 0;
  for (const query of queries) {
    if (query.kind === 'generic') prepared.push({ query, request: { moodId: query.moodId, company: 'solo', k: K } });
    else if (deps.embedder) prepared.push({ query, request: { company: 'solo', ...(await parseText(query.text, { embedder: deps.embedder, names: deps.names })).request, k: K } });
    else skipped++;
  }
  const generic = prepared.filter((p) => p.query.kind === 'generic');
  const explicit = prepared.filter((p) => p.query.kind === 'explicit');
  const noTaste = buildProfile([], new Map());
  const top = async (p: Prepared, viewer: Viewer | undefined, w: Weights, k = K) =>
    (await recommend({ request: { ...p.request, k }, profile: viewer ? { ...noTaste, viewer } : noTaste, catalogVersion: catalog.catalogVersion }, { source: catalog.source, weights: w })).items.map((i) => i.filmId);
  const all = async (ps: readonly Prepared[], viewer: Viewer | undefined, w: Weights) => Promise.all(ps.map((p) => top(p, viewer, w)));
  const years = (ids: readonly string[]) => ids.map((id) => catalog.byId.get(id)?.year ?? null);
  const medianYear = (rankings: readonly string[][]) => medianOfMedians(rankings.map(years));

  const noYear = { generic: await all(generic, undefined, weights), explicit: await all(explicit, undefined, weights) };
  const noBirthYear = medianYear(noYear.generic);
  const rows: AgeRow[] = [
    {
      birthYear: null,
      ageFloor: null,
      suitability: { checked: 0, passed: 0 },
      familyLean: { checked: 0, passed: 0 },
      medianYear: { prior: noBirthYear, noPrior: noBirthYear, noBirthYear },
      explicitEqual: { equal: 0, total: 0, skipped, differences: [] },
      p1: null,
      p2: null,
      p3: null,
      p4: null,
    },
  ];
  for (const birthYear of BIRTH_YEARS) {
    const viewer: Viewer = { birthYear, refYear: REF_YEAR };
    const age = ageFloor(birthYear, REF_YEAR);
    const minor = age < ADULT_AGE;
    const prior = { generic: await all(generic, viewer, weights), explicit: await all(explicit, viewer, weights) };
    const noPrior = await all(generic, viewer, { ...weights, ageEra: 0 });
    const reference = minor ? await all(explicit, viewer, { ...weights, ageEra: 0, kidsMood: 0 }) : noYear.explicit;

    const film = (id: string) => catalog.byId.get(id)!;
    const picks = [...prior.generic, ...prior.explicit].flat().map(film);
    const familyLean = { checked: 0, passed: 0 };
    if (age < TEEN_AGE) {
      for (const [i, p] of generic.entries()) {
        const misses = familyMisses(prior.generic[i]!.map(film), (await top(p, viewer, weights, FAMILY_POOL)).map(film));
        if (misses == null) continue;
        familyLean.checked += prior.generic[i]!.length;
        familyLean.passed += prior.generic[i]!.length - misses.length;
      }
    }
    const failed = minor ? unsuitable(picks, viewer).length : 0;
    const differences = explicit.flatMap((p, i) => {
      const rank = firstDifference(prior.explicit[i]!, reference[i]!);
      return rank == null ? [] : [{ queryId: p.query.id, rank }];
    });
    const medians = { prior: medianYear(prior.generic), noPrior: medianYear(noPrior), noBirthYear };
    rows.push({
      birthYear,
      ageFloor: age,
      suitability: { checked: minor ? picks.length : 0, passed: minor ? picks.length - failed : 0 },
      familyLean,
      medianYear: medians,
      explicitEqual: { equal: explicit.length - differences.length, total: explicit.length, skipped, differences },
      p1: minor ? failed === 0 : null,
      p2: p2Holds(birthYear, medians.prior, medians.noPrior),
      p3: explicit.length ? differences.length === 0 : null,
      p4: age < TEEN_AGE ? familyLean.passed === familyLean.checked : null,
    });
  }
  return { catalogVersion: catalog.catalogVersion, catalogChecksum: catalog.catalogChecksum, refYear: REF_YEAR, weights: { ageEra: weights.ageEra, kidsMood: weights.kidsMood, kidsFamily: weights.kidsFamily }, rows };
}

export const verdict = (ok: boolean | null) => (ok == null ? '-' : ok ? 'ok' : 'FAIL');
const year = (y: number | null) => (y == null ? '-' : String(Math.round(y * 10) / 10));

/** One line per viewer: suitability, the family lean, the median years and the explicit-query equality, then the verdicts. */
export function formatAgeTable(report: AgeReport): string {
  const head = 'born  floor  suitable   family     median year: prior / ageEra 0 / no year   explicit equal   P1    P2    P3    P4';
  const lines = report.rows.map((r) => {
    const suitable = r.suitability.checked ? `${r.suitability.passed}/${r.suitability.checked}` : '-';
    const family = r.p4 == null ? '-' : `${r.familyLean.passed}/${r.familyLean.checked}`;
    const explicit = r.birthYear == null ? '-' : `${r.explicitEqual.equal}/${r.explicitEqual.total}${r.explicitEqual.skipped ? ` (${r.explicitEqual.skipped} skipped)` : ''}`;
    const medians = `${year(r.medianYear.prior)} / ${year(r.medianYear.noPrior)} / ${year(r.medianYear.noBirthYear)}`;
    return [String(r.birthYear ?? 'none').padEnd(5), String(r.ageFloor ?? '-').padEnd(6), suitable.padEnd(10), family.padEnd(10), medians.padEnd(41), explicit.padEnd(16), verdict(r.p1).padEnd(5), verdict(r.p2).padEnd(5), verdict(r.p3).padEnd(5), verdict(r.p4)].join(' ');
  });
  const diffs = report.rows.flatMap((r) => r.explicitEqual.differences.map((d) => `  ${r.birthYear}: ${d.queryId} differs from rank ${d.rank}`));
  return [`ageEra ${report.weights.ageEra}, kidsMood ${report.weights.kidsMood}, kidsFamily ${report.weights.kidsFamily}, reference year ${report.refYear}`, head, ...lines, ...diffs].join('\n');
}

/** The gate verdict: throws when P1, P3 or P4 fails; P2 is reported. */
export function checkAgeProperties(report: AgeReport): string {
  const failed = report.rows.flatMap((r) => (['p1', 'p3', 'p4'] as const).filter((p) => r[p] === false).map((p) => `${p.toUpperCase()} ${r.birthYear}`));
  if (failed.length) throw new Error(`age properties fail: ${failed.join(', ')}`);
  const p2 = report.rows.filter((r) => r.p2 != null).map((r) => `${r.birthYear} ${verdict(r.p2)}`);
  return `age P1, P3 and P4: OK; P2 (report only): ${p2.join(', ')}`;
}

export function tuned(flag: string, value: string | undefined, [min, max]: readonly [number, number]): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!(n >= min && n <= max)) throw new Error(`--${flag} must be from ${min} to ${max}`);
  return n;
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { dir: { type: 'string' }, 'age-era': { type: 'string' }, 'kids-mood': { type: 'string' } } });
  const weights: Weights = {
    ...DEFAULT_WEIGHTS,
    ageEra: tuned('age-era', values['age-era'], TUNING.ageEra) ?? DEFAULT_WEIGHTS.ageEra,
    kidsMood: tuned('kids-mood', values['kids-mood'], TUNING.kidsMood) ?? DEFAULT_WEIGHTS.kidsMood,
  };
  const { db, close } = await openDb(values.dir ? `pglite:${values.dir}` : undefined);
  try {
    const catalog = await loadEvalCatalog(db);
    const embedder = await getEmbedder().catch(() => null);
    const report = await runAgeEval(catalog, loadAgeQueries(), { embedder, names: await loadTextNames(db) }, weights);
    console.log(formatAgeTable(report));
    const file = writeReport('age', report);
    console.log(`report: ${file.slice(resolve(REPORTS_DIR, '..', '..').length + 1)}`);
    console.log(checkAgeProperties(report));
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(main);
