import { inspect } from 'node:util';
import { DrizzleQueryError, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { profile, recommendationLog } from '../../db/schema.ts';
import { byTitle } from '../../engine/__tests__/fixture-source.ts';
import { t } from '../../i18n/index.ts';
import type { Llm } from '../../llm/client.ts';
import { PARSE_TOOL } from '../../llm/parse-query.ts';
import type { AboutYou } from '../about-answers.ts';
import { exportMarks, importMarks } from '../admin/marks-io.ts';
import { handleLists, handleOnboardingGet, handleProfile, handleProfilePatch, handleReactionPost, handleRecommend, route } from '../api.ts';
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

  it('never writes them to the request log', async () => {
    const { requestId } = await (await handleRecommend(rt, send('POST', '/recommend', { moodId: 'cozy' }))).json();
    const [log] = await h.db.select().from(recommendationLog).where(eq(recommendationLog.id, requestId));
    for (const key of ['stated', 'about', 'watchWith', 'lovedGenres', 'neverGenres', 'eras', 'intensity']) expect(log!.request).not.toHaveProperty(key);
    expect(JSON.stringify(log!.request)).not.toMatch(VALUES);
  });

  it('keeps the stated reason lines from the optional LLM, which reads only the typed text', async () => {
    const tools: Array<{ tool: string; user: string }> = [];
    const llm: Llm = { model: 'stub', stats: { calls: 0, fallbacks: 0 }, callTool: async (call) => (tools.push({ tool: call.tool.name, user: call.user }), null) };
    const withLlm = await createRuntime({ db: h.db, source: rt.source, cookieSecret: rt.cookieSecret, loadEmbedder: async () => stubEmbedder, llm });
    const stated = [t.reasons.lovedGenre(t.themes.comedy.what), t.reasons.lovedGenre(t.themes.romance.what), t.reasons.likedEra(t.aboutYou.eras['1990s_2000s'].phrase)];
    let shown = 0;
    let led = 0;
    for (const moodId of ['cozy', 'funny', 'romantic', 'feel_good', 'moving', 'calm_beautiful']) {
      const { items } = await (await handleRecommend(withLlm, send('POST', '/recommend', { moodId }))).json();
      led += items.filter((i: { why: string; whyKey: string }) => stated.includes(i.why) && i.whyKey.startsWith('about:')).length;
      shown += items.filter((i: { reasons: string[] }) => i.reasons.some((r) => stated.includes(r))).length;
    }
    const text = 'something funny';
    await handleRecommend(withLlm, send('POST', '/recommend', { text }));
    expect(shown).toBeGreaterThan(0);
    expect(led).toBeGreaterThan(0);
    expect(tools.length).toBeGreaterThan(0);
    for (const { tool, user } of tools) {
      for (const line of stated) expect(user).not.toContain(line);
      if (tool === PARSE_TOOL.name) expect(user).toBe(text);
    }
    expect(tools.some((c) => c.tool === PARSE_TOOL.name)).toBe(true);
    const logged = JSON.stringify(await h.db.select().from(recommendationLog));
    for (const line of [...stated, 'about:']) expect(logged).not.toContain(line);
  });

  it('logs the lines of the other cards only, and My list shows no line for a film saved with one of them', async () => {
    const { requestId, items } = await (await handleRecommend(rt, send('POST', '/recommend', { moodId: 'romantic' }))).json();
    const [log] = await h.db.select().from(recommendationLog).where(eq(recommendationLog.id, requestId));
    const stated = items.filter((i: { whyKey: string }) => i.whyKey.startsWith('about:'));
    const open = items.filter((i: { whyKey: string }) => !i.whyKey.startsWith('about:'));
    expect(stated.length).toBeGreaterThan(0);
    expect(Object.keys((log!.request as { lines: object }).lines).sort()).toEqual(open.map((i: { film: { id: string } }) => i.film.id).sort());
    await handleReactionPost(rt, send('POST', '/reactions', { filmId: stated[0].film.id, kind: 'watchlist', requestId }));
    const { watchlist } = await (await handleLists(rt, send('GET', '/profile/lists'))).json();
    expect(watchlist).toEqual([expect.objectContaining({ film: expect.objectContaining({ id: stated[0].film.id }) })]);
    expect(watchlist[0]).not.toHaveProperty('why');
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
