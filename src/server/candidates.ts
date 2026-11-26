import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import type { CriticScore, MoodFit } from '../db/schema.ts';
import { KIDS_MAX_AGE } from '../engine/filters.ts';
import { createMemorySource } from '../engine/memory-source.ts';
import { AXES, normalisePoint } from '../engine/moods.ts';
import { SCALE_QUANTILES, scaleFrom, SELF_COS } from '../engine/scale.ts';
import { MOOD_AXIS_SHARE, targetAxes } from '../engine/score.ts';
import type { Axes, Candidate, CandidateQuery, CandidateSource, Filters, MoodId } from '../engine/types.ts';

export type VectorBackend = 'pgvector' | 'memory';

type FilmRow = {
  id: string;
  v: string;
  runtime_min: number | null;
  year: number | null;
  min_age: number | null;
  series_qid: string | null;
  franchise_qid: string | null;
  primary_genre: string | null;
  genre_buckets: string[];
  documentary: boolean;
  quality_pct: number | null;
  pop_pct: number | null;
  award_wins: number;
  critic_scores: CriticScore[];
  has_mood: boolean;
  tone: number | null;
  pace: number | null;
  intensity: number | null;
  complexity: number | null;
  moods: MoodFit[] | null;
  mood_fits: Record<string, number> | null;
  family_ok: boolean | null;
};

/** Columns of one candidate. Reads only `film`, `film_embedding` and `film_mood`, never the TMDB display table. */
const COLUMNS = sql.raw(`f.id, e.embedding::text as v, f.runtime_min, f.year, f.min_age, f.series_qid, f.franchise_qid, f.primary_genre, f.genre_buckets,
  'documentary' = any(f.genre_buckets) as documentary, f.quality_pct, f.pop_pct, f.award_wins, f.critic_scores, m.film_id is not null as has_mood,
  m.tone, m.pace, m.intensity, m.complexity, m.moods, m.mood_fits, m.family_ok`);
const FROM = sql.raw('film f join film_embedding e on e.film_id = f.id left join film_mood m on m.film_id = f.id');
/** The engine's tie-break: the QID's numeric part, ascending. */
const BY_QID = sql.raw('substring(f.id from 2)::bigint');

/** Parses a pgvector text value such as `[0.1,0.2]`. */
export const parseVector = (v: string) => Float32Array.from(JSON.parse(v) as number[]);
export const vectorLiteral = (v: Float32Array) => `[${Array.from(v).join(',')}]`;
/** A text[] parameter; Drizzle would expand a JS array into a row of parameters. QIDs never hold commas or braces. */
export const textArray = (ids: Iterable<string>) => sql`${`{${[...ids].join(',')}}`}::text[]`;

export function toCandidate(r: FilmRow): Candidate {
  const scores = r.critic_scores ?? [];
  return {
    id: r.id,
    embedding: parseVector(r.v),
    runtimeMin: r.runtime_min,
    year: r.year,
    minAge: r.min_age,
    seriesQid: r.series_qid,
    franchiseQid: r.franchise_qid,
    primaryGenre: r.primary_genre,
    genres: r.genre_buckets ?? [],
    documentary: r.documentary,
    qualityPct: r.quality_pct,
    popPct: r.pop_pct,
    awardWins: r.award_wins,
    criticScore: scores.length ? scores.reduce((s, c) => s + c.value, 0) / scores.length : null,
    mood: r.has_mood
      ? {
          axes: normalisePoint({ tone: r.tone!, pace: r.pace!, intensity: r.intensity!, complexity: r.complexity! }),
          // Continuous fits to every mood once `derive` has run; the stored top 3 before that.
          fits: r.mood_fits ?? Object.fromEntries((r.moods ?? []).map((m) => [m.id, m.fit])),
          familyOk: r.family_ok === true,
        }
      : null,
  };
}

/** The engine's hard filters as SQL (they mirror `passesFilters`). */
export function filterSql(f: Filters): SQL {
  const parts: SQL[] = [sql`true`];
  if (f.maxRuntimeMin != null) parts.push(sql`f.runtime_min <= ${f.maxRuntimeMin}`);
  if (f.afterYear != null) parts.push(sql`f.year > ${f.afterYear}`);
  if (f.kids) parts.push(sql`(f.min_age <= ${KIDS_MAX_AGE} or (f.min_age is null and m.family_ok is true))`);
  if (f.excludeIds.size > 0) parts.push(sql`f.id <> all(${textArray(f.excludeIds)})`);
  if (f.excludeDocumentaries) parts.push(sql`not ('documentary' = any(f.genre_buckets))`);
  if (f.requireMood) parts.push(sql`m.film_id is not null`);
  if (f.genres) parts.push(sql`f.genre_buckets && ${textArray(f.genres)}`);
  // Axis names come from the fixed AXES list, never from the request.
  for (const a of AXES) {
    if (f.axisMin[a] != null) parts.push(sql`(m.${sql.raw(a)} - 1) / 4.0 >= ${f.axisMin[a]}`);
    if (f.axisMax[a] != null) parts.push(sql`(m.${sql.raw(a)} - 1) / 4.0 <= ${f.axisMax[a]}`);
  }
  return sql.join(parts, sql` and `);
}

/** The mood component against an axis target, as SQL (it mirrors `targetMatch`). */
function targetMatchSql(target: Partial<Axes>, moodId: MoodId | null): SQL {
  const axes = targetAxes(target);
  const dist = sql.join(
    axes.map((a) => sql`abs((m.${sql.raw(a)} - 1) / 4.0 - ${target[a]})`),
    sql` + `,
  );
  const match = sql`(1 - (${dist}) / ${sql.raw(`${axes.length}.0`)})`;
  if (!moodId) return match;
  const fit = sql`coalesce((m.mood_fits->>${moodId})::float8, (select (x->>'fit')::float8 from jsonb_array_elements(m.moods) x where x->>'id' = ${moodId}), 0)`;
  return sql`(${MOOD_AXIS_SHARE} * ${match} + ${1 - MOOD_AXIS_SHARE} * ${fit})`;
}

async function selectRows(db: Db, where: SQL): Promise<Candidate[]> {
  const res = await db.execute<FilmRow>(sql`select ${COLUMNS} from ${FROM} where ${where} order by ${BY_QID}`);
  return res.rows.map(toCandidate);
}

/** Exact cosine scan in pgvector for the nearest half and SQL axis distance for the mood half. */
export function createPgSource(db: Db): CandidateSource {
  return {
    async candidates(q: CandidateQuery) {
      const where = filterSql(q.filters);
      const nearestOrder = q.vector
        ? sql`round((1 - (e.embedding <=> ${vectorLiteral(q.vector)}::vector))::numeric, 6) desc`
        : sql`round(coalesce(f.quality_pct, -1)::numeric, 6) desc`;
      const halves = [sql`(select f.id from ${FROM} where ${where} order by ${nearestOrder}, ${BY_QID} limit ${q.limit})`];
      if (q.target) {
        const order = sql`round(${targetMatchSql(q.target, q.moodId)}::numeric, 6) desc`;
        halves.push(sql`(select f.id from ${FROM} where ${where} and m.film_id is not null order by ${order}, ${BY_QID} limit ${q.limit})`);
      }
      return selectRows(db, sql`f.id in (${sql.join(halves, sql` union `)})`);
    },
    async films(ids) {
      return ids.length ? selectRows(db, sql`f.id = any(${textArray(ids)})`) : [];
    },
    async moodCentroid(moodId) {
      const res = await db.execute<{ v: string }>(sql`select embedding::text as v from mood_centroid where mood_id = ${moodId}`);
      return res.rows[0] ? parseVector(res.rows[0].v) : null;
    },
    async similarityScales(refs) {
      if (refs.length === 0) return [];
      const values = sql.join(
        refs.map((r, i) => sql`(${i}::int, ${vectorLiteral(r.vector)}::vector, ${r.film}::boolean)`),
        sql`, `,
      );
      const res = await db.execute<{ i: number; q: number[] }>(sql`
        select r.i, percentile_cont(${`{${[...SCALE_QUANTILES, 1].join(',')}}`}::float8[]) within group (order by 1 - (e.embedding <=> r.v)) as q
        from film_embedding e cross join (values ${values}) as r(i, v, film)
        where not r.film or 1 - (e.embedding <=> r.v) < ${SELF_COS} group by r.i order by r.i`);
      const byRef = new Map(
        res.rows.map((r) => {
          const [p50, p90, p99, p995, p999, max] = r.q.map(Number) as [number, number, number, number, number, number];
          return [Number(r.i), { p50, p90, p99, p995, p999, max }];
        }),
      );
      // A reference with no other film has no row; it gets the empty scale, as in memory, and the rest keep their places.
      return refs.map((_, i) => byRef.get(i) ?? scaleFrom([]));
    },
  };
}

/** Every embedded film as a candidate, and the mood centroids. */
export async function loadCatalog(db: Db): Promise<{ films: Candidate[]; centroids: Partial<Record<MoodId, Float32Array>> }> {
  const films = await selectRows(db, sql`true`);
  const res = await db.execute<{ mood_id: MoodId; v: string }>(sql`select mood_id, embedding::text as v from mood_centroid`);
  return { films, centroids: Object.fromEntries(res.rows.map((r) => [r.mood_id, parseVector(r.v)])) };
}

/** Loads every embedded film and the centroids once, then scans them in TypeScript (KTD3 fallback). */
export async function createMemoryBackedSource(db: Db): Promise<CandidateSource> {
  const { films, centroids } = await loadCatalog(db);
  return createMemorySource(films, centroids);
}

export async function createCandidateSource(db: Db, backend: VectorBackend = 'pgvector'): Promise<CandidateSource> {
  return backend === 'memory' ? createMemoryBackedSource(db) : createPgSource(db);
}
