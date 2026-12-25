import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { POST } from '../../../app/api/public/v1/recommend/route.ts';
import type { DbHandle } from '../../../db/client.ts';
import { profile, profileTaste, reaction, recommendationLog, tvSeries, tvSeriesWatch } from '../../../db/schema.ts';
import { byTitle, fixtureCandidates } from '../../../engine/__tests__/fixture-source.ts';
import { fromRoot } from '../../../paths.ts';
import { createMemoryBackedSource, createPgSource, vectorLiteral } from '../../candidates.ts';
import { getRuntime, warmScales, type Runtime } from '../../runtime.ts';
import { createScaleCache } from '../../scale-cache.ts';
import { COOKIE_NAME, signProfileId } from '../../session.ts';
import { answerOf, openCatalog, post, send, type Call, PROFILE_TABLES, profileContent, recordQueries, runtimeOn, SECRET, TODAY } from './helpers.ts';

/** No public answer may depend on a stored profile, and no public call may leave a trace of itself. */

vi.mock('../../runtime.ts', async (original) => ({ ...(await original<typeof import('../../runtime.ts')>()), getRuntime: vi.fn() }));

const serve = (rt: Runtime) => vi.mocked(getRuntime).mockResolvedValue(rt);
const TEXT = 'something about a chef, warm and slow';
const LOVED = ['Arrival', 'Dune', 'Coco'].map(byTitle);
/** The calls that find something: one per path through the handlers. */
const FOUND: Call[] = [
  ['recommend', { mood: 'cozy' }],
  ['recommend', { text: TEXT }],
  ['recommend', { mood: 'tense', ageBand: 'adult', taste: { loved: LOVED, disliked: [byTitle('Airplane!')] } }],
  ['similar', { film: 'Paddington', modifiers: ['lighter'], taste: { loved: LOVED } }],
  ['fresh', { taste: { loved: LOVED } }],
  ['fresh', { cinemaRelease: true, ageBand: 'adult' }],
  ['films/search?q=paddington'],
  [`films/${byTitle('Chef')}?ageBand=adult`],
  ['openapi.json'],
];
/** No result, a bad request, an unknown film. */
const CALLS: Call[] = [...FOUND, ['recommend', { mood: 'cozy', years: { from: 1801, to: 1802 } }], ['recommend', { mood: 'sleepy' }], ['films/Q1']];

/** A profile that has used every part of the app. */
async function plantProfile(h: DbHandle): Promise<string> {
  const [row] = await h.db
    .insert(profile)
    .values({ birthYear: 2012, label: 'Planted', about: { watchWith: ['kids'], lovedGenres: [], neverGenres: ['drama'], eras: [], intensity: null } })
    .returning({ id: profile.id });
  const profileId = row!.id;
  await h.db.insert(reaction).values([
    ...LOVED.map((filmId) => ({ profileId, filmId, kind: 'love' as const })),
    { profileId, filmId: byTitle('Chef'), kind: 'seen' as const, rating: 2 },
    { profileId, filmId: byTitle('Paterson'), kind: 'watchlist' as const },
    { profileId, filmId: byTitle('Amélie'), kind: 'hide' as const },
  ]);
  await h.db.insert(profileTaste).values({ profileId, nRated: 4 });
  await h.db.insert(recommendationLog).values({ profileId, request: { moodId: 'cozy' }, engineVersion: 'engine-0', weights: {}, filmIds: [byTitle('Chef')] });
  const [series] = await h.db.select({ id: tvSeries.id }).from(tvSeries).limit(1);
  await h.db.insert(tvSeriesWatch).values({ profileId, seriesId: series!.id, seasonsSeen: 1, rating: 9 });
  return profileId;
}

let h: DbHandle;
let bare: DbHandle;
let profileId: string;

beforeAll(async () => {
  vi.stubEnv('CINEMATCH_TODAY', TODAY);
  h = await openCatalog();
  profileId = await plantProfile(h);
  bare = await openCatalog();
}, 120_000);
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  vi.unstubAllEnvs();
  await h.close();
  await bare.close();
});

describe('stored profiles and the public API', () => {
  it('leaves every profile table and the stored answers as they were after 100 calls', async () => {
    const rt = await runtimeOn(h);
    for (let i = 0; i < 20; i++) rt.answered.set(`request-${i}`, { profileId, request: { moodId: 'cozy' }, today: TODAY, filmIds: [LOVED[i % 3]!] });
    const stored = JSON.stringify([...rt.answered]);
    const before = await profileContent(h);
    serve(rt);
    const tenLoved = { mood: 'epic', taste: { loved: fixtureCandidates.slice(0, 10).map((c) => c.id) } };
    for (let i = 0; i < 100; i++) {
      const res = await send(i === 50 ? ['recommend', tenLoved] : FOUND[i % FOUND.length]!);
      expect(res.status).toBe(200);
      expect(res.headers.get('set-cookie')).toBeNull();
    }
    expect(await profileContent(h)).toBe(before);
    expect(JSON.stringify([...rt.answered])).toBe(stored);
  });

  it('gives the same bytes on an install with a busy profile and on one with none, before and after a refresh', async () => {
    const answers = [];
    for (const install of [h, bare]) {
      const rt = await runtimeOn(install);
      serve(rt);
      const bodies = [];
      for (const refresh of [false, true]) {
        if (refresh) await rt.refreshCatalog();
        for (const call of CALLS) {
          const res = await send(call);
          bodies.push(`${res.status} ${await res.text()}`);
        }
      }
      answers.push(bodies);
    }
    expect(answers[0]).toEqual(answers[1]);
    expect(answers[0]!.map((a) => a.slice(0, 3))).toEqual([...Array(2)].flatMap(() => [...FOUND.map(() => '200'), '200', '400', '404']));
    expect(JSON.parse(answers[0]![0]!.slice(4)).items).toHaveLength(5);
    expect(JSON.parse(answers[0]![FOUND.length]!.slice(4)).items).toEqual([]);
  });

  it('reads no cookie: a valid, an invalid and no profile cookie give the same answer', async () => {
    serve(await runtimeOn(h));
    const cookies = [`${COOKIE_NAME}=${encodeURIComponent(signProfileId(profileId, SECRET))}`, `${COOKIE_NAME}=forged`, ''];
    for (const call of FOUND) {
      const answers = [];
      for (const cookie of cookies) answers.push(await (await send(call, cookie ? { cookie } : {})).text());
      expect(new Set(answers).size, call[0]).toBe(1);
    }
  });

  it('names no profile table in any query', async () => {
    serve(await runtimeOn(h));
    const queries = recordQueries(h);
    for (const call of CALLS) await send(call);
    const all = queries.all();
    expect(all.length).toBeGreaterThan(5);
    for (const q of all) expect(q).not.toMatch(new RegExp(`\\b(${PROFILE_TABLES.join('|')})\\b`));
    expect(all.join()).not.toContain(profileId);
  });

  it('answers with the profile tables dropped, on both vector backends', async () => {
    const dropped = await openCatalog();
    try {
      await dropped.db.execute(sql.raw(`drop table ${PROFILE_TABLES.join(', ')} cascade`));
      const memory = () => createMemoryBackedSource(dropped.db);
      for (const rt of [await runtimeOn(dropped), await runtimeOn(dropped, { source: await memory(), rebuildSource: memory })]) {
        serve(rt);
        for (const call of FOUND) expect((await send(call)).status, call[0]).toBe(200);
        expect((await answerOf(await send(FOUND[0]!))).items).toHaveLength(5);
      }
    } finally {
      await dropped.close();
    }
  });
});

describe('the measured scales', () => {
  it('are neither read from nor written to the cache of the app', async () => {
    const body = { mood: 'cozy', taste: { loved: LOVED } };
    const measuredWith = async (warm: boolean) => {
      const scaleCache = createScaleCache();
      const rt = await runtimeOn(h, { source: createPgSource(h.db, scaleCache), scaleCache });
      if (warm) expect(await warmScales(rt.db, rt.source)).toBe(LOVED.length);
      const size = scaleCache.size;
      const used = vi.spyOn(scaleCache, 'scales');
      serve(rt);
      const queries = recordQueries(h);
      await answerOf(await POST(post(body)));
      const refs = queries.measured();
      queries.stop();
      // A count, not the mock: a failure would print the whole database object.
      expect(used.mock.calls.length).toBe(0);
      expect(scaleCache.size).toBe(size);
      return refs;
    };
    const cold = await measuredWith(false);
    // The three films, and the taste they make.
    expect(cold.length).toBeGreaterThanOrEqual(LOVED.length);
    expect(await measuredWith(true)).toEqual(cold);
  });

  it('are kept for a film and never for a text or a taste', async () => {
    serve(await runtimeOn(h));
    const films = new Set(fixtureCandidates.map((c) => vectorLiteral(c.embedding)));
    const queries = recordQueries(h);
    const measuredBy = async (body: object) => {
      const from = queries.measured().length;
      await answerOf(await POST(post(body)));
      const refs = queries.measured().slice(from);
      expect(new Set(refs).size).toBe(refs.length);
      return { films: refs.filter((r) => films.has(r)).length, others: refs.filter((r) => !films.has(r)) };
    };
    const text = { text: 'zeppelin harbour' };
    const first = await measuredBy(text);
    expect(first.others).toHaveLength(1);
    expect(await measuredBy(text)).toEqual(first);
    const taste = { mood: 'cozy', taste: { loved: LOVED } };
    const loved = await measuredBy(taste);
    expect(loved.films).toBe(LOVED.length);
    expect(await measuredBy(taste)).toEqual({ films: 0, others: loved.others });
  });
});

describe('the console', () => {
  it('shows the operation, the status and the error class, and nothing the caller sent', async () => {
    const lines: string[] = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, method).mockImplementation((...args) => void lines.push(args.map(String).join(' ')));
    const source = createPgSource(h.db);
    const broken = { ...source, candidates: () => Promise.reject(new RangeError('failed for quokkaword and Q777000111')) };
    const body = { text: 'a quokkaword film', exclude: ['Q777000111'] };
    serve(await runtimeOn(h));
    expect((await POST(post(body, { cookie: `${COOKIE_NAME}=quokkaword` }))).status).toBe(200);
    expect((await POST(post({ ...body, quokkaword: 1 }))).status).toBe(400);
    for (const path of ['films/search?q=quokkaword', 'films/search?quokkaword=1', 'films/quokkaword', 'films/Q777000111']) await send([path]);
    await send(['similar', { film: 'quokkaword' }]);
    expect(lines).toEqual([]);
    serve(await runtimeOn(h, { source: broken, rebuildSource: async () => broken }));
    const res = await POST(post({ ...body, mood: 'cozy' }));
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain('quokkaword');
    for (const call of [['similar', { film: LOVED[0], exclude: ['Q777000111'] }], ['fresh', { exclude: ['Q777000111'] }]] satisfies Call[]) expect((await send(call)).status).toBe(500);
    vi.spyOn(h.db, 'execute').mockRejectedValue(new RangeError('failed for quokkaword'));
    expect((await send(['films/search?q=paddington'])).status).toBe(500);
    expect((await send([`films/${LOVED[0]}`])).status).toBe(500);
    expect(lines).toEqual(['recommend', 'similar', 'fresh', 'search', 'facts'].map((operation) => `[cinematch] public ${operation} 500 RangeError`));
  });

  it('gives a failed model load no line of its own', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    serve(await runtimeOn(h, { loadEmbedder: () => Promise.reject(new Error('quokkaword')) }));
    expect((await POST(post({ text: 'a quokkaword film' }))).status).toBe(503);
    expect(error).not.toHaveBeenCalled();
  });
});

describe('the modules behind a public route', () => {
  /** The files a module loads when it runs; an import of types only loads nothing. */
  function loadedBy(file: string): string[] {
    const code = readFileSync(file, 'utf8');
    const named = [...code.matchAll(/^(?:import|export)\s+(?!type\b)(?:([^'";]*?)\s+from\s+)?['"](\.[^'"]+)['"]/gm)];
    const lazy = [...code.matchAll(/\bimport\(\s*['"](\.[^'"]+)['"]\s*\)/g)].map((m) => m[1]!);
    return [...named.map((m) => m[2]!), ...lazy].map((to) => resolve(dirname(file), to));
  }

  it('include no module that reads or writes a profile, and one door to the runtime', () => {
    const door = 'src/server/public/runtime.ts';
    const seen = new Map<string, string[]>();
    const queue = globSync('src/app/api/public/**/route.{ts,tsx,js,jsx}', { cwd: fromRoot() }).map((f) => fromRoot(f));
    expect(queue).toHaveLength(6);
    for (let file = queue.pop(); file; file = queue.pop()) {
      const name = relative(fromRoot(), file);
      if (seen.has(name)) continue;
      expect(existsSync(file), name).toBe(true);
      const loads = name === 'src/server/runtime.ts' ? [] : loadedBy(file);
      seen.set(name, loads.map((f) => relative(fromRoot(), f)));
      queue.push(...loads);
    }
    expect(seen.size).toBeGreaterThan(20);
    const modules = [...seen.keys()];
    const banned = ['api', 'recommend-service', 'profile', 'themes', 'films', 'session', 'reactions', 'about-store', 'stats', 'series', 'releases'].map((m) => `src/server/${m}.ts`);
    for (const file of banned) expect(existsSync(fromRoot(file)), file).toBe(true);
    expect(modules.filter((m) => banned.includes(m))).toEqual([]);
    expect(modules.filter((m) => m.startsWith('src/server/admin/')).sort()).toEqual(['src/server/admin/access.ts', 'src/server/admin/peer.ts']);
    expect(modules.filter((m) => seen.get(m)!.includes('src/server/runtime.ts'))).toEqual([door]);
  });
});
