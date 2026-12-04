import { sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { film, filmEmbedding, filmMood, moodCentroid, type CriticScore } from '../db/schema.ts';
import { eraOf } from '../engine/about.ts';
import type { MoodId } from '../engine/types.ts';
import { continuousFits } from './axes/mood-fits.ts';
import { percentiles } from './axes/zero-shot.ts';
import { fmt, writeStep } from './setup-state.ts';

export const STEP = 'derive';
/** Pseudo-count of the prior in the Bayesian quality. */
const M = 1;
/** Films with a mood fit at or above this make up the mood's centroid. */
export const CENTROID_FIT = 0.8;
/** A mood with fewer such films takes its best-fitting films up to this count. */
export const CENTROID_MIN_FILMS = 20;

export interface SignalInput {
  id: string;
  year: number | null;
  sitelinks: number;
  awardWins: number;
  awardNoms: number;
  criticScores: CriticScore[];
}

export interface Signals {
  id: string;
  quality: number;
  qualityPct: number;
  popPct: number;
}

/** `quality = (sum of critic scores + m * prior) / (n + m)`; equals the prior with no scores. */
export function bayesianQuality(prior: number, scores: readonly number[]): number {
  return (scores.reduce((s, v) => s + v, 0) + M * prior) / (scores.length + M);
}

/**
 * Percentiles of `values` inside each group of `groupOf` (one call per group), so a film is ranked
 * only against the films of its group.
 */
function percentilesWithin<K>(values: readonly number[], groupOf: (i: number) => K): number[] {
  const groups = new Map<K, number[]>();
  values.forEach((_, i) => {
    const key = groupOf(i);
    groups.set(key, [...(groups.get(key) ?? []), i]);
  });
  const out = new Array<number>(values.length);
  for (const members of groups.values()) {
    const pct = percentiles(members.map((i) => values[i]!));
    members.forEach((i, k) => (out[i] = pct[k]!));
  }
  return out;
}

/**
 * Notability, acclaim, prior, quality and popularity, all from Wikidata facts. The quality
 * percentile ranks a film against the films of its release band (the "About you" eras; films with
 * no year form their own group), so each band's best films rank as high as any other band's.
 */
export function deriveSignals(films: readonly SignalInput[]): Signals[] {
  const pctSl = percentiles(films.map((f) => Math.log1p(f.sitelinks)));
  const pctAw = percentiles(films.map((f) => Math.log1p(f.awardWins + 0.3 * f.awardNoms)));
  const quality = films.map((f, i) =>
    bayesianQuality(
      0.6 * pctSl[i]! + 0.4 * pctAw[i]!,
      f.criticScores.map((s) => s.value),
    ),
  );
  const qualityPct = percentilesWithin(quality, (i) => eraOf(films[i]!.year));
  return films.map((f, i) => ({ id: f.id, quality: quality[i]!, qualityPct: qualityPct[i]!, popPct: pctSl[i]! }));
}

const parseVector = (v: string) => JSON.parse(v) as number[];

/**
 * Writes `film_mood.mood_fits` from the stored vectors and the mood centroids. With `ids`, the
 * percentiles are still taken over the catalog and only those films are written.
 */
export async function deriveMoodFits(db: Db, ids?: readonly string[]): Promise<void> {
  const centroids = Object.fromEntries(
    (await db.execute<{ mood_id: MoodId; v: string }>(sql`select mood_id, embedding::text as v from ${moodCentroid}`)).rows.map((r) => [r.mood_id, parseVector(r.v)]),
  );
  const rows = (
    await db.execute<{ id: string; v: string; buckets: string[] }>(sql`
      select fm.film_id as id, e.embedding::text as v, f.genre_buckets as buckets
      from ${filmMood} fm join ${filmEmbedding} e on e.film_id = fm.film_id join ${film} f on f.id = fm.film_id
      order by fm.film_id`)
  ).rows;
  const fits = continuousFits(
    rows.map((r) => ({ vector: parseVector(r.v), buckets: r.buckets })),
    centroids,
  );
  const only = ids && new Set(ids);
  const out = rows.map((r, i) => ({ id: r.id, fits: fits[i] })).filter((r) => !only || only.has(r.id));
  for (let i = 0; i < out.length; i += 2000) {
    const part = JSON.stringify(out.slice(i, i + 2000));
    await db.execute(sql`
      update ${filmMood} m set mood_fits = v."fits"
      from jsonb_to_recordset(${part}::jsonb) as v("id" text, "fits" jsonb)
      where m.film_id = v."id"`);
  }
}

const signalColumns = { id: film.id, year: film.year, sitelinks: film.sitelinks, awardWins: film.awardWins, awardNoms: film.awardNoms, criticScores: film.criticScores };

async function writeSignals(db: Db, signals: readonly Signals[]): Promise<void> {
  for (let i = 0; i < signals.length; i += 2000) {
    const part = JSON.stringify(signals.slice(i, i + 2000));
    await db.execute(sql`
      update ${film} f set quality = v."quality", quality_pct = v."qualityPct", pop_pct = v."popPct"
      from jsonb_to_recordset(${part}::jsonb) as v("id" text, "quality" real, "qualityPct" real, "popPct" real)
      where f.id = v."id"`);
  }
}

/**
 * Places new films against the stored catalog: signals over the catalog and mood fits from the
 * stored centroids, written for `ids` only, so no other film's percentiles or fits move.
 */
export async function placeSignals(db: Db, ids: readonly string[]): Promise<void> {
  const only = new Set(ids);
  await writeSignals(db, deriveSignals(await db.select(signalColumns).from(film)).filter((s) => only.has(s.id)));
  await deriveMoodFits(db, ids);
}

/** The `derive` setup step: quality and popularity signals, one centroid per mood, then continuous mood fits. */
export async function derive(db: Db, opts: { log?: (l: string) => void } = {}): Promise<{ films: number; centroids: number; seconds: number }> {
  const log = opts.log ?? (() => {});
  const started = Date.now();
  await writeStep(db, STEP, 'running');

  const signals = deriveSignals(await db.select(signalColumns).from(film));
  await writeSignals(db, signals);

  // One transaction: a reader never sees the centroids missing between the delete and the insert.
  await db.transaction(async (tx) => {
    await tx.delete(moodCentroid);
    await tx.execute(sql`
    insert into ${moodCentroid} (mood_id, embedding, n_films)
    select mood_id, l2_normalize(avg(embedding)), count(*)::int from (
      select m->>'id' as mood_id, (m->>'fit')::real as fit, e.embedding,
        row_number() over (partition by m->>'id' order by (m->>'fit')::real desc, fm.film_id) as rank
      from ${filmMood} fm cross join jsonb_array_elements(fm.moods) m
      join ${filmEmbedding} e on e.film_id = fm.film_id
    ) ranked
    where fit >= ${CENTROID_FIT} or rank <= ${CENTROID_MIN_FILMS}
    group by mood_id`);
  });
  const centroids = await db.$count(moodCentroid);
  await deriveMoodFits(db);

  const seconds = (Date.now() - started) / 1000;
  await writeStep(db, STEP, 'done', { counts: { films: signals.length, centroids, seconds: Math.round(seconds) } });
  log(`derive: signals for ${signals.length} films, ${centroids} mood centroids in ${fmt(seconds)}`);
  return { films: signals.length, centroids, seconds };
}
