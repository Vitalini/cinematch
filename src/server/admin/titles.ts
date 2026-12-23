import { and, eq, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { GENRE_BUCKETS } from '../../data/wikidata/genres.ts';
import type { Db } from '../../db/client.ts';
import { adminTitle, film, filmMood, TITLE_KINDS, tvSeries, type TagMethod, type TitleKind } from '../../db/schema.ts';
import { textArray } from '../candidates.ts';
import { filmEffective, moodEffective, readOverride, resetOverride, seriesEffective, writeOverride, type OverrideFields } from '../overrides.ts';
import type { Runtime } from '../runtime.ts';
import { byRank, queryIndex } from '../search.ts';
import { goldenFilesOf } from './golden-use.ts';
import { AdminError } from './http.ts';

export const PAGE_SIZE = 50;
export const TITLE_SORTS = ['relevance', 'title', 'year', 'popularity', 'edited'] as const;
const flag = z.enum(['true', 'false']).transform((v) => v === 'true');

export const listQuery = z
  .object({
    q: z.string().trim().max(100).optional(),
    kind: z.enum(TITLE_KINDS).optional(),
    hidden: flag.optional(),
    missingPlot: flag.optional(),
    missingAxes: flag.optional(),
    edited: flag.optional(),
    added: flag.optional(),
    sort: z.enum(TITLE_SORTS).optional(),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
  })
  .strict();
export type ListQuery = z.infer<typeof listQuery>;

export interface TitleRowView {
  kind: TitleKind;
  id: string;
  title: string;
  year: number | null;
  runtimeMin: number | null;
  genres: string[];
  popularity: number;
  hidden: boolean;
  edited: boolean;
  added: boolean;
  /** Films only; null for a series. */
  hasPlot: boolean | null;
  hasAxes: boolean | null;
  hasVector: boolean | null;
  /** How the film's mood axes were made: zero-shot quintiles, the optional API tagger or the tag file; null for a series or a film without axes. */
  axesMethod: TagMethod | null;
  editedAt: string | null;
}

type Row = {
  kind: TitleKind;
  id: string;
  title: string;
  year: number | null;
  runtime_min: number | null;
  genre_buckets: string[];
  popularity: number;
  hidden: boolean;
  edited: boolean;
  added: boolean;
  has_plot: boolean | null;
  has_axes: boolean | null;
  has_vector: boolean | null;
  axes_method: TagMethod | null;
  edited_at: string | null;
};

/** Films and series in one shape, with the admin edits applied. */
const TITLES = sql`(
  select 'film' as kind, f.id, f.title, f.year, f.runtime_min, f.genre_buckets, f.sitelinks as popularity, f.hidden, f.edited,
    a.title_id is not null as added, coalesce(t.text_quality = 'full', false) as has_plot, m.film_id is not null as has_axes,
    e.film_id is not null as has_vector, m.method as axes_method, o.updated_at as edited_at
  from ${filmEffective} f left join film_text t on t.film_id = f.id left join film_mood m on m.film_id = f.id
    left join film_embedding e on e.film_id = f.id
    left join title_override o on o.kind = 'film' and o.title_id = f.id left join admin_title a on a.kind = 'film' and a.title_id = f.id
  union all
  select 'series', s.id, s.title, s.start_year, s.episode_runtime_min, s.genre_buckets, s.sitelinks, s.hidden, s.edited,
    a.title_id is not null, null, null, null, null, o.updated_at
  from ${seriesEffective} s
    left join title_override o on o.kind = 'series' and o.title_id = s.id left join admin_title a on a.kind = 'series' and a.title_id = s.id
) x`;

const BY_QID = sql.raw('substring(x.id from 2)::bigint');
const ORDER: Record<Exclude<ListQuery['sort'], undefined | 'relevance'>, SQL> = {
  title: sql`lower(x.title), r.rank, ${BY_QID}`,
  year: sql`x.year desc nulls last, ${BY_QID}`,
  popularity: sql`x.popularity desc, ${BY_QID}`,
  edited: sql`x.edited_at desc nulls last, ${BY_QID}`,
};

const toView = (r: Row): TitleRowView => ({
  kind: r.kind,
  id: r.id,
  title: r.title,
  year: r.year,
  runtimeMin: r.runtime_min,
  genres: r.genre_buckets,
  popularity: r.popularity,
  hidden: r.hidden,
  edited: r.edited,
  added: r.added,
  hasPlot: r.has_plot,
  hasAxes: r.has_axes,
  hasVector: r.has_vector,
  axesMethod: r.axes_method,
  editedAt: r.edited_at == null ? null : new Date(r.edited_at).toISOString(),
});

/**
 * One page of titles. A name search goes through the title index (hidden titles included), then
 * the filters apply to those ids in relevance order; without a search, relevance means popularity.
 */
export async function listTitles(rt: Runtime, q: ListQuery): Promise<{ total: number; page: number; pageSize: number; rows: TitleRowView[] }> {
  const where: SQL[] = [sql`true`];
  let ids: string[] | null = null;
  if (q.q) {
    ids = queryIndex(await rt.searchIndex(), q.q, { limit: 1000, includeHidden: true }).map((h) => h.id);
    if (ids.length === 0) return { total: 0, page: q.page, pageSize: PAGE_SIZE, rows: [] };
    where.push(sql`x.id = any(${textArray(ids)})`);
  }
  if (q.kind) where.push(sql`x.kind = ${q.kind}`);
  if (q.hidden != null) where.push(sql`x.hidden = ${q.hidden}`);
  if (q.edited != null) where.push(sql`x.edited = ${q.edited}`);
  if (q.added != null) where.push(sql`x.added = ${q.added}`);
  if (q.missingPlot) where.push(sql`x.kind = 'film' and not x.has_plot`);
  if (q.missingAxes) where.push(sql`x.kind = 'film' and not x.has_axes`);
  const cond = sql.join(where, sql` and `);
  const sort = q.sort ?? 'relevance';
  const order = sort === 'relevance' ? (ids ? sql`array_position(${textArray(ids)}, x.id)` : ORDER.popularity) : ORDER[sort];
  // Equal titles follow the popularity order of the search, which only the title index knows.
  const ranks =
    sort === 'title' ? sql`left join unnest(${textArray([...(await rt.searchIndex()).titles].sort(byRank).map((t) => t.id))}) with ordinality r(id, rank) on r.id = x.id` : sql``;
  const [total, rows] = await Promise.all([
    rt.db.execute<{ n: number }>(sql`select count(*)::int as n from ${TITLES} where ${cond}`),
    rt.db.execute<Row>(sql`select x.* from ${TITLES} ${ranks} where ${cond} order by ${order} limit ${PAGE_SIZE} offset ${(q.page - 1) * PAGE_SIZE}`),
  ]);
  return { total: total.rows[0]!.n, page: q.page, pageSize: PAGE_SIZE, rows: rows.rows.map(toView) };
}

const AXES = ['tone', 'pace', 'intensity', 'complexity'] as const;
type Fields = { title: string; year: number | null; runtimeMin: number | null; genres: string[]; tone?: number | null; pace?: number | null; intensity?: number | null; complexity?: number | null };

export interface TitleDetail {
  kind: TitleKind;
  id: string;
  /** The ingested values. */
  source: Fields;
  /** The admin values; null fields are not overridden. Null when nothing is overridden or hidden. */
  override: ({ [K in keyof Fields]?: Fields[K] | null } & { hidden: boolean; updatedAt: string }) | null;
  /** What the app shows. */
  effective: Fields & { hidden: boolean };
  coverage: Record<string, boolean>;
  added: boolean;
  /** Profiles that marked the title (film reactions or series marks). */
  marks: number;
  /** Golden files that name the title; such a title cannot be deleted. */
  golden: string[];
}

const axesOf = (m: { tone: number; pace: number; intensity: number; complexity: number } | undefined) =>
  m ? { tone: m.tone, pace: m.pace, intensity: m.intensity, complexity: m.complexity } : { tone: null, pace: null, intensity: null, complexity: null };

export async function titleDetail(db: Db, kind: TitleKind, id: string): Promise<TitleDetail> {
  const o = await readOverride(db, kind, id);
  const [added] = await db.select().from(adminTitle).where(and(eq(adminTitle.kind, kind), eq(adminTitle.titleId, id)));
  let source: Fields;
  let effective: Fields & { hidden: boolean };
  let coverage: Record<string, boolean>;
  let marks: number;
  if (kind === 'film') {
    const [f] = await db.select().from(film).where(eq(film.id, id));
    if (!f) throw new AdminError(404, 'not_found', 'No such film.');
    const [m] = await db.select().from(filmMood).where(eq(filmMood.filmId, id));
    const res = await db.execute<{ title: string; year: number | null; runtime_min: number | null; genre_buckets: string[]; hidden: boolean; tone: number | null; pace: number | null; intensity: number | null; complexity: number | null; plot: boolean; vector: boolean; marks: number }>(sql`
      select f.title, f.year, f.runtime_min, f.genre_buckets, f.hidden, m.tone, m.pace, m.intensity, m.complexity,
        exists (select 1 from film_text t where t.film_id = f.id and t.text_quality = 'full') as plot,
        exists (select 1 from film_embedding e where e.film_id = f.id) as vector,
        (select count(distinct profile_id)::int from reaction r where r.film_id = f.id) as marks
      from ${filmEffective} f left join ${moodEffective} m on m.film_id = f.id where f.id = ${id}`);
    const e = res.rows[0]!;
    source = { title: f.title, year: f.year, runtimeMin: f.runtimeMin, genres: f.genreBuckets, ...axesOf(m) };
    effective = { title: e.title, year: e.year, runtimeMin: e.runtime_min, genres: e.genre_buckets, tone: e.tone, pace: e.pace, intensity: e.intensity, complexity: e.complexity, hidden: e.hidden };
    coverage = { plot: e.plot, vector: e.vector, axes: m != null, runtime: f.runtimeMin != null, cast: f.castQids.length > 0 };
    marks = e.marks;
  } else {
    const [s] = await db.select().from(tvSeries).where(eq(tvSeries.id, id));
    if (!s) throw new AdminError(404, 'not_found', 'No such series.');
    const res = await db.execute<{ title: string; start_year: number | null; episode_runtime_min: number | null; genre_buckets: string[]; hidden: boolean; marks: number }>(sql`
      select s.title, s.start_year, s.episode_runtime_min, s.genre_buckets, s.hidden,
        (select count(*)::int from tv_series_watch w where w.series_id = s.id) as marks
      from ${seriesEffective} s where s.id = ${id}`);
    const e = res.rows[0]!;
    source = { title: s.title, year: s.startYear, runtimeMin: s.episodeRuntimeMin, genres: s.genreBuckets };
    effective = { title: e.title, year: e.start_year, runtimeMin: e.episode_runtime_min, genres: e.genre_buckets, hidden: e.hidden };
    coverage = { episodes: s.episodes != null, seasons: s.seasons != null, episodeRuntime: s.episodeRuntimeMin != null, cast: s.castQids.length > 0 };
    marks = e.marks;
  }
  const override = o
    ? {
        title: o.title,
        year: o.year,
        runtimeMin: o.runtimeMin,
        genres: o.genreBuckets,
        ...(kind === 'film' ? { tone: o.tone, pace: o.pace, intensity: o.intensity, complexity: o.complexity } : {}),
        hidden: o.hidden,
        updatedAt: o.updatedAt.toISOString(),
      }
    : null;
  return { kind, id, source, override, effective, coverage, added: added != null, marks, golden: goldenFilesOf(id) };
}

const maxYear = () => new Date().getUTCFullYear() + 5;
const axis = z.number().int().min(1).max(5).nullable();

export const patchBody = z.union([
  z.object({ reset: z.literal(true) }).strict(),
  z
    .object({
      title: z.string().trim().min(1).max(300).refine((s) => !s.includes('\0'), 'No NUL characters.').nullable(),
      year: z
        .number()
        .int()
        .min(1888)
        .refine((y) => y <= maxYear(), { message: 'The year is too far in the future.' })
        .nullable(),
      runtimeMin: z.number().int().min(1).max(1000).nullable(),
      genres: z.array(z.enum(GENRE_BUCKETS as [string, ...string[]])).min(1).max(12).nullable(),
      tone: axis,
      pace: axis,
      intensity: axis,
      complexity: axis,
      hidden: z.boolean(),
    })
    .partial()
    .strict()
    .refine((b) => Object.keys(b).length > 0, { message: 'Nothing to change.' }),
]);
export type PatchBody = z.infer<typeof patchBody>;

/** Sets or resets overrides (`null` resets one field, `{ reset: true }` all), then refreshes the runtime. */
export async function patchTitle(rt: Runtime, kind: TitleKind, id: string, body: PatchBody): Promise<TitleDetail> {
  await titleDetail(rt.db, kind, id);
  if ('reset' in body) {
    await resetOverride(rt.db, kind, id);
  } else {
    const usesAxes = AXES.some((a) => body[a] !== undefined);
    if (usesAxes && kind === 'series') throw new AdminError(400, 'invalid_request', 'A series has no mood axes.');
    if (usesAxes && AXES.some((a) => body[a] != null)) {
      const [m] = await rt.db.select({ id: filmMood.filmId }).from(filmMood).where(eq(filmMood.filmId, id));
      if (!m) throw new AdminError(400, 'invalid_request', 'This film has no mood axes yet; run "Embed pending titles" first.');
    }
    const { genres, ...rest } = body;
    const patch: Partial<OverrideFields> = { ...rest, ...(genres !== undefined ? { genreBuckets: genres && [...new Set(genres)] } : {}) };
    await writeOverride(rt.db, kind, id, patch);
  }
  await rt.refreshCatalog();
  return titleDetail(rt.db, kind, id);
}

/** Deletes a title with its marks and overrides. A golden-set title answers 409 `golden_title`. */
export async function deleteTitle(rt: Runtime, kind: TitleKind, id: string): Promise<{ deleted: true; marks: number }> {
  const detail = await titleDetail(rt.db, kind, id);
  if (detail.golden.length > 0) throw new AdminError(409, 'golden_title', 'A golden set uses this title. Hide it instead.', { golden: detail.golden });
  await rt.db.transaction(async (tx) => {
    if (kind === 'film') await tx.delete(film).where(eq(film.id, id));
    else await tx.delete(tvSeries).where(eq(tvSeries.id, id));
    await tx.delete(adminTitle).where(and(eq(adminTitle.kind, kind), eq(adminTitle.titleId, id)));
  });
  await resetOverride(rt.db, kind, id);
  await rt.refreshCatalog();
  return { deleted: true, marks: detail.marks };
}
