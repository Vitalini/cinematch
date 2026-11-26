/**
 * One tuning pass over the component weights and the MMR trade-off, scored on the golden set.
 *
 *   npm run eval:tune
 *
 * Candidates are fetched once with the default weights; every weight set only re-runs `rank`.
 * A set is eligible when the engine beats both baselines and the owner checks hold. The best
 * eligible set is reported in eval/reports/tune.json; it replaces the defaults only when it
 * gains at least MIN_GAIN, and the new values are then copied into DEFAULT_WEIGHTS by hand.
 */
import { isMain, runCli } from '../cli.ts';
import { getEmbedder } from '../data/embed/model.ts';
import { openDb } from '../db/client.ts';
import { rank } from '../engine/recommend.ts';
import type { Candidate, RecommendResult } from '../engine/types.ts';
import { DEFAULT_WEIGHTS, type Weights } from '../engine/weights.ts';
import { titleResolver } from '../server/parse-text.ts';
import { genreOnly, mostPopular } from './baselines.ts';
import { goldenPrecision, type GoldenQuery, type LabelIndex } from './golden.ts';
import { cacheCandidates, openGoldenRun, POOL_K, prepareQueries, writeReport, type EvalCatalog, type PreparedQuery } from './run.ts';

export type ComponentWeights = Pick<Weights, 'taste' | 'mood' | 'quality' | 'popularity' | 'novelty'>;
const KEYS = ['taste', 'mood', 'quality', 'popularity', 'novelty'] as const;

export const GRID_STEP = 0.1;
export const LAMBDAS = [0.6, 0.7, 0.8] as const;
/** Smallest Precision@5 gain that replaces the defaults. */
export const MIN_GAIN = 0.02;

/** Every weight set on a grid of `step` whose five components sum to 1. */
export function weightGrid(step = GRID_STEP): ComponentWeights[] {
  const n = Math.round(1 / step);
  const out: ComponentWeights[] = [];
  const walk = (i: number, left: number, acc: number[]) => {
    if (i === KEYS.length - 1) {
      const parts = [...acc, left];
      out.push(Object.fromEntries(KEYS.map((k, j) => [k, Math.round(parts[j]! * step * 1e6) / 1e6])) as unknown as ComponentWeights);
      return;
    }
    for (let v = 0; v <= left; v++) walk(i + 1, left - v, [...acc, v]);
  };
  walk(0, n, []);
  return out;
}

export interface Trial {
  weights: ComponentWeights & { mmrLambda: number };
  precision5: number;
  eligible: boolean;
}

/** The best eligible trial, or the defaults when nothing eligible gains at least `minGain` over them. */
export function pickBest(trials: readonly Trial[], defaults: Trial, minGain = MIN_GAIN): Trial {
  let best = defaults;
  for (const t of trials) if (t.eligible && t.precision5 > best.precision5) best = t;
  return best !== defaults && best.precision5 - defaults.precision5 >= minGain - 1e-9 ? best : defaults;
}

/** Owner check (a): a no-profile mood request with a runtime limit gives recognisable films. */
const CHECK_A: GoldenQuery = { id: 'check-a', kind: 'mood', text: 'something cozy for two, under 100 minutes', request: { moodId: 'cozy', maxRuntimeMin: 100, company: 'couple' }, profile: 'none' };
/** Owner check (b) is golden query q25: taste shows up from three likes on. */
const CHECK_B = 'q25';

export function recognisable(result: RecommendResult, popPct: (id: string) => number): boolean {
  const top = result.items.slice(0, 5);
  const known = top.filter((i) => popPct(i.filmId) >= 0.5).length;
  const gems = top.filter((i) => i.reasons.some((r) => r.kind === 'hidden_gem')).length;
  return known >= 3 && gems <= 1;
}

export const tasteShows = (result: RecommendResult) => result.items.slice(0, 5).filter((i) => i.reasons.some((r) => r.kind === 'similar_to_liked')).length >= 2;

function evaluate(prepared: readonly PreparedQuery[], checks: readonly PreparedQuery[], candidates: ReadonlyMap<string, Candidate[]>, catalog: EvalCatalog, labels: LabelIndex, weights: Weights, baselineBest: number): Trial {
  const results = new Map(prepared.map((p) => [p.query.id, rank(candidates.get(p.query.id)!, p.input, weights, { seed: p.seed, liked: p.liked })]));
  const precision5 = goldenPrecision(new Map([...results].map(([q, r]) => [q, r.items.map((i) => i.filmId)])), labels);
  const a = checks.find((c) => c.query.id === CHECK_A.id)!;
  const resultA = rank(candidates.get(a.query.id)!, a.input, weights, { seed: a.seed, liked: a.liked });
  const eligible = precision5 > baselineBest && recognisable(resultA, (id) => catalog.byId.get(id)?.popPct ?? 0) && tasteShows(results.get(CHECK_B)!);
  const { taste, mood, quality, popularity, novelty, mmrLambda } = weights;
  return { weights: { taste, mood, quality, popularity, novelty, mmrLambda }, precision5, eligible };
}

async function main(): Promise<void> {
  const { db, close } = await openDb();
  try {
    const { catalog, prepared, labels } = await openGoldenRun(db);
    const checks = await prepareQueries([CHECK_A], catalog, { embedder: await getEmbedder(), resolveTitle: titleResolver(db) });
    const candidates = await cacheCandidates([...prepared, ...checks], catalog);
    const popular = goldenPrecision(new Map(prepared.map((p) => [p.query.id, mostPopular(catalog.baseline, p.input, p.seed, POOL_K)])), labels);
    const genre = goldenPrecision(new Map(prepared.map((p) => [p.query.id, genreOnly(catalog.baseline, p.input, p.seed, p.genres, POOL_K)])), labels);
    const baselineBest = Math.max(popular, genre);
    const defaults = evaluate(prepared, checks, candidates, catalog, labels, DEFAULT_WEIGHTS, baselineBest);
    const trials: Trial[] = [];
    for (const mmrLambda of LAMBDAS) for (const w of weightGrid()) trials.push(evaluate(prepared, checks, candidates, catalog, labels, { ...DEFAULT_WEIGHTS, ...w, mmrLambda }, baselineBest));
    const best = pickBest(trials, defaults);
    const top = [...trials].filter((t) => t.eligible).sort((x, y) => y.precision5 - x.precision5).slice(0, 10);
    writeReport('tune', { baselines: { popular, genre }, defaults, best, top, trials: trials.length, eligible: trials.filter((t) => t.eligible).length });
    console.log(`baselines: popular ${popular.toFixed(3)}, genre ${genre.toFixed(3)}`);
    console.log(`defaults: P@5 ${defaults.precision5.toFixed(3)}${defaults.eligible ? '' : ' (not eligible)'}`);
    console.log(`best: P@5 ${best.precision5.toFixed(3)} ${JSON.stringify(best.weights)}${best === defaults ? ' (defaults kept)' : ''}`);
    const ceiling = trials.reduce((m, t) => (t.precision5 > m.precision5 ? t : m), defaults);
    console.log(`highest P@5 at any weights: ${ceiling.precision5.toFixed(3)} ${JSON.stringify(ceiling.weights)}`);
    console.log(`trials ${trials.length}, eligible ${trials.filter((t) => t.eligible).length}`);
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(main);
