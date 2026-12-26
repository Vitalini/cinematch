import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { ESLint } from 'eslint';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FilmCard } from '../../../components/FilmCard.tsx';
import { openDb, type DbHandle } from '../../../db/client.ts';
import { loadFixtureCatalog } from '../../../db/fixture-catalog.ts';
import { film, profile, reaction, tmdbDisplay, tmdbWatch } from '../../../db/schema.ts';
import { removeServerMarker, writeServerMarker } from '../../../db/server-marker.ts';
import { byTitle, fixtureVector, input } from '../../../engine/__tests__/fixture-source.ts';
import { recommend } from '../../../engine/recommend.ts';
import type { CandidateSource, RecommendInput } from '../../../engine/types.ts';
import { fromRoot } from '../../../paths.ts';
import { createMemoryBackedSource, createPgSource } from '../../../server/candidates.ts';
import { filmViews, tmdbShown } from '../../../server/films.ts';
import { loadProfile } from '../../../server/profile.ts';
import { rebuildTaste } from '../../../server/reactions.ts';
import { recommendForProfile } from '../../../server/recommend-service.ts';
import { createRuntime } from '../../../server/runtime.ts';
import { EMBEDDING_DIM, type Embedder } from '../../embed/model.ts';
import { RateLimitError } from '../../wikidata/client.ts';
import { createTmdbClient, tmdbImagePath } from '../client.ts';
import { enrichCommand, enrichTmdb, skipReason } from '../enrich.ts';
import { purgeCommand, purgeTmdb } from '../purge.ts';
import { parseWatch, WATCH_REGIONS } from '../watch.ts';

/** The watch part of a body, with made-up services: a film with an odd id has none. */
const watchPart = (id: number) => ({ id, results: id % 2 ? {} : { CA: { link: `https://www.themoviedb.org/movie/${id}/watch?locale=CA`, flatrate: [{ provider_id: 1, provider_name: 'Service A', logo_path: '/logo.jpg' }] } } });
/** A TMDB movie body as the client reads it. Values are made up for the tests. */
const movieBody = (id: number) => ({ 'watch/providers': watchPart(id), id, title: `Movie ${id}`, poster_path: `/poster-${id}.jpg`, backdrop_path: id % 2 ? null : `/backdrop-${id}.jpg`, vote_average: 5 + (id % 40) / 10, vote_count: 100 + id });

interface Call {
  url: string;
  auth: string | null;
}

/** A fetch that answers from a script of statuses, then with a movie body per id. */
function mockFetch(script: Array<{ status: number; headers?: Record<string, string> }> = [], known?: ReadonlySet<number>, body: (id: number) => object = movieBody) {
  const calls: Call[] = [];
  const fn = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, auth: new Headers(init?.headers).get('authorization') });
    const step = script.shift();
    if (step && step.status !== 200) return new Response('{}', { status: step.status, headers: step.headers });
    const id = Number(new URL(u).pathname.split('/').pop());
    if (known && !known.has(id)) return new Response('{"status_code":34}', { status: 404 });
    return Response.json(body(id));
  }) as typeof fetch;
  return { fn, calls };
}

/** A virtual clock: sleeping moves time forward. */
function clock() {
  let t = 1_000_000;
  const sleeps: number[] = [];
  return {
    now: () => t,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      t += ms;
    },
    sleeps,
  };
}

describe('TMDB client', () => {
  it('sends the token as a bearer token and maps the display fields', async () => {
    const f = mockFetch();
    const c = clock();
    const client = createTmdbClient({ token: 'test-token', fetch: f.fn, ...c });
    expect(await client.movie(603)).toEqual({ posterPath: '/poster-603.jpg', backdropPath: null, voteAverage: 5 + 3 / 10, voteCount: 703, watch: {} });
    expect(f.calls[0]).toEqual({ url: 'https://api.themoviedb.org/3/movie/603?append_to_response=watch/providers', auth: 'Bearer test-token' });
  });

  it('keeps to 20 requests per second', async () => {
    const f = mockFetch();
    const c = clock();
    const client = createTmdbClient({ token: 't', fetch: f.fn, ...c });
    await Promise.all([1, 2, 3, 4, 5].map((id) => client.movie(id)));
    expect(f.calls).toHaveLength(5);
    expect(c.sleeps).toEqual([50, 50, 50, 50]);
  });

  it('waits for Retry-After on 429 and stops after three in a row', async () => {
    const f = mockFetch([{ status: 429, headers: { 'retry-after': '2' } }]);
    const c = clock();
    const client = createTmdbClient({ token: 't', fetch: f.fn, ...c });
    expect(await client.movie(7)).not.toBeNull();
    expect(c.sleeps).toContain(2000);
    expect(client.stats.rateLimited).toBe(1);

    const always = mockFetch([{ status: 429 }, { status: 429 }, { status: 429 }]);
    const stopped = createTmdbClient({ token: 't', fetch: always.fn, ...clock() });
    await expect(stopped.movie(8)).rejects.toBeInstanceOf(RateLimitError);
    expect(always.calls).toHaveLength(3);
  });

  it('returns null for an id TMDB does not know', async () => {
    const client = createTmdbClient({ token: 't', fetch: mockFetch([], new Set()).fn, ...clock() });
    expect(await client.movie(1)).toBeNull();
  });
});

describe('an image path', () => {
  it.each(['/x.svg', '//host/x.jpg', '/a/../b.jpg', '/a/b.jpg', 'x.jpg', 'https://host/x.jpg', '/x.jpg?y', '/x.jpg\n', '/.jpg', '', 7, null, undefined])('%j is stored as null', async (path) => {
    expect(tmdbImagePath(path)).toBeNull();
    const f = mockFetch([], undefined, (id) => ({ ...movieBody(id), poster_path: path, backdrop_path: path }));
    expect(await createTmdbClient({ token: 't', fetch: f.fn, ...clock() }).movie(2)).toMatchObject({ posterPath: null, backdropPath: null });
  });

  it('a plain JPEG or PNG name stays as it is', () => {
    expect(['/aB_9-x.jpg', '/x.png'].map(tmdbImagePath)).toEqual(['/aB_9-x.jpg', '/x.png']);
  });
});

describe('the services of a film', () => {
  const service = (provider_name: unknown) => ({ provider_id: 1, provider_name, logo_path: '/logo.jpg', display_priority: 1 });

  it('keeps the names by region under stream, rent and buy, once each, and no logo and no link', () => {
    const link = 'https://www.themoviedb.org/movie/7-made-up/watch?locale=CA';
    const parsed = parseWatch({
      results: {
        CA: { link, flatrate: [service('Service A'), service('Service B')], ads: [service('Service A'), service('Free C')], free: [service(' Free D ')], rent: [service('Shop E')], buy: [service('Shop E'), service('Shop F')] },
        FR: { buy: [service('Shop E')] },
      },
    });
    expect(parsed).toEqual({
      CA: { stream: ['Service A', 'Service B', 'Free D', 'Free C'], rent: ['Shop E'], buy: ['Shop E', 'Shop F'] },
      FR: { stream: [], rent: [], buy: ['Shop E'] },
    });
  });

  it('drops a region without a service, a key that is no region, and a name that is no name', () => {
    const named = { flatrate: [service('Service A')] };
    expect(parseWatch({ results: { CA: { link: null }, DE: { rent: [service(''), service(7), service('x'.repeat(81)), null] }, ZZ: named, ca: named, __proto__x: named, GB: 'none' } })).toEqual({});
  });

  it.each([undefined, null, 'x', [], {}, { results: null }, { results: [] }])('%j says nothing, and that is not "no service"', (part) => {
    expect(parseWatch(part)).toBeNull();
    expect(parseWatch({ results: {} })).toEqual({});
  });

  it('knows 250 region codes, and none of a former state or a group', () => {
    expect(WATCH_REGIONS.size).toBe(250);
    expect(['SU', 'DD', 'YU', 'CS', 'EU', 'ZZ', 'UK'].filter((code) => WATCH_REGIONS.has(code))).toEqual([]);
  });
});

describe('TMDB enrichment', () => {
  let h: DbHandle;
  const tmdbIds = new Map<string, number>();

  beforeAll(async () => {
    h = await openDb('memory:');
    await loadFixtureCatalog(h.db);
    // The fixture has no TMDB links; give three films made-up ids.
    vi.stubEnv('TMDB_API_TOKEN', 'test-token');
    ['Arrival', 'Paddington 2', 'Seven'].forEach((title, i) => tmdbIds.set(byTitle(title), 1000 + i));
    for (const [id, tmdbId] of tmdbIds) await h.db.execute(sql`update film set tmdb_id = ${tmdbId} where id = ${id}`);
  }, 60_000);
  afterAll(async () => {
    vi.unstubAllEnvs();
    await h.close();
  });
  beforeEach(async () => {
    await purgeTmdb(h.db);
  });

  const client = (known?: ReadonlySet<number>) => createTmdbClient({ token: 't', fetch: mockFetch([], known).fn, ...clock() });

  it('fills tmdb_display from mocked responses, joined on the stored TMDB id', async () => {
    const r = await enrichTmdb(h.db, client(new Set([1000, 1001])));
    expect(r).toEqual({ fetched: 3, stored: 2, unknown: 1, dropped: 0 });
    const rows = await h.db.select().from(tmdbDisplay);
    expect(rows.map((x) => [x.filmId, x.tmdbId, x.posterPath]).sort()).toEqual(
      [
        [byTitle('Arrival'), 1000, '/poster-1000.jpg'],
        [byTitle('Paddington 2'), 1001, '/poster-1001.jpg'],
      ].sort(),
    );
    const [view] = await filmViews(h.db, [byTitle('Arrival')]);
    expect(view!.tmdb).toEqual({ voteAverage: 5, voteCount: 1100 });
    expect(await tmdbShown(h.db)).toBe(true);
  });

  describe('which films a run asks for', () => {
    const now = new Date('2027-06-01T00:00:00Z');
    const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
    const EXTRA = ['Q999900000', 'Q999900001'];
    beforeAll(async () => {
      await h.db.insert(film).values(EXTRA.map((id, i) => ({ id, title: `Extra ${i}`, tmdbId: 2000 + i })));
    });
    afterAll(async () => {
      for (const id of EXTRA) await h.db.delete(film).where(eq(film.id, id));
    });
    const counted = (known?: ReadonlySet<number>) => {
      const f = mockFetch([], known);
      return { client: createTmdbClient({ token: 't', fetch: f.fn, ...clock() }), calls: f.calls };
    };
    /** A row as it was before the backdrops: rated, and never asked for one. */
    const oldRow = (title: string, days = 10) => ({ filmId: byTitle(title), tmdbId: tmdbIds.get(byTitle(title))!, posterPath: '/old.jpg', voteAverage: 9.5, voteCount: 1, fetchedAt: daysAgo(days) });
    const watchRow = (title: string, days: number) => ({ filmId: byTitle(title), tmdbId: tmdbIds.get(byTitle(title))!, regions: {}, fetchedAt: daysAgo(days) });
    const rows = async () => new Map((await h.db.select().from(tmdbDisplay)).map((r) => [r.filmId, r]));

    it('stores the backdrop, or null and asked when the film has none', async () => {
      await enrichTmdb(h.db, counted().client, { now: () => now });
      const stored = await rows();
      expect(stored.get(byTitle('Arrival'))).toMatchObject({ backdropPath: '/backdrop-1000.jpg', backdropAsked: true });
      expect(stored.get(byTitle('Paddington 2'))).toMatchObject({ backdropPath: null, backdropAsked: true });
    });

    it('asks 5 films once, 2 of them with old rows, and the old ratings stay visible at every step', async () => {
      await h.db.insert(tmdbDisplay).values([oldRow('Arrival'), oldRow('Seven')]);
      const ratings: Array<number | null | undefined> = [];
      const look = async () => {
        const stored = await rows();
        ratings.push(...['Arrival', 'Seven'].map((title) => stored.get(byTitle(title))?.voteAverage));
      };
      const first = counted();
      const spying = { ...first.client, movie: async (id: number) => (await look(), first.client.movie(id)) };
      expect(await enrichTmdb(h.db, spying, { now: () => now, afterFilm: look })).toMatchObject({ stored: 5, dropped: 0 });
      expect(first.calls).toHaveLength(5);
      expect(ratings).toHaveLength(20);
      expect(ratings.every((r) => typeof r === 'number')).toBe(true);
      const second = counted();
      expect(await enrichTmdb(h.db, second.client, { now: () => now })).toMatchObject({ fetched: 0 });
      expect(second.calls).toHaveLength(0);
    });

    it('asks again for a row of 151 days without a delete, and deletes a row of 181 days first', async () => {
      await h.db.insert(tmdbDisplay).values([{ ...oldRow('Arrival', 151), backdropAsked: true }, { ...oldRow('Seven', 181), backdropAsked: true }, { ...oldRow('Paddington 2', 149), backdropAsked: true }]);
      await h.db.insert(tmdbWatch).values(watchRow('Paddington 2', 10));
      const { client: tmdb, calls } = counted();
      let atStart: string[] | undefined;
      const r = await enrichTmdb(h.db, { ...tmdb, movie: async (id) => ((atStart ??= [...(await rows()).keys()]), tmdb.movie(id)) }, { now: () => now });
      expect(r).toMatchObject({ dropped: 1, fetched: 4 });
      expect(atStart!.sort()).toEqual([byTitle('Arrival'), byTitle('Paddington 2')].sort());
      expect(calls.some((c) => c.url.includes('/1001?'))).toBe(false);
      expect((await rows()).get(byTitle('Arrival'))!.fetchedAt).toEqual(now);
    });

    it('goes on after a stop: 2 of 5 films, then exactly the other 3', async () => {
      const first = counted();
      await expect(
        enrichTmdb(h.db, first.client, { now: () => now, afterFilm: async (done, total) => {
          expect(total).toBe(5);
          if (done === 2) throw new Error('stopped');
        } }),
      ).rejects.toThrow('stopped');
      const second = counted();
      await enrichTmdb(h.db, second.client, { now: () => now });
      expect(second.calls).toHaveLength(3);
      expect(new Set([...first.calls, ...second.calls].map((c) => c.url)).size).toBe(5);
    });

    it('removes the rows of a film that TMDB no longer knows', async () => {
      await h.db.insert(tmdbDisplay).values(oldRow('Arrival'));
      await h.db.insert(tmdbWatch).values(watchRow('Arrival', 10));
      expect(await enrichTmdb(h.db, counted(new Set()).client, { now: () => now })).toMatchObject({ unknown: 5, stored: 0 });
      expect((await rows()).size).toBe(0);
      expect(await h.db.$count(tmdbWatch)).toBe(0);
    });

    const watchRows = async () => new Map((await h.db.select().from(tmdbWatch)).map((r) => [r.filmId, r]));

    it('stores the services from the same one request, and an empty row for a film without any', async () => {
      const { client: tmdb, calls } = counted();
      await enrichTmdb(h.db, tmdb, { now: () => now });
      expect(calls).toHaveLength(5);
      const stored = await watchRows();
      expect(stored.size).toBe(5);
      expect(stored.get(byTitle('Arrival'))).toEqual({
        filmId: byTitle('Arrival'),
        tmdbId: 1000,
        regions: { CA: { stream: ['Service A'], rent: [], buy: [] } },
        fetchedAt: now,
      });
      expect(stored.get(byTitle('Paddington 2'))!.regions).toEqual({});
    });

    it('asks for a film without services data or with data of 16 days, and not for one of 15 days', async () => {
      await enrichTmdb(h.db, counted().client, { now: () => now });
      await h.db.delete(tmdbWatch).where(eq(tmdbWatch.filmId, EXTRA[0]!));
      const age = (title: string, days: number) => h.db.update(tmdbWatch).set({ fetchedAt: daysAgo(days) }).where(eq(tmdbWatch.filmId, byTitle(title)));
      await age('Arrival', 16);
      await age('Seven', 15);
      const { client: tmdb, calls } = counted();
      expect(await enrichTmdb(h.db, tmdb, { now: () => now })).toMatchObject({ fetched: 2, stored: 2, dropped: 0 });
      expect(calls.map((c) => new URL(c.url).pathname).sort()).toEqual(['/3/movie/1000', '/3/movie/2000']);
      expect((await watchRows()).get(byTitle('Arrival'))!.fetchedAt).toEqual(now);
    });

    it('renews every row of services in a run exactly 25 days later, although every poster is fresh', async () => {
      await enrichTmdb(h.db, counted().client, { now: () => daysAgo(25) });
      const { client: tmdb, calls } = counted();
      await enrichTmdb(h.db, tmdb, { now: () => now });
      expect(calls).toHaveLength(5);
      expect([...(await watchRows()).values()].map((r) => r.fetchedAt)).toEqual(Array(5).fill(now));
    });

    it('stores the time of the answer for each film, not the start of the run', async () => {
      let at = Date.parse('2027-06-01T23:58:30Z');
      const { client: tmdb } = counted();
      await enrichTmdb(h.db, { ...tmdb, movie: async (id) => ((at += 60_000), tmdb.movie(id)) }, { now: () => new Date(at) });
      const times = ['23:59:30', '00:00:30', '00:01:30', '00:02:30', '00:03:30'].map((time, i) => new Date(`2027-06-0${i ? 2 : 1}T${time}Z`));
      for (const stored of [await watchRows(), await rows()]) expect([...stored.values()].map((r) => r.fetchedAt).sort((a, b) => +a - +b)).toEqual(times);
    });

    it('deletes services data of 31 days and of a changed TMDB id first, and keeps 30 days', async () => {
      await h.db.insert(tmdbWatch).values([watchRow('Arrival', 31), { ...watchRow('Seven', 1), tmdbId: 9 }, watchRow('Paddington 2', 30)]);
      const { client: tmdb } = counted();
      let atStart: string[] | undefined;
      const r = await enrichTmdb(h.db, { ...tmdb, movie: async (id) => ((atStart ??= [...(await watchRows()).keys()]), tmdb.movie(id)) }, { now: () => now });
      expect(r).toMatchObject({ dropped: 2 });
      expect(atStart).toEqual([byTitle('Paddington 2')]);
    });

    it('stores no row when the answer does not hold the services', async () => {
      const f = mockFetch([], undefined, (id) => ({ ...movieBody(id), 'watch/providers': undefined }));
      expect(await enrichTmdb(h.db, createTmdbClient({ token: 't', fetch: f.fn, ...clock() }), { now: () => now })).toMatchObject({ stored: 5 });
      expect((await watchRows()).size).toBe(0);
    });
  });

  it('drops rows past the six-month limit or with a changed TMDB id and fetches them again', async () => {
    const now = new Date('2027-06-01T00:00:00Z');
    await enrichTmdb(h.db, client(), { now: () => new Date(now.getTime() - 181 * 86_400_000) });
    await h.db.execute(sql`update tmdb_display set tmdb_id = 9 where film_id = ${byTitle('Seven')}`);
    const r = await enrichTmdb(h.db, client(), { now: () => now });
    expect(r).toMatchObject({ dropped: 6, stored: 3 });
    const rows = await h.db.select().from(tmdbDisplay);
    expect(rows.every((x) => x.fetchedAt.getTime() === now.getTime())).toBe(true);
    expect(rows.find((x) => x.filmId === byTitle('Seven'))!.tmdbId).toBe(1002);
  });

  it('never shows a row older than six months', async () => {
    await enrichTmdb(h.db, client(), { now: () => new Date(Date.now() - 181 * 86_400_000) });
    expect((await h.db.select().from(tmdbDisplay)).length).toBe(3);
    const [view] = await filmViews(h.db, [byTitle('Arrival')]);
    expect(view!.tmdb).toBeUndefined();
    expect(await tmdbShown(h.db)).toBe(false);
  });

  it('purges every row', async () => {
    await enrichTmdb(h.db, client());
    expect(await h.db.$count(tmdbWatch)).toBe(3);
    expect(await purgeTmdb(h.db)).toBe(6);
    expect(await h.db.$count(tmdbWatch)).toBe(0);
    expect(await tmdbShown(h.db)).toBe(false);
  });

  describe('invariant 9: filling or emptying the TMDB tables does not change any result', () => {
    const stubEmbedder: Embedder = {
      model: 'stub',
      dim: EMBEDDING_DIM,
      async embed(texts) {
        return texts.map(() => fixtureVector(byTitle('Arrival')));
      },
    };
    const requests: RecommendInput[] = [
      input(),
      input({ moodId: 'cozy', maxRuntimeMin: 110 }),
      input({ moodId: 'tense', company: 'couple' }),
      input({ company: 'kids' }),
      input({ seed: { filmId: byTitle('Arrival'), modifiers: ['lighter', 'shorter'] } }),
      input({ queryVector: fixtureVector(byTitle('Seven')), lesserKnown: true }),
    ];

    /** Every engine result over both candidate sources, plus the served picks for one profile. */
    async function snapshot() {
      const sources: CandidateSource[] = [createPgSource(h.db), await createMemoryBackedSource(h.db)];
      const engine = [];
      for (const source of sources) for (const req of requests) engine.push(await recommend(req, { source }));
      const rt = await createRuntime({ db: h.db, source: sources[0]!, cookieSecret: 'x'.repeat(32), loadEmbedder: async () => stubEmbedder });
      const served = [];
      for (const body of [{ company: 'solo' as const, moodId: 'cozy' as const, k: 5 }, { company: 'couple' as const, text: 'a slow film like Arrival', k: 5 }]) {
        const res = await recommendForProfile(rt, profileId, body);
        served.push(res.items.map((i) => ({ id: i.film.id, reasons: i.reasons, score: i.score })), res.understood);
      }
      return { engine, served };
    }

    let profileId: string;
    beforeAll(async () => {
      const [p] = await h.db.insert(profile).values({}).returning({ id: profile.id });
      profileId = p!.id;
      await h.db.insert(reaction).values([byTitle('Paddington 2'), byTitle('Seven')].map((filmId) => ({ profileId, filmId, kind: 'love' as const })));
      await rebuildTaste(h.db, profileId);
      expect((await loadProfile(h.db, profileId)).likedIds.size).toBe(2);
    });

    it('gives deep-equal engine output and served picks with and without TMDB rows', async () => {
      const empty = await snapshot();
      await enrichTmdb(h.db, client());
      expect(await tmdbShown(h.db)).toBe(true);
      expect(await h.db.$count(tmdbWatch)).toBe(3);
      const filled = await snapshot();
      expect(filled).toEqual(empty);
      await purgeTmdb(h.db);
      expect(await snapshot()).toEqual(empty);
    });
  });
});

describe('the commands', () => {
  let dir: string;
  const lines: string[] = [];
  const log = (l: string) => void lines.push(l);
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cm-tmdb-'));
    lines.length = 0;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  it.each([
    ['tmdb-enrich', { limit: 7 }, (args: string[]) => enrichCommand([...args, '--limit', '7'], { log })],
    ['tmdb-purge', {}, (args: string[]) => purgeCommand(args, { log })],
  ])('%s: with a live server marker it sends one job and opens no database', async (kind, params, run) => {
    const jobs: unknown[] = [];
    const server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      if (req.method === 'POST') jobs.push(JSON.parse(Buffer.concat(chunks).toString()));
      res.end(JSON.stringify({ job: { id: '1', label: 'Test', status: 'done', log: ['from the server'] } }));
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const folder = join(dir, 'pglite');
    writeServerMarker(folder, (server.address() as AddressInfo).port);
    try {
      await run(['--dir', folder]);
    } finally {
      removeServerMarker(folder);
      await new Promise((done) => server.close(done));
    }
    expect(jobs).toEqual([{ kind, params }]);
    expect(lines.at(-1)).toBe('from the server');
    expect(readdirSync(folder)).toEqual([]);
  });

  it('tmdb:purge: with no server it opens the folder itself and deletes the rows', async () => {
    const folder = join(dir, 'pglite');
    const rows = async (change?: (db: DbHandle['db']) => Promise<unknown>) => {
      const own = await openDb(`pglite:${folder}`);
      await change?.(own.db);
      const found = await own.db.select().from(tmdbDisplay);
      await own.close();
      return found.length;
    };
    expect(
      await rows(async (db) => {
        await db.insert(film).values({ id: 'Q1', title: 'Made Up', year: 2001, sitelinks: 1 });
        await db.insert(tmdbDisplay).values({ filmId: 'Q1', tmdbId: 1 });
      }),
    ).toBe(1);
    await purgeCommand(['--dir', folder], { log });
    expect(lines).toEqual([expect.stringMatching(/^tmdb: 1 rows and \d+ image files deleted$/)]);
    expect(await rows()).toBe(0);
  });

  it('prints SKIP and creates no folder without a token or a logo', async () => {
    const folder = join(dir, 'pglite');
    vi.stubEnv('TMDB_API_TOKEN', '');
    await enrichCommand(['--dir', folder], { log });
    vi.stubEnv('TMDB_API_TOKEN', 't');
    await enrichCommand(['--dir', folder], { log, logo: join(dir, 'none.svg') });
    expect(lines).toEqual(['SKIP: TMDB_API_TOKEN not set', expect.stringMatching(/^SKIP: public\/tmdb-logo\.svg missing/)]);
    expect(existsSync(folder)).toBe(false);
  });

  it('refuses a limit that is no whole number', async () => {
    await expect(enrichCommand(['--limit', 'all'])).rejects.toThrow('--limit takes a whole number');
  });
});

describe('TMDB stays display-only', () => {
  /** What feeds or words a pick, beside the candidates and the reasons. */
  const PICK_CODE = ['recommend-service', 'build-profile', 'profile', 'themes', 'theme-ids', 'scale-cache', 'search', 'parse-text', 'kids-words', 'text-names', 'request-parts', 'rating', 'overrides', 'conditions', 'text-words', 'negation-scope', 'refusals', 'refused-titles', 'releases', 'release-list', 'genre-order', 'suitability', 'lookup-rule', 'film-marks', 'about-answers', 'series'];
  const RANKING_CODE = [...PICK_CODE.map((name) => `src/server/${name}.ts`), 'src/engine', 'src/server/candidates.ts', 'src/server/recommend-core.ts', 'src/server/reason-line.ts', 'src/server/reason-templates.ts', 'src/eval', 'src/data/axes', 'src/data/embed', 'src/data/releases', 'src/data/derive.ts', 'src/data/film-facts.ts', 'src/llm', 'src/server/public', 'src/app/api/public'];
  const files = (path: string): string[] => {
    const full = fromRoot(path);
    if (statSync(full).isFile()) return [path];
    return readdirSync(full).flatMap((n) => (n === '__tests__' ? [] : files(join(path, n))));
  };

  it('ranking, reason, evaluation, tagging, LLM and public API code never names the TMDB table, a TMDB field, a module or the mark of a film with services', () => {
    for (const file of RANKING_CODE.flatMap(files)) {
      expect(readFileSync(fromRoot(file), 'utf8'), file).not.toMatch(/tmdb_display|tmdbDisplay|tmdb_watch|tmdbWatch|\/watch\.ts|watchRoute|justwatch|data\/tmdb|poster_path|backdrop_path|backdrop_asked|backdropPath|vote_average|film-images|filmImage|TMDB_DISPLAY|FILM_IMAGES|\btmdb\b|\bimages\b|\.watch\b/);
    }
  });

  it('fails lint when ranking or LLM code imports TMDB data', async () => {
    const eslint = new ESLint();
    const rules = async (code: string, filePath: string) => (await eslint.lintText(code, { filePath }))[0]!.messages.map((m) => m.ruleId);
    expect(await rules(`import { tmdbDisplay } from '../db/schema.ts';\nexport const x = tmdbDisplay;\n`, 'src/llm/x.ts')).toContain('no-restricted-imports');
    expect(await rules(`import { tmdbImagePath } from '../data/tmdb/client.ts';\nexport const x = tmdbImagePath;\n`, 'src/server/candidates.ts')).toContain('no-restricted-imports');
    expect(await rules(`import { tmdbDisplay } from '../../db/schema.ts';\nexport const x = tmdbDisplay;\n`, 'src/data/axes/x.ts')).toContain('no-restricted-imports');
    for (const file of ['src/engine/x.ts', 'src/eval/x.ts', 'src/server/public/x.ts', 'src/server/candidates.ts']) {
      expect(await rules(`import { tmdbWatch } from '../db/schema.ts';\nexport const x = tmdbWatch;\n`, file), file).toContain('no-restricted-imports');
    }
    // The files of the film images are under the same ban, and the public API may not serve them either.
    const banned = [
      ['src/engine/x.ts', '../server/film-images/store.ts'],
      ['src/server/candidates.ts', './film-images/store.ts'],
      ['src/server/recommend-core.ts', './film-images/store.ts'],
      ['src/data/axes/x.ts', '../../server/film-images/route.ts'],
      ['src/data/embed/x.ts', '../tmdb/images.ts'],
      ['src/llm/x.ts', '../server/film-images/store.ts'],
      ['src/eval/x.ts', '../server/film-images/layer.ts'],
      ['src/eval/x.ts', '../data/tmdb/logo.ts'],
      ['src/server/reason-line.ts', './film-images/layer.ts'],
      ['src/server/reason-templates.ts', './film-images/sweep.ts'],
      ['src/server/public/x.ts', '../film-images/store.ts'],
      ['src/server/public/runtime.ts', '../film-images/store.ts'],
      ['src/app/api/public/v1/x/route.ts', '../../../../../data/tmdb/image-address.ts'],
      ['src/data/wikipedia/x.ts', '../tmdb/images.ts'],
      ['src/data/wikidata/x.ts', '../tmdb/images.ts'],
      ...PICK_CODE.map((name) => [`src/server/${name}.ts`, './film-images/layer.ts'] as const),
      // The services of a film are under it too: the server module, its route and the part of the TMDB layer.
      ['src/engine/x.ts', '../server/watch.ts'],
      ['src/eval/x.ts', '../server/watch.ts'],
      ['src/llm/x.ts', '../server/watch.ts'],
      ['src/data/axes/x.ts', '../../server/watch.ts'],
      ['src/data/embed/x.ts', '../tmdb/watch.ts'],
      ['src/data/wikidata/x.ts', '../tmdb/watch.ts'],
      ['src/data/releases/x.ts', '../tmdb/watch.ts'],
      ['src/data/derive.ts', './tmdb/watch.ts'],
      ['src/data/film-facts.ts', './tmdb/watch.ts'],
      ['src/server/candidates.ts', './watch.ts'],
      ['src/server/recommend-core.ts', './watch.ts'],
      ['src/server/public/x.ts', '../watch.ts'],
      ['src/server/public/runtime.ts', '../watch.ts'],
      ['src/app/api/public/v1/x/route.ts', '../../../../v1/films/[id]/watch/route.ts'],
      ...PICK_CODE.map((name) => [`src/server/${name}.ts`, './watch.ts'] as const),
    ] as const;
    for (const [file, module] of banned) expect(await rules(`import * as x from '${module}';\nexport const y = x;\n`, file), file).toContain('no-restricted-imports');
  });

  it('skips the enrichment without a token, and while the display is off', () => {
    expect(skipReason({})).toBe('TMDB_API_TOKEN not set');
    expect(skipReason({ TMDB_API_TOKEN: 't', TMDB_DISPLAY: 'off' })).toBe('TMDB_DISPLAY is off');
    expect(skipReason({ TMDB_API_TOKEN: 't' }, '/nonexistent/logo.svg')).toMatch(/tmdb-logo\.svg missing/);
  });
});

describe('film card', () => {
  const film = { id: 'Q1', title: 'A Film', year: 2001, runtimeMin: 99, genres: ['drama'], primaryGenre: 'drama', excerpt: null, wikipediaUrl: null, directors: [], criticScore: null, awardWins: 0 };
  const controls = { listed: false, seen: false, level: null, busy: false, onList() {}, onSeen() {}, onNotThis() {}, onRate() {}, onHide() {} };
  const render = (f: typeof film & { tmdb?: unknown }) => renderToStaticMarkup(createElement(FilmCard, { film: f as never, reasons: ['why'], controls }));

  it('shows the rating with the TMDB credit when a row has one', () => {
    const html = render({ ...film, tmdb: { voteAverage: 7.25, voteCount: 10 } });
    expect(html).toContain('TMDB rating 7.3/10');
    expect(html).toContain('data-testid="tmdb-credit"');
    expect(html).toContain('/tmdb-logo.svg');
  });

  it('names no TMDB without a row', () => {
    const html = render(film);
    expect(html).not.toMatch(/<img|tmdb/i);
  });
});
