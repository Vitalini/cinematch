import { readFileSync } from 'node:fs';
import { asc, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDb, type DbHandle } from '../../../db/client.ts';
import { film, genre, person } from '../../../db/schema.ts';
import { readStep } from '../../setup-state.ts';
import { QueryTimeoutError, type Row, type WikidataClient } from '../client.ts';
import { ingest, upsertFilms } from '../ingest.ts';
import { reconcile } from '../reconcile.ts';

const recorded = JSON.parse(readFileSync(new URL('./fixtures/wdqs-recorded.json', import.meta.url), 'utf8')) as Record<string, Row[]>;

const OLD_FILM = 'Q900000001';
const SHORT_FILM = 'Q900000002';

/** Pool rows: the five recorded films plus one too short and one first released before 1920. */
const POOL: Row[] = [
  { film: 'Q127367', sl: '97', title: 'The Lord of the Rings: The Fellowship of the Ring', dur: '178' },
  { film: 'Q17738', sl: '95', title: 'Star Wars (film)', dur: '121' },
  { film: 'Q105598', sl: '78', title: 'Die Hard', dur: '131' },
  { film: 'Q20382729', sl: '66', title: 'Arrival (film)', dur: '116' },
  { film: 'Q27590871', sl: '41', title: 'Paddington 2', dur: '103' },
  { film: SHORT_FILM, sl: '99', title: 'A Short Film', dur: '45' },
  { film: OLD_FILM, sl: '98', title: 'An Old Film', dur: '90' },
];

/** Answers each query kind from the recorded responses, filtered to the requested QIDs. */
function fakeClient(opts: { timeoutOnWideWindows?: boolean; timeoutOnLabelsOver?: number } = {}): WikidataClient & { queries: string[] } {
  const queries: string[] = [];
  const pick = (rows: Row[], q: string, key: string) => rows.filter((r) => q.includes(`wd:${r[key]} `) || q.includes(`wd:${r[key]} }`));
  return {
    queries,
    stats: { requests: 0, cacheHits: 0, rateLimited: 0 },
    async query(q) {
      queries.push(q);
      if (q.includes('wikibase:sitelinks ?sl')) {
        const [from, to] = [...q.matchAll(/"(\d{4})-01-01/g)].map((m) => Number(m[1]));
        if (opts.timeoutOnWideWindows && to! - from! > 5) throw new QueryTimeoutError('deadline');
        return from! <= 2000 && 2000 < to! ? POOL : [];
      }
      if (q.includes('VALUES ?root')) return recorded.closure!;
      if (q.includes('VALUES ?animatedClass')) return [];
      if (q.includes('?labelEn') && q.includes('VALUES ?item')) {
        if (opts.timeoutOnLabelsOver && q.split('wd:').length - 1 > opts.timeoutOnLabelsOver) throw new QueryTimeoutError('deadline');
        return pick(recorded.labels!, q, 'item');
      }
      if (q.includes('BIND("genre"')) return pick(recorded.relations!, q, 'film');
      if (q.includes('p:P166')) return pick(recorded.awards!, q, 'film');
      if (q.includes('p:P495')) return pick(recorded.origins!, q, 'film');
      if (q.includes('p:P444')) return pick(recorded.reviews!, q, 'film');
      if (q.includes('?firstDate')) {
        const rows = pick(recorded.core!, q, 'film');
        if (q.includes(`wd:${OLD_FILM}`)) rows.push({ film: OLD_FILM, labelEn: 'An Old Film', firstDate: '1915-02-08T00:00:00Z' });
        return rows;
      }
      throw new Error(`unexpected query: ${q.slice(0, 80)}`);
    },
  };
}

const now = () => new Date('2026-11-15T00:00:00Z');
let h: DbHandle;

beforeEach(async () => {
  h = await openDb('memory:');
});

afterEach(async () => {
  await h.close();
});

describe('ingest', () => {
  it('keeps the top films by sitelinks and fills every column', async () => {
    const result = await ingest(h.db, fakeClient(), { target: 4, now });
    expect(result).toMatchObject({ films: 4, pool: 6, catalogVersion: 'wd-2026-11-15' });

    const rows = await h.db.select().from(film).orderBy(asc(film.id));
    expect(rows.map((r) => r.id).sort()).toEqual(['Q105598', 'Q127367', 'Q17738', 'Q20382729'].sort());

    const dieHard = rows.find((r) => r.id === 'Q105598')!;
    expect(dieHard).toMatchObject({
      title: 'Die Hard',
      enwikiTitle: 'Die Hard',
      year: 1988,
      releaseDate: '1988-01-01',
      runtimeMin: 131,
      mpaRating: 'R',
      minAge: 17,
      imdbId: 'tt0095016',
      tmdbId: 562,
      seriesQid: 'Q2716420',
      sitelinks: 78,
      catalogVersion: 'wd-2026-11-15',
      criticScores: [
        { source: 'rotten_tomatoes', value: 0.94 },
        { source: 'metacritic', value: 0.72 },
      ],
    });
    expect(dieHard.genreBuckets.length).toBeGreaterThan(0);
    expect(dieHard.primaryGenre).toBeTruthy();
    expect(dieHard.directorQids.length).toBe(1);
    expect(dieHard.castQids.length).toBeGreaterThan(0);
    expect(dieHard.awardWins).toBeGreaterThan(0);
    expect(dieHard.wdRevid).toBeGreaterThan(0);
    expect(dieHard.fetchedAt).toBeInstanceOf(Date);
    expect(rows.find((r) => r.id === 'Q17738')!.franchiseQid).toBe('Q462');
    expect(rows.map((r) => [r.id, r.countryCodes, r.languageCodes])).toEqual([
      ['Q105598', ['US'], ['de', 'en']],
      ['Q127367', ['NZ', 'US'], ['en']],
      ['Q17738', ['US'], ['en']],
      ['Q20382729', ['US'], ['en']],
    ]);

    expect((await h.db.select().from(person)).length).toBeGreaterThan(5);
    expect((await h.db.select().from(genre)).length).toBeGreaterThan(0);
    expect(await readStep(h.db, 'ingest')).toMatchObject({ status: 'done', counts: { target: 4, films: 4 } });
  });

  it('passes reconcile for the requested sample size', async () => {
    await ingest(h.db, fakeClient(), { target: 4, now });
    const lines = await reconcile(h.db);
    expect(lines.map((l) => [l.label, l.ok])).toEqual([
      ['films >= 4', true],
      ['runtime present', true],
      ['title and year present', true],
      ['genre_buckets present >= 95%', true],
      ['ingest step done', true],
    ]);
  });

  it('keeps films from a larger earlier run, and drops them only when asked to prune', async () => {
    const ids = async () => (await h.db.select({ id: film.id }).from(film)).map((r) => r.id).sort();
    await ingest(h.db, fakeClient(), { target: 5, now });
    const five = await ids();
    expect(five).toHaveLength(5);

    await ingest(h.db, fakeClient(), { target: 2, now });
    expect(await ids()).toEqual(five);

    // A film that `fresh:refresh` added belongs to no selection of the ingest.
    await h.db.update(film).set({ lane: 'fresh' }).where(eq(film.id, 'Q27590871'));
    await ingest(h.db, fakeClient(), { target: 2, now, prune: true });
    expect(await ids()).toEqual(['Q127367', 'Q17738', 'Q27590871']);
  });

  it('keeps a stored precise date when the new one names only its year', async () => {
    const dates = async (stored: string, incoming: string) => {
      const [row] = await h.db.select().from(film).where(eq(film.id, 'Q17738'));
      await h.db.update(film).set({ releaseDate: stored }).where(eq(film.id, 'Q17738'));
      await upsertFilms(h.db, [{ ...row!, releaseDate: incoming }]);
      return (await h.db.select({ d: film.releaseDate }).from(film).where(eq(film.id, 'Q17738')))[0]!.d;
    };
    await ingest(h.db, fakeClient(), { target: 2, now });
    expect(await dates('2025-10-02', '2025-01-01')).toBe('2025-10-02');
    expect(await dates('2025-10-02', '2024-01-01')).toBe('2024-01-01');
    expect(await dates('2025-10-02', '2025-09-12')).toBe('2025-09-12');
    expect(await dates('2025-01-01', '2025-09-12')).toBe('2025-09-12');
  });

  it('splits a pool window that hits the server deadline', async () => {
    const client = fakeClient({ timeoutOnWideWindows: true });
    const result = await ingest(h.db, client, { target: 4, now, fromYear: 1970, toYear: 2010 });
    expect(result.films).toBe(4);
    const poolQueries = client.queries.filter((q) => q.includes('wikibase:sitelinks ?sl'));
    expect(poolQueries.length).toBeGreaterThan(2);
  });

  it('splits a label lookup that hits the server deadline', async () => {
    await ingest(h.db, fakeClient(), { target: 4, now });
    const names = await h.db.select().from(person).orderBy(asc(person.id));
    await h.db.delete(person);
    await ingest(h.db, fakeClient({ timeoutOnLabelsOver: 3 }), { target: 4, now });
    expect(await h.db.select().from(person).orderBy(asc(person.id))).toEqual(names);
  });

  it('fails loudly when a property returns nothing', async () => {
    const client = fakeClient();
    const original = client.query.bind(client);
    client.query = async (q) => (q.includes('p:P444') ? [] : original(q));
    await expect(ingest(h.db, client, { target: 4, now })).rejects.toThrow(/P444 review score/);
  });
});
