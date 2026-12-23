import { inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../../db/client.ts';
import { loadFixtureCatalog } from '../../../db/fixture-catalog.ts';
import { adminTitle, film, profile, reaction, titleOverride } from '../../../db/schema.ts';
import { createPgSource } from '../../candidates.ts';
import { writeOverride } from '../../overrides.ts';
import { createRuntime, type Runtime } from '../../runtime.ts';
import { queryIndex } from '../../search.ts';
import { goldenUse } from '../golden-use.ts';
import { overview } from '../overview.ts';
import { deleteTitle, listQuery, listTitles, patchBody, patchTitle, titleDetail, type ListQuery } from '../titles.ts';

const stubEmbedder: Embedder = { model: 'stub', dim: EMBEDDING_DIM, embed: async (texts) => texts.map(() => new Float32Array(EMBEDDING_DIM)) };
let h: DbHandle;
let rt: Runtime;
const PRISONERS = 'Q3404003';

beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
  // Thirty more series, so the list has more than one page.
  await h.db.execute(sql`insert into tv_series (id, title, sitelinks) select 'Q99800' || g, 'Extra series ' || g, 1 from generate_series(10, 39) g`);
  rt = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: 'test-secret-test-secret-test-secret', loadEmbedder: async () => stubEmbedder });
}, 60_000);
afterAll(async () => {
  await h.close();
});
beforeEach(async () => {
  await h.db.delete(titleOverride);
  await h.db.delete(adminTitle);
});

const list = (q: Record<string, string> = {}) => listTitles(rt, listQuery.parse(q) as ListQuery);
const counts = async () => (await h.db.execute<{ films: number; series: number }>(sql`select (select count(*)::int from film) as films, (select count(*)::int from tv_series) as series`)).rows[0]!;

describe('the titles list', () => {
  it('filters by each flag alone and combined', async () => {
    const { films, series } = await counts();
    expect((await list({ kind: 'film' })).total).toBe(films);
    expect((await list({ kind: 'series' })).total).toBe(series);
    await writeOverride(h.db, 'film', PRISONERS, { hidden: true });
    await writeOverride(h.db, 'film', 'Q190525', { runtimeMin: 100 });
    await h.db.insert(adminTitle).values({ kind: 'film', titleId: 'Q190525', input: 'qid' });
    expect((await list({ hidden: 'true' })).rows.map((r) => r.id)).toEqual([PRISONERS]);
    expect((await list({ edited: 'true' })).rows.map((r) => r.id)).toEqual(['Q190525']);
    expect((await list({ added: 'true', edited: 'true', kind: 'film' })).rows.map((r) => r.id)).toEqual(['Q190525']);
    expect((await list({ added: 'true', hidden: 'true' })).total).toBe(0);
    const noAxes = (await h.db.execute<{ n: number }>(sql`select count(*)::int as n from film f where not exists (select 1 from film_mood m where m.film_id = f.id)`)).rows[0]!.n;
    expect((await list({ missingAxes: 'true' })).total).toBe(noAxes);
    const noPlot = (await h.db.execute<{ n: number }>(sql`select count(*)::int as n from film f where not exists (select 1 from film_text t where t.film_id = f.id and t.text_quality = 'full')`)).rows[0]!.n;
    expect((await list({ missingPlot: 'true' })).total).toBe(noPlot);
  });

  it('sorts films with equal titles as the search does, not by id', async () => {
    const copies = [
      { id: 'Q99900001', title: 'Zyzzyva Twins', sitelinks: 41, quality: 0.6 },
      { id: 'Q99900002', title: 'Zyzzyva Twins', sitelinks: 43, quality: 0.6 },
      { id: 'Q99900003', title: 'Zyzzyva Twins', sitelinks: 42, quality: 0.8 },
    ];
    await h.db.insert(film).values(copies);
    await h.db.insert(adminTitle).values(copies.map((c) => ({ kind: 'film' as const, titleId: c.id, input: 'qid' as const })));
    rt.invalidateIndex();
    try {
      expect((await list({ sort: 'title', added: 'true' })).rows.map((r) => r.id)).toEqual(['Q99900003', 'Q99900002', 'Q99900001']);
    } finally {
      await h.db.delete(film).where(inArray(film.id, copies.map((c) => c.id)));
      rt.invalidateIndex();
    }
  });

  it('sorts by each key with ties broken by id, and pages by 50', async () => {
    const byTitle = (await list({ sort: 'title', kind: 'series' })).rows.map((r) => r.title.toLowerCase());
    expect(byTitle).toEqual([...byTitle].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
    const years = (await list({ sort: 'year', kind: 'film' })).rows.map((r) => r.year ?? -1);
    expect(years).toEqual([...years].sort((a, b) => b - a));
    const pop = (await list({ sort: 'popularity' })).rows;
    for (let i = 1; i < pop.length; i++) {
      const [a, b] = [pop[i - 1]!, pop[i]!];
      expect(a.popularity > b.popularity || (a.popularity === b.popularity && Number(a.id.slice(1)) < Number(b.id.slice(1)))).toBe(true);
    }
    await writeOverride(h.db, 'film', PRISONERS, { title: 'Edited later' });
    expect((await list({ sort: 'edited' })).rows[0]!.id).toBe(PRISONERS);
    const all = await list({ sort: 'popularity' });
    expect(all.rows).toHaveLength(50);
    const page2 = await list({ sort: 'popularity', page: '2' });
    expect(page2.rows.length).toBe(all.total - 50);
    expect(page2.rows[0]!.id).not.toBe(all.rows[49]!.id);
  });

  it('finds a hidden title by name', async () => {
    await writeOverride(h.db, 'film', PRISONERS, { hidden: true });
    rt.invalidateIndex();
    expect(queryIndex(await rt.searchIndex(), 'prisoners', { limit: 5 }).map((x) => x.id)).not.toContain(PRISONERS);
    expect((await list({ q: 'prisoners' })).rows[0]).toMatchObject({ id: PRISONERS, hidden: true });
  });
});

describe('the title editor', () => {
  it('resets one field with null and every field with reset', async () => {
    await patchTitle(rt, 'film', PRISONERS, { runtimeMin: 80, title: 'Captives' });
    const one = await patchTitle(rt, 'film', PRISONERS, { runtimeMin: null });
    expect(one.override).toMatchObject({ title: 'Captives', runtimeMin: null });
    expect(one.effective).toMatchObject({ title: 'Captives', runtimeMin: one.source.runtimeMin });
    const all = await patchTitle(rt, 'film', PRISONERS, { reset: true });
    expect(all.override).toBeNull();
    expect((await h.db.select().from(titleOverride)).length).toBe(0);
  });

  it('validates a patch', async () => {
    for (const bad of [{ year: 1700 }, { runtimeMin: 0 }, { genres: ['cartoons'] }, { tone: 6 }, { title: '' }, {}, { other: 1 }]) {
      expect(patchBody.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
    await expect(patchTitle(rt, 'series', 'Q1079', { tone: 2 })).rejects.toMatchObject({ status: 400 });
  });

  it('refuses to delete a golden-set film', async () => {
    const golden = [...goldenUse().keys()].find((id) => id === 'Q190525' || id === 'Q20382729');
    expect(golden).toBeDefined();
    await expect(deleteTitle(rt, 'film', golden!)).rejects.toMatchObject({ status: 409, code: 'golden_title' });
  });

  it('deletes another film with its marks and override, and drops it from the index', async () => {
    const id = (await h.db.execute<{ id: string }>(sql`select id from film order by sitelinks limit 50`)).rows.map((r) => r.id).find((x) => !goldenUse().has(x))!;
    const [p] = await h.db.insert(profile).values({}).returning();
    await h.db.insert(reaction).values({ profileId: p!.id, filmId: id, kind: 'love' });
    await writeOverride(h.db, 'film', id, { runtimeMin: 99 });
    const title = (await titleDetail(h.db, 'film', id)).source.title;
    expect(await deleteTitle(rt, 'film', id)).toEqual({ deleted: true, marks: 1 });
    expect((await h.db.execute(sql`select 1 from reaction where film_id = ${id}`)).rows).toHaveLength(0);
    expect((await h.db.select().from(titleOverride)).length).toBe(0);
    expect(queryIndex(await rt.searchIndex(), title, { limit: 5 }).map((x) => x.id)).not.toContain(id);
  });
});

describe('the overview', () => {
  it('matches direct counts', async () => {
    await writeOverride(h.db, 'film', PRISONERS, { hidden: true, runtimeMin: 90 });
    const o = await overview(rt);
    const c = await counts();
    expect(o.counts).toMatchObject({ films: c.films, series: c.series });
    expect(o.admin).toEqual({ hidden: 1, edited: 1, added: 0 });
    const n = (await h.db.execute<{ a: number; r: number }>(sql`select (select count(*)::int from film_mood) as a, (select count(*)::int from film where runtime_min is not null) as r`)).rows[0]!;
    expect(o.coverage.films.axes).toBe(Math.round((1000 * n.a) / c.films) / 10);
    expect(o.coverage.films.runtime).toBe(Math.round((1000 * n.r) / c.films) / 10);
    for (const v of [...Object.values(o.coverage.films), ...Object.values(o.coverage.series)]) expect(v).toBeGreaterThanOrEqual(0);
  });
});
