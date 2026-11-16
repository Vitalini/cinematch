import { sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { film, filmEmbedding, filmMood, moodCentroid, type CriticScore } from '../db/schema.ts';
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

/** Notability, acclaim, prior, quality and popularity, all from Wikidata facts. */
export function deriveSignals(films: readonly SignalInput[]): Signals[] {
  const pctSl = percentiles(films.map((f) => Math.log1p(f.sitelinks)));
  const pctAw = percentiles(films.map((f) => Math.log1p(f.awardWins + 0.3 * f.awardNoms)));
  const quality = films.map((f, i) =>
    bayesianQuality(
      0.6 * pctSl[i]! + 0.4 * pctAw[i]!,
      f.criticScores.map((s) => s.value),
    ),
  );
  const qualityPct = percentiles(quality);
  return films.map((f, i) => ({ id: f.id, quality: quality[i]!, qualityPct: qualityPct[i]!, popPct: pctSl[i]! }));
}

/** The `derive` setup step: quality and popularity signals, then one centroid per mood. */
export async function derive(db: Db, opts: { log?: (l: string) => void } = {}): Promise<{ films: number; centroids: number; seconds: number }> {
  const log = opts.log ?? (() => {});
  const started = Date.now();
  await writeStep(db, STEP, 'running');

  const signals = deriveSignals(
    await db
      .select({ id: film.id, sitelinks: film.sitelinks, awardWins: film.awardWins, awardNoms: film.awardNoms, criticScores: film.criticScores })
      .from(film),
  );
  for (let i = 0; i < signals.length; i += 2000) {
    const part = JSON.stringify(signals.slice(i, i + 2000));
    await db.execute(sql`
      update ${film} f set quality = v."quality", quality_pct = v."qualityPct", pop_pct = v."popPct"
      from jsonb_to_recordset(${part}::jsonb) as v("id" text, "quality" real, "qualityPct" real, "popPct" real)
      where f.id = v."id"`);
  }

  await db.delete(moodCentroid);
  await db.execute(sql`
    insert into ${moodCentroid} (mood_id, embedding, n_films)
    select mood_id, l2_normalize(avg(embedding)), count(*)::int from (
      select m->>'id' as mood_id, (m->>'fit')::real as fit, e.embedding,
        row_number() over (partition by m->>'id' order by (m->>'fit')::real desc, fm.film_id) as rank
      from ${filmMood} fm cross join jsonb_array_elements(fm.moods) m
      join ${filmEmbedding} e on e.film_id = fm.film_id
    ) ranked
    where fit >= ${CENTROID_FIT} or rank <= ${CENTROID_MIN_FILMS}
    group by mood_id`);
  const centroids = await db.$count(moodCentroid);

  const seconds = (Date.now() - started) / 1000;
  await writeStep(db, STEP, 'done', { counts: { films: signals.length, centroids, seconds: Math.round(seconds) } });
  log(`derive: signals for ${signals.length} films, ${centroids} mood centroids in ${fmt(seconds)}`);
  return { films: signals.length, centroids, seconds };
}
