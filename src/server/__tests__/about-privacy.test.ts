import { inspect } from 'node:util';
import { DrizzleQueryError, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { profile } from '../../db/schema.ts';
import { byTitle } from '../../engine/__tests__/fixture-source.ts';
import type { AboutYou } from '../about-answers.ts';
import { exportMarks, importMarks } from '../admin/marks-io.ts';
import { handleOnboardingGet, handleProfile, handleProfilePatch, handleReactionPost, handleRecommend, route } from '../api.ts';
import { createPgSource } from '../candidates.ts';
import { createRuntime, getRuntime, type Runtime } from '../runtime.ts';

vi.mock('../runtime.ts', async (original) => ({ ...(await original<typeof import('../runtime.ts')>()), getRuntime: vi.fn() }));

const stubEmbedder: Embedder = { model: 'stub', dim: EMBEDDING_DIM, embed: async (texts) => texts.map(() => new Float32Array(EMBEDDING_DIM).fill(1 / Math.sqrt(EMBEDDING_DIM))) };
const BASE = 'http://localhost/api/v1';
/** Every answer set, each value a word found nowhere else in a profile's data. */
const ANSWERS: AboutYou = { watchWith: ['partner', 'friends'], lovedGenres: ['comedy', 'romance'], neverGenres: ['horror'], eras: ['1990s_2000s'], intensity: 'some_tension' };
const VALUES = /partner|friends|comedy|romance|horror|1990s_2000s|some_tension/;
let h: DbHandle;
let rt: Runtime;
let cookie: string;
let profileId: string;
const send = (method: string, path: string, body?: unknown) =>
  new Request(`${BASE}${path}`, { method, headers: { 'content-type': 'application/json', cookie }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

/** A checksum of every table but `profile`, and of the profile row without its answers and its last-seen time. */
async function snapshot(): Promise<Record<string, string | null>> {
  const tables = (await h.db.execute<{ name: string }>(sql`select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`)).rows.map((r) => r.name);
  const out: Record<string, string | null> = {};
  for (const name of tables) {
    const row = name === 'profile' ? sql`(t.id, t.created_at, t.label, t.birth_year)::text` : sql`t::text`;
    out[name] = (await h.db.execute<{ h: string | null }>(sql`select md5(string_agg(${row}, ',' order by ${row})) as h from ${sql.identifier(name)} t`)).rows[0]!.h;
  }
  return out;
}

beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
  rt = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: 'test-secret-test-secret-test-secret', loadEmbedder: async () => stubEmbedder });
  vi.mocked(getRuntime).mockResolvedValue(rt);
  cookie = (await handleProfile(rt, new Request(`${BASE}/profile`))).headers.get('set-cookie')!.split(';')[0]!;
  profileId = decodeURIComponent(cookie.split('=')[1]!).split('.')[0]!;
  await handleReactionPost(rt, send('POST', '/reactions', { filmId: byTitle('Arrival'), kind: 'love' }));
}, 60_000);
afterAll(async () => {
  await h.close();
});

describe('the "About you" answers stay in the profile row', () => {
  it('changes nothing but the profile row, and keeps the session cookie', async () => {
    const before = await snapshot();
    const res = await handleProfilePatch(rt, send('PATCH', '/profile', { about: ANSWERS }));
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(JSON.stringify(await res.json())).not.toMatch(VALUES);
    expect((await h.db.select({ about: profile.about }).from(profile).where(eq(profile.id, profileId)))[0]!.about).toEqual(ANSWERS);
    expect(await snapshot()).toEqual(before);
  });

  it('leaves them out of the marks export, and an import never writes them', async () => {
    const file = await exportMarks(h.db, profileId);
    expect(JSON.stringify(file)).not.toMatch(VALUES);
    expect(JSON.stringify(file)).not.toMatch(/about/i);
    const { profileId: copy } = await importMarks(h.db, null, file);
    expect((await h.db.select({ about: profile.about }).from(profile).where(eq(profile.id, copy)))[0]!.about).toBeNull();
  });

  it('answers every route that reads them with no-store', async () => {
    for (const res of [await handleProfile(rt, send('GET', '/profile')), await handleOnboardingGet(rt, send('GET', '/onboarding')), await handleRecommend(rt, send('POST', '/recommend', { moodId: 'cozy' }))]) {
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('keeps them out of the 500 answer and the server log when the save fails', async () => {
    const failed = new DrizzleQueryError('update "profile" set "about" = $1 where "profile"."id" = $2', [JSON.stringify(ANSWERS), profileId], new Error('connection lost'));
    // Only the answers' update fails; the session's own update runs as usual.
    const real = rt.db.update.bind(rt.db);
    const update = vi.spyOn(rt.db, 'update').mockImplementation(((table: Parameters<typeof real>[0]) => {
      const query = real(table);
      return { set: (values: Record<string, unknown>) => ('about' in values ? { where: () => Promise.reject(failed) } : query.set(values)) };
    }) as never);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await route(handleProfilePatch)(send('PATCH', '/profile', { about: ANSWERS }));
    update.mockRestore();
    const lines = logged.mock.calls.map((args) => args.map((a) => (typeof a === 'string' ? a : inspect(a))).join(' '));
    logged.mockRestore();
    expect(inspect(failed)).toMatch(VALUES);
    expect(res.status).toBe(500);
    expect(await res.text()).not.toMatch(VALUES);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line).not.toMatch(VALUES);
  });
});
