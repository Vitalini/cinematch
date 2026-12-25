import { inspect } from 'node:util';
import { DrizzleQueryError, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { loadFixtureReleases } from '../../db/load-fixture.ts';
import { recommendationLog } from '../../db/schema.ts';
import { minorRule } from '../../engine/age.ts';
import type { Llm } from '../../llm/client.ts';
import { byTitle } from '../../engine/__tests__/fixture-source.ts';
import { exportMarks } from '../admin/marks-io.ts';
import { handleOnboardingGet, handleProfile, handleProfileFresh, handleProfilePatch, handleReactionPost, handleRecommend } from '../api.ts';
import { createPgSource } from '../candidates.ts';
import { requestDay } from '../request-day.ts';
import { createRuntime, type Runtime } from '../runtime.ts';
import { failUpdate, newProfile, profileIdOf } from './profiles.ts';

const stubEmbedder: Embedder = { model: 'stub', dim: EMBEDDING_DIM, embed: async (texts) => texts.map(() => new Float32Array(EMBEDDING_DIM).fill(1 / Math.sqrt(EMBEDDING_DIM))) };
const BASE = 'http://localhost/api/v1';
const YEAR = 2016;
/** The year as a JSON value or the start of one; a timestamp or an id that merely contains the digits does not match. */
const YEAR_VALUE = new RegExp(`[:"]${YEAR}\\b`);
let h: DbHandle;
let rt: Runtime;
let cookie: string;
let profileId: string;
const send = (method: string, path: string, body?: unknown) =>
  new Request(`${BASE}${path}`, { method, headers: { 'content-type': 'application/json', cookie }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
  await loadFixtureReleases(h.db, requestDay());
  rt = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: 'test-secret-test-secret-test-secret', loadEmbedder: async () => stubEmbedder });
  cookie = await newProfile(rt);
  profileId = profileIdOf(cookie);
}, 60_000);
afterAll(async () => {
  await h.close();
});

describe('the year of birth stays in the profile row', () => {
  it('keeps the session cookie when the year is set', async () => {
    const res = await handleProfilePatch(rt, send('PATCH', '/profile', { birthYear: YEAR }));
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect((await (await handleProfile(rt, send('GET', '/profile'))).json()).birthYear).toBe(YEAR);
  });

  it('never writes it to the request log', async () => {
    const res = await handleRecommend(rt, send('POST', '/recommend', { moodId: 'cozy' }));
    const { requestId } = await res.json();
    const [log] = await h.db.select().from(recommendationLog).where(eq(recommendationLog.id, requestId));
    expect(log!.request).not.toHaveProperty('viewer');
    expect(log!.request).not.toHaveProperty('birthYear');
    expect(JSON.stringify(log!.request)).not.toMatch(YEAR_VALUE);
  });

  it('writes neither the year nor the age rule to the log or to the optional LLM', async () => {
    const calls: string[] = [];
    const llm: Llm = { model: 'stub', stats: { calls: 0, fallbacks: 0 }, callTool: async (call) => (calls.push(JSON.stringify(call)), null) };
    const { childAge } = minorRule({ birthYear: YEAR, refYear: new Date().getUTCFullYear() });
    expect(childAge).not.toBeNull();
    for (const body of [{ text: 'like Arrival' }, { text: 'like My Neighbor Totoro' }, { moodId: 'cozy' }]) {
      const { requestId, understood } = await (await handleRecommend({ ...rt, llm } as Runtime, send('POST', '/recommend', body))).json();
      expect(understood.suitability).toBe('child');
      const [log] = await h.db.select().from(recommendationLog).where(eq(recommendationLog.id, requestId));
      calls.push(JSON.stringify(log!.request));
    }
    expect(calls.length).toBeGreaterThan(4);
    for (const text of calls) expect(text).not.toMatch(new RegExp(`[:"]${YEAR}\\b|childAge|teenAge|suitability|child-safe|admitted|under ${childAge}`, 'i'));
  });

  it('leaves it out of the marks export', async () => {
    await handleReactionPost(rt, send('POST', '/reactions', { filmId: byTitle('Arrival'), kind: 'love' }));
    const file = JSON.stringify(await exportMarks(h.db, profileId));
    expect(file).not.toMatch(/birth/i);
    expect(file).not.toMatch(YEAR_VALUE);
  });

  it('leaves it out of the release lists', async () => {
    const res = await handleProfileFresh(rt, send('GET', '/profile/fresh?window=now&order=taste'));
    const body = await res.text();
    expect(JSON.parse(body).items.length).toBeGreaterThan(0);
    expect(body).not.toMatch(/birth/i);
    expect(body).not.toMatch(YEAR_VALUE);
  });

  it('answers every route that reads it with no-store', async () => {
    for (const res of [
      await handleProfile(rt, send('GET', '/profile')),
      await handleOnboardingGet(rt, send('GET', '/onboarding')),
      await handleProfileFresh(rt, send('GET', '/profile/fresh?window=now')),
      await handleRecommend(rt, send('POST', '/recommend', { moodId: 'cozy' })),
    ]) {
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('keeps it out of the error a failed save throws, which the server logs', async () => {
    const failed = new DrizzleQueryError('update "profile" set "birth_year" = $1 where "profile"."id" = $2', [YEAR, profileId], new Error('connection lost'));
    // Only the year's update fails; the session's own update runs as usual.
    const save = failUpdate(rt.db, 'birthYear', failed);
    const err = await handleProfilePatch(rt, send('PATCH', '/profile', { birthYear: YEAR })).catch((e: unknown) => e);
    save.mockRestore();
    const year = new RegExp(`\\b${YEAR}\\b`);
    expect(inspect(failed)).toMatch(year);
    expect(err).toBeInstanceOf(Error);
    expect(inspect(err)).not.toMatch(year);
  });
});
