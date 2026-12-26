import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import type { CriticScore, MoodFit } from '../db/schema.ts';
import { INTENSE_GENRES, INTENSITY_MAX } from '../engine/about.ts';
import { anyRule, FAMILY_GENRES, type Suitability } from '../engine/age.ts';
import {
  ANIMATION_FORMAT,
  CHILD_INTENSITY_BELOW,
  FAMILY_AXIS_BELOW,
  FAMILY_GENRE,
  FAMILY_REQUIRED_BELOW,
  G_MIN_AGE,
  KIDS_MAX_AGE,
  KIDS_TAG_MAX_AGE,
  NOT_FOR_CHILDREN_GENRES,
  TEEN_MAX_INTENSITY,
} from '../engine/filters.ts';
import { createMemorySource } from '../engine/memory-source.ts';
import { AXES, normalisePoint, targetAxes } from '../engine/moods.ts';
import { SCALE_QUANTILES, scaleFrom, SELF_COS, type SimilarityScale } from '../engine/scale.ts';
import { MOOD_AXIS_SHARE } from '../engine/score.ts';
import type { Axes, Candidate, CandidateQuery, CandidateSource, Ceiling, FilmLane, Filters, MoodId, OriginLimit, ReleaseWindow } from '../engine/types.ts';
import { filmEffective, moodEffective } from './overrides.ts';
import type { ScaleCache, ScaleRef } from './scale-cache.ts';

export type VectorBackend = 'pgvector' | 'memory';

type FilmRow = {
  id: string;
  v: string;
  runtime_min: number | null;
  year: number | null;
  release_date: string | null;
  lane: FilmLane | null;
  min_age: number | null;
  series_qid: string | null;
  franchise_qid: string | null;
  primary_genre: string | null;
  genre_buckets: string[];
  kind_buckets: string[] | null;
  lead_kinds: string[] | null;
  country_codes: string[] | null;
  language_codes: string[] | null;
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
  family: boolean | null;
  tag_min_age: number | null;
  known: boolean | null;
  hidden?: boolean;
};

/** Columns of one candidate. Reads only `film`, `film_embedding`, `film_mood` and the overrides, never the TMDB display table. */
const COLUMNS = sql.raw(`f.id, e.embedding::text as v, f.runtime_min, f.year, f.release_date::text as release_date, f.lane, f.min_age, f.series_qid, f.franchise_qid, f.primary_genre, f.genre_buckets, f.kind_buckets, f.lead_kinds, f.country_codes, f.language_codes,
  'documentary' = any(f.genre_buckets) as documentary, f.quality_pct, f.pop_pct, f.award_wins, f.critic_scores, m.film_id is not null as has_mood,
  m.tone, m.pace, m.intensity, m.complexity, m.moods, m.mood_fits, m.family_ok, m.family, m.tag_min_age, m.known`);
const RAW_FROM = sql.raw('film f join film_embedding e on e.film_id = f.id left join film_mood m on m.film_id = f.id');
/** The same join with the admin edits applied; `f.hidden` marks a hidden film. */
const FROM = sql`${filmEffective} f join film_embedding e on e.film_id = f.id left join ${moodEffective} m on m.film_id = f.id`;
/** The engine's tie-break: the QID's numeric part, ascending. */
const BY_QID = sql.raw('substring(f.id from 2)::bigint');

/** Parses a pgvector text value such as `[0.1,0.2]`. */
export const parseVector = (v: string) => Float32Array.from(JSON.parse(v) as number[]);
export const vectorLiteral = (v: Float32Array) => `[${Array.from(v).join(',')}]`;
/** A text[] parameter; Drizzle would expand a JS array into a row of parameters. QIDs never hold commas or braces. */
export const textArray = (ids: Iterable<string>) => sql`${`{${[...ids].join(',')}}`}::text[]`;

/** The mean of a film's stored critic scores, 0-1, or null with none. */
export const meanCriticScore = (scores: ReadonlyArray<{ value: number }> | null) => (scores?.length ? scores.reduce((s, c) => s + c.value, 0) / scores.length : null);

export function toCandidate(r: FilmRow): Candidate {
  return {
    id: r.id,
    embedding: parseVector(r.v),
    runtimeMin: r.runtime_min,
    year: r.year,
    releaseDate: r.release_date,
    lane: r.lane,
    tagged: r.family != null && r.tag_min_age != null,
    minAge: r.min_age,
    seriesQid: r.series_qid,
    franchiseQid: r.franchise_qid,
    primaryGenre: r.primary_genre,
    genres: r.genre_buckets ?? [],
    kinds: [...(r.kind_buckets ?? []), ...(r.lead_kinds ?? [])],
    countryCodes: r.country_codes,
    languageCodes: r.language_codes,
    documentary: r.documentary,
    qualityPct: r.quality_pct,
    popPct: r.pop_pct,
    awardWins: r.award_wins,
    criticScore: meanCriticScore(r.critic_scores),
    mood: r.has_mood
      ? {
          axes: normalisePoint({ tone: r.tone!, pace: r.pace!, intensity: r.intensity!, complexity: r.complexity! }),
          // Continuous fits to every mood once `derive` has run; the stored top 3 before that.
          fits: r.mood_fits ?? Object.fromEntries((r.moods ?? []).map((m) => [m.id, m.fit])),
          familyOk: r.family_ok === true,
          family: r.family ?? null,
          ageMin: r.tag_min_age ?? null,
          known: r.known ?? null,
        }
      : null,
  };
}

const CHILD_SAFE_GENRES = sql`not (f.genre_buckets && ${textArray(NOT_FOR_CHILDREN_GENRES)})`;
/** A film from the tag file: its mood row carries the family flag and the estimated minimum age (it mirrors `tagged`). */
export const TAGGED = sql`m.family is not null and m.tag_min_age is not null`;
/** The last day a film can have been released: a date known only to the year ends that year; null with no date. */
const LATEST_RELEASE = sql`(case when to_char(f.release_date, 'MM-DD') <> '01-01' then f.release_date else make_date(coalesce(extract(year from f.release_date)::int, f.year::int), 12, 31) end)`;
/** A second sign that a tagged film is made for children (it mirrors `secondSignal`). */
const SECOND_SIGNAL = sql`(${FAMILY_GENRE} = any(f.genre_buckets) or f.min_age = ${G_MIN_AGE} or f.min_age = ${KIDS_MAX_AGE})`;
const MILD_FOR_CHILDREN = sql`(m.intensity - 1) / 4.0 < ${CHILD_INTENSITY_BELOW}`;
/** The rule for a film without tags as SQL over `f` and `m` (it mirrors the untagged branch of `familyFilm`). */
const UNTAGGED_FAMILY_SQL = sql`(${FAMILY_GENRE} = any(f.genre_buckets) or f.min_age = ${G_MIN_AGE} or (${ANIMATION_FORMAT} = any(f.genre_buckets) and f.min_age = ${KIDS_MAX_AGE}))
  and (f.min_age is null or f.min_age <= ${KIDS_MAX_AGE})
  and m.film_id is not null and (m.tone - 1) / 4.0 < ${FAMILY_AXIS_BELOW} and (m.intensity - 1) / 4.0 < ${FAMILY_AXIS_BELOW}
  and ${CHILD_SAFE_GENRES}`;
/** A film made for children or families as SQL over `f` and its effective mood row `m` (it mirrors `familyFilm`). */
const FAMILY_FILM_SQL = sql`(case when ${TAGGED} then m.family and m.tag_min_age <= ${KIDS_TAG_MAX_AGE} and (m.known or ${SECOND_SIGNAL})
  and (f.min_age is null or f.min_age <= ${KIDS_MAX_AGE}) and ${CHILD_SAFE_GENRES} and ${MILD_FOR_CHILDREN}
  else ${UNTAGGED_FAMILY_SQL} end)`;

/** No estimated minimum age above `age` in the mood row (it mirrors `tagAgeFits`). */
const tagAgeSql = (age: number): SQL => sql`coalesce(m.tag_min_age, 0) <= ${age}`;

/** The child rule at age floor `age` as SQL over `f` and `m`; with `tagAgeSql` it mirrors `childOk`. */
function childSql(age: number): SQL {
  const taggedOk = sql`coalesce(f.min_age, 0) <= ${age} and ${CHILD_SAFE_GENRES} and ${MILD_FOR_CHILDREN}`;
  if (age >= FAMILY_REQUIRED_BELOW) {
    return sql`(case when ${TAGGED} then ${taggedOk} else (${UNTAGGED_FAMILY_SQL}) or (f.min_age is not null and f.min_age <= ${age} and ${CHILD_SAFE_GENRES}) end)`;
  }
  return sql`(case when ${TAGGED} then ${taggedOk} and m.family and (m.known or ${SECOND_SIGNAL}) else ${UNTAGGED_FAMILY_SQL} end)`;
}

/**
 * The With-kids, child and teen rules as SQL over `f` (the effective film) and `m` (its effective
 * mood row), as `familyFilm`, `childOk` and `teenOk` read them. Under any of them a fresh-lane film
 * needs committed tags (it mirrors `awaitsTags`), and with `untaggedBefore` so does any film that may
 * be newer than that day (it mirrors `untaggedSince`). The candidate query, the Taste grid
 * and the theme packs share it.
 */
export function suitabilitySql(rule: Suitability): SQL {
  const parts: SQL[] = [sql`true`];
  if (anyRule(rule)) parts.push(sql`(f.lane is distinct from 'fresh' or (${TAGGED}))`);
  if (anyRule(rule) && rule.untaggedBefore) parts.push(sql`(${LATEST_RELEASE} < ${rule.untaggedBefore}::date or (${TAGGED}))`);
  if (rule.kids) parts.push(sql`(${FAMILY_FILM_SQL})`);
  if (rule.childAge != null) parts.push(tagAgeSql(rule.childAge), childSql(rule.childAge));
  if (rule.teenAge != null) {
    const mild = sql`m.film_id is not null and (m.intensity - 1) / 4.0 <= ${TEEN_MAX_INTENSITY} and not ('horror' = any(f.genre_buckets))`;
    parts.push(tagAgeSql(rule.teenAge), sql`(f.min_age <= ${rule.teenAge} or (f.min_age is null and ${mild}))`);
  }
  return sql.join(parts, sql` and `);
}

/** The never genres as SQL over `f` (it mirrors `neverOk`): no active never genre among the genres and the wider kinds. */
export const neverSql = (f: Pick<Filters, 'neverGenres'>): SQL =>
  f.neverGenres ? sql`not ((f.genre_buckets || coalesce(f.kind_buckets, '{}') || coalesce(f.lead_kinds, '{}')) && ${textArray(f.neverGenres)})` : sql`true`;

/** `true` when a film has none of the given never genres. */
export const withoutNeverSql = (never: readonly string[] = []): SQL => neverSql({ neverGenres: never.length ? new Set(never) : null });

/** The intensity ceiling as SQL over `f` and its effective mood row `m` (it mirrors `withinCeiling`). */
function ceilingSql(ceiling: Ceiling): SQL {
  const byGenre =
    ceiling === 'gentle'
      ? sql`f.genre_buckets && ${textArray(FAMILY_GENRES)} and not (f.genre_buckets && ${textArray(INTENSE_GENRES)})`
      : sql`not ('horror' = any(f.genre_buckets))`;
  return sql`(case when m.film_id is not null then (m.intensity - 1) / 4.0 <= ${INTENSITY_MAX[ceiling]} else ${byGenre} end)`;
}

/** A country or language limit as SQL over `f` (it mirrors `meetsOrigin`). */
function originSql({ kind, codes }: OriginLimit): SQL {
  const own = sql.raw(kind.startsWith('country') ? 'f.country_codes' : 'f.language_codes');
  const match = sql`${own} && ${textArray(codes)}`;
  return kind.endsWith('_in') ? match : sql`cardinality(${own}) > 0 and not (${match})`;
}

/** The engine's hard filters as SQL (they mirror `passesFilters`). */
export function filterSql(f: Filters): SQL {
  const parts: SQL[] = [suitabilitySql(f), neverSql(f)];
  if (f.ceiling) parts.push(ceilingSql(f.ceiling));
  if (f.maxRuntimeMin != null) parts.push(sql`f.runtime_min <= ${f.maxRuntimeMin}`);
  if (f.afterYear != null) parts.push(sql`f.year > ${f.afterYear}`);
  if (f.beforeYear != null) parts.push(sql`f.year < ${f.beforeYear}`);
  if (f.released) parts.push(releasedSql(f.released));
  if (f.excludeIds.size > 0) parts.push(sql`f.id <> all(${textArray(f.excludeIds)})`);
  if (f.onlyIds) parts.push(sql`f.id = any(${textArray(f.onlyIds)})`);
  if (f.excludeDocumentaries) parts.push(sql`not ('documentary' = any(f.genre_buckets))`);
  if (f.requireMood) parts.push(sql`m.film_id is not null`);
  if (f.genres) parts.push(sql`f.genre_buckets && ${textArray(f.genres)}`);
  for (const limit of f.origins) parts.push(originSql(limit));
  if (f.maxPopPct != null) parts.push(sql`f.pop_pct <= ${f.maxPopPct} and f.lane is distinct from 'fresh'`);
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

/** Released inside a window, as SQL over `f` (it mirrors `releasedIn`). */
function releasedSql({ from, to }: ReleaseWindow): SQL {
  return sql`f.release_date between ${from}::date and ${to}::date and to_char(f.release_date, 'MM-DD') <> '01-01'`;
}

/** The films a rule admits: not hidden, with an embedding, and suitable. */
export async function admittedIds(db: Db, rule: Suitability): Promise<Set<string>> {
  const res = await db.execute<{ id: string }>(sql`select f.id from ${FROM} where ${suitabilitySql(rule)} and not f.hidden`);
  return new Set(res.rows.map((r) => r.id));
}

async function selectRows(db: Db, where: SQL): Promise<Candidate[]> {
  const res = await db.execute<FilmRow>(sql`select ${COLUMNS} from ${FROM} where ${where} order by ${BY_QID}`);
  return res.rows.map(toCandidate);
}

/**
 * Exact cosine scan in pgvector for the nearest half and SQL axis distance for the mood half. With
 * a `cache` the similarity scales of reference vectors are measured once and then read from memory.
 */
export function createPgSource(db: Db, cache?: Pick<ScaleCache, 'scales'>): CandidateSource {
  return {
    async candidates(q: CandidateQuery) {
      // Hidden films are never picked; `films(ids)` still resolves them for seeds and marks.
      const where = sql`${filterSql(q.filters)} and not f.hidden`;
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
      return cache ? cache.scales(db, refs, (misses) => measureScales(db, misses)) : measureScales(db, refs);
    },
  };
}

/** The catalog scale of each reference in one query over `film_embedding`, in order. */
async function measureScales(db: Db, refs: readonly ScaleRef[]): Promise<SimilarityScale[]> {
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
}

export interface CatalogOptions {
  /** Apply the admin edits and report hidden films (the server). Off: the raw tables (the evaluation). */
  effective?: boolean;
  /** Leave out titles added by hand in the admin. */
  excludeAdded?: boolean;
}

/** Every embedded film as a candidate, and the mood centroids. */
export async function loadCatalog(
  db: Db,
  opts: CatalogOptions = {},
): Promise<{ films: Candidate[]; centroids: Partial<Record<MoodId, Float32Array>>; hidden: Set<string> }> {
  const where = opts.excludeAdded ? sql`f.id not in (select title_id from admin_title where kind = 'film')` : sql`true`;
  const hidden = new Set<string>();
  const res = opts.effective
    ? await db.execute<FilmRow>(sql`select ${COLUMNS}, f.hidden from ${FROM} where ${where} order by ${BY_QID}`)
    : await db.execute<FilmRow>(sql`select ${COLUMNS} from ${RAW_FROM} where ${where} order by ${BY_QID}`);
  const films = res.rows.map((r) => {
    if (r.hidden) hidden.add(r.id);
    return toCandidate(r);
  });
  const cs = await db.execute<{ mood_id: MoodId; v: string }>(sql`select mood_id, embedding::text as v from mood_centroid`);
  return { films, centroids: Object.fromEntries(cs.rows.map((r) => [r.mood_id, parseVector(r.v)])), hidden };
}

/** Loads every embedded film and the centroids once, then scans them in TypeScript (KTD3 fallback). */
export async function createMemoryBackedSource(db: Db): Promise<CandidateSource> {
  const { films, centroids, hidden } = await loadCatalog(db, { effective: true });
  const source = createMemorySource(films, centroids);
  if (hidden.size === 0) return source;
  // Hidden films stay in the scales and in `films(ids)`, as in the pg source; they are never picked.
  return {
    ...source,
    candidates: (q) => source.candidates({ ...q, filters: { ...q.filters, excludeIds: new Set([...q.filters.excludeIds, ...hidden]) } }),
  };
}

/** The candidate source of a backend; the pg source keeps its scales in `cache` when one is given. */
export async function createCandidateSource(db: Db, backend: VectorBackend = 'pgvector', cache?: ScaleCache): Promise<CandidateSource> {
  return backend === 'memory' ? createMemoryBackedSource(db) : createPgSource(db, cache);
}
