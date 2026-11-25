import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDb, type DbHandle } from '../../../db/client.ts';
import { loadFixture } from '../../../db/load-fixture.ts';
import { tvSeries } from '../../../db/schema.ts';
import { readStep } from '../../setup-state.ts';
import type { Row, WikidataClient } from '../client.ts';
import { SERIES_GENRE_ROOTS } from '../genres.ts';
import { episodeRuntime, ingestSeries, isSeasonArticle, parseSeriesCore, parseSeriesRelations, pruneSeasonItems, selectSeries } from '../series.ts';
import { SERIES_CLASSES } from '../series-classes.ts';

/** Rows in the shape WDQS returns them, for three real series and one made-up one. */
const POOL: Row[] = [
  { s: 'Q1079', sl: '95', title: 'Breaking Bad', from: '2008-01-20T00:00:00Z' },
  { s: 'Q886', sl: '120', title: 'The Simpsons', from: '1989-12-17T00:00:00Z' },
  { s: 'Q23831', sl: '60', title: 'The Office (American TV series)', from: '2005-03-24T00:00:00Z' },
  { s: 'Q900000009', sl: '60', title: 'A Tied Series', from: '2001-01-01T00:00:00Z' },
];
const CORE: Row[] = [
  { s: 'Q1079', labelEn: 'Breaking Bad', start: '2008-01-20T00:00:00Z', end: '2013-09-29T00:00:00Z', seasons: '5', episodes: '62', runtimes: '', classes: 'Q5398426', imdbId: 'tt0903747', revid: '100' },
  { s: 'Q886', labelEn: 'The Simpsons', start: '1989-12-17T00:00:00Z', seasons: '36', episodes: '790', runtimes: '22|1320', classes: 'Q581714|Q5398426' },
  { s: 'Q23831', labelMul: 'The Office', start: '2005-03-24T00:00:00Z', published: '2005-03-01T00:00:00Z', end: '2025-01-01T00:00:00Z', seasons: '9', runtimes: '22|3', classes: 'Q5398426' },
  { s: 'Q900000009', start: '2001-01-01T00:00:00Z', end: '1999-01-01T00:00:00Z', classes: 'Q1259759|Q11424' },
];
const RELATIONS: Row[] = [
  { s: 'Q1079', kind: 'genre', value: 'Q1366112' },
  { s: 'Q1079', kind: 'genre', value: 'Q172980' },
  { s: 'Q1079', kind: 'cast', value: 'Q23547', ord: '1' },
  { s: 'Q1079', kind: 'cast', value: 'Q1124', ord: '2' },
  { s: 'Q886', kind: 'genre', value: 'Q170238' },
  { s: 'Q886', kind: 'voice', value: 'Q103939', ord: '1' },
  { s: 'Q886', kind: 'voice', value: 'Q3017', ord: '2' },
  { s: 'Q23831', kind: 'cast', value: 'Q310394' },
  { s: 'Q23831', kind: 'voice', value: 'Q999' },
  { s: 'Q23831', kind: 'genre', value: 'not-a-qid' },
];

function fakeClient(): WikidataClient & { queries: string[] } {
  const queries: string[] = [];
  const has = (q: string, id: string) => q.includes(`wd:${id} `) || q.includes(`wd:${id} }`);
  const labels: Record<string, string> = { ...SERIES_CLASSES, ...Object.assign({}, ...Object.values(SERIES_GENRE_ROOTS)), Q23547: 'Bryan Cranston', Q1124: 'Aaron Paul', Q103939: 'Dan Castellaneta', Q3017: 'Julie Kavner', Q310394: 'Steve Carell', Q1366112: 'drama television series', Q170238: 'sitcom' };
  return {
    queries,
    stats: { requests: 0, cacheHits: 0, rateLimited: 0 },
    async query(q) {
      queries.push(q);
      if (q.includes('FILTER NOT EXISTS')) return [{ s: 'Q5', sl: '200' }];
      if (q.includes('wikibase:sitelinks ?sl')) return q.includes('"2000-01-01') ? POOL : [];
      if (q.includes('VALUES ?root')) {
        const tv = [{ root: 'Q1366112', genre: 'Q1366112' }, { root: 'Q170238', genre: 'Q170238' }];
        // The western root is a film root: only the full closure reaches it.
        return q.includes('wd:Q172980') ? [...tv, { root: 'Q172980', genre: 'Q172980' }] : tv;
      }
      if (q.includes('VALUES ?item')) return Object.entries(labels).filter(([id]) => has(q, id)).map(([item, labelEn]) => ({ item, labelEn }));
      if (q.includes('?runtimes')) return CORE.filter((r) => has(q, r.s!));
      if (q.includes('BIND("voice"')) return RELATIONS.filter((r) => has(q, r.s!));
      throw new Error(`unexpected query: ${q.slice(0, 80)}`);
    },
  };
}

describe('series parsers', () => {
  it('reads the core facts, the minute runtimes in range and the series classes', () => {
    const core = parseSeriesCore(CORE);
    expect(core.get('Q1079')).toMatchObject({ title: 'Breaking Bad', startYear: 2008, endYear: 2013, seasons: 5, episodes: 62, episodeRuntimeMin: null, classes: ['Q5398426'], imdbId: 'tt0903747', wdRevid: 100 });
    // 1320 minutes is a whole season, 3 minutes a clip: both out of range.
    expect(core.get('Q886')).toMatchObject({ episodeRuntimeMin: 22, endYear: null, classes: ['Q581714', 'Q5398426'] });
    expect(core.get('Q23831')).toMatchObject({ title: 'The Office', startYear: 2005, episodes: null, seasons: 9, episodeRuntimeMin: 22 });
    // An end before the start is dropped; a class outside the series list is ignored.
    expect(core.get('Q900000009')).toMatchObject({ title: null, endYear: null, classes: ['Q1259759'] });
  });

  it('takes the lower middle of several runtimes', () => {
    expect(episodeRuntime('44|22|60')).toBe(44);
    expect(episodeRuntime('30|60')).toBe(30);
    expect(episodeRuntime('4|181')).toBeNull();
    expect(episodeRuntime(undefined)).toBeNull();
  });

  it('uses voice actors only when no cast is listed', () => {
    const rel = parseSeriesRelations(RELATIONS);
    expect(rel.get('Q1079')).toEqual({ genreQids: ['Q172980', 'Q1366112'], castQids: ['Q23547', 'Q1124'] });
    expect(rel.get('Q886')!.castQids).toEqual(['Q103939', 'Q3017']);
    expect(rel.get('Q23831')).toEqual({ genreQids: [], castQids: ['Q310394'] });
  });

  it('selects by sitelinks, then QID, and skips stored films', () => {
    const pool = POOL.map((r) => ({ id: r.s!, sitelinks: Number(r.sl), enwikiTitle: r.title! }));
    expect(selectSeries(pool, new Set(), 3).map((e) => e.id)).toEqual(['Q886', 'Q1079', 'Q23831']);
    expect(selectSeries(pool, new Set(['Q886']), 2).map((e) => e.id)).toEqual(['Q1079', 'Q23831']);
    const season = { id: 'Q23971551', sitelinks: 999, enwikiTitle: 'Twin Peaks season 3' };
    expect(selectSeries([...pool, season], new Set(), 1).map((e) => e.id)).toEqual(['Q886']);
  });

  it('knows a season article by its English title', () => {
    for (const title of ['Twin Peaks season 3', 'The X-Files season 10', 'Fargo (season 2)']) expect(isSeasonArticle(title), title).toBe(true);
    for (const title of ['Twin Peaks', 'Seasons', 'The Four Seasons (TV series)', 'Season 25: Behind the Scenes', null]) expect(isSeasonArticle(title), String(title)).toBe(false);
  });
});

describe('ingestSeries', () => {
  let h: DbHandle;
  beforeEach(async () => {
    h = await openDb('memory:');
  });
  afterEach(async () => {
    await h.close();
  });

  const checksum = async (table: string, where = sql``) => {
    const res = await h.db.execute<{ n: number; h: string }>(sql`select count(*)::int as n, md5(string_agg(x::text, ',' order by x.id)) as h from ${sql.identifier(table)} x ${where}`);
    return res.rows[0];
  };

  it('writes the series and leaves every stored film, person and genre row as it was', async () => {
    await loadFixture(h.db);
    // A stored person with another name: the series step must not rename them.
    await h.db.execute(sql`insert into person (id, name) values ('Q23547', 'Stored Name') on conflict do nothing`);
    await h.db.execute(sql`insert into genre (id, label, bucket) values ('Q170238', 'stored label', 'drama')`);
    const before = { film: await checksum('film'), person: await checksum('person'), genre: await checksum('genre') };
    const personIds = (await h.db.execute<{ id: string }>(sql`select id from person`)).rows.map((r) => r.id);

    const result = await ingestSeries(h.db, fakeClient(), { target: 12, now: () => new Date('2026-11-25T00:00:00Z'), fromYear: 2000, toYear: 2010 });
    expect(result.series).toBe(3);

    expect(await checksum('film')).toEqual(before.film);
    expect(await checksum('person', sql`where id in ${personIds}`)).toEqual(before.person);
    expect(await checksum('genre', sql`where id = 'Q170238'`)).toEqual(before.genre);

    const rows = await h.db.select().from(tvSeries);
    expect(rows.map((r) => r.id).sort()).toEqual(['Q1079', 'Q23831', 'Q886']);
    const simpsons = rows.find((r) => r.id === 'Q886')!;
    expect(simpsons).toMatchObject({ primaryGenre: 'animation', castQids: ['Q103939', 'Q3017'], sitelinks: 120, catalogVersion: 'wd-2026-11-25' });
    expect(simpsons.genreBuckets).toEqual(expect.arrayContaining(['animation', 'comedy']));
    // A TV genre decides the primary genre before a film genre that ties with it.
    expect(rows.find((r) => r.id === 'Q1079')).toMatchObject({ genreBuckets: ['drama', 'western'], primaryGenre: 'drama' });

    expect(await readStep(h.db, 'series')).toMatchObject({
      status: 'done',
      counts: { target: 12, series: 3, with_episodes: 2, with_seasons: 3, with_episode_runtime: 2, with_cast: 3, with_genre_bucket: 2, untyped_above_min_sitelinks: 1 },
    });
  });

  it('prunes stored season items with their watch marks and keeps every other series', async () => {
    await loadFixture(h.db);
    await h.db.insert(tvSeries).values({ id: 'Q23971551', title: 'Twin Peaks', enwikiTitle: 'Twin Peaks season 3' });
    const profile = (await h.db.execute<{ id: string }>(sql`insert into profile default values returning id`)).rows[0]!.id;
    await h.db.execute(sql`insert into tv_series_watch (profile_id, series_id) values (${profile}, 'Q23971551')`);
    const before = await checksum('tv_series', sql`where id <> 'Q23971551'`);

    expect(await pruneSeasonItems(h.db)).toEqual(['Q23971551']);
    expect(await checksum('tv_series')).toEqual(before);
    expect((await h.db.execute(sql`select 1 from tv_series_watch`)).rows).toEqual([]);
    expect(await pruneSeasonItems(h.db)).toEqual([]);
  });

  it('fails before it writes anything when a class label changed', async () => {
    const client = fakeClient();
    const original = client.query.bind(client);
    client.query = async (q) => (q.includes('VALUES ?item') && q.includes('wd:Q1259759') ? (await original(q)).map((r) => (r.item === 'Q1259759' ? { ...r, labelEn: 'mini series' } : r)) : original(q));
    await expect(ingestSeries(h.db, client, { target: 12 })).rejects.toThrow(/Q1259759/);
    expect(await h.db.select().from(tvSeries)).toEqual([]);
  });
});
