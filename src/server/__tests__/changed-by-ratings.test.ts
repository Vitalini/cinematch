import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { recommendationLog } from '../../db/schema.ts';
import { byTitle } from '../../engine/__tests__/fixture-source.ts';
import { handleChanged, handleProfileDelete, handleReactionDelete, handleReactionPost, handleRecommend } from '../api.ts';
import { createPgSource } from '../candidates.ts';
import type { EarlierRating } from '../profile.ts';
import { createRuntime, type Runtime } from '../runtime.ts';

const embed = vi.fn(async (texts: string[]) => texts.map((s) => Float32Array.from({ length: EMBEDDING_DIM }, (_, i) => Math.sin(s.length * (i + 1)) / Math.sqrt(EMBEDDING_DIM / 2))));
const stubEmbedder: Embedder = { model: 'stub', dim: EMBEDDING_DIM, embed };

let h: DbHandle;
let rt: Runtime;
beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
  rt = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: 'test-secret-test-secret-test-secret', loadEmbedder: async () => stubEmbedder });
}, 60_000);
afterAll(async () => {
  await h.close();
});

interface Set {
  requestId: string;
  ids: string[];
}
const send = (method: string, path: string, body: unknown, cookie = '') => new Request(`http://localhost/api/v1${path}`, { method, headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
async function ask(body: object, cookie?: string): Promise<Set & { cookie: string }> {
  const res = await handleRecommend(rt, send('POST', '/recommend', body, cookie));
  const { requestId, items } = (await res.json()) as { requestId: string; items: Array<{ film: { id: string } }> };
  return { requestId, ids: items.map((i) => i.film.id), cookie: cookie ?? res.headers.get('set-cookie')!.split(';')[0]! };
}
const rate = (cookie: string, title: string, kind: string) => handleReactionPost(rt, send('POST', '/reactions', { filmId: byTitle(title), kind }, cookie));
const compare = (cookie: string, requestId: string, ratingsBefore: EarlierRating[]) => handleChanged(rt, send('POST', '/recommend/changed', { requestId, ratingsBefore }, cookie));
const changedOf = async (...args: Parameters<typeof compare>) => ((await (await compare(...args)).json()) as { changedByRatings: string[] }).changedByRatings;
const none = (title: string): EarlierRating => ({ filmId: byTitle(title), kind: null, rating: null });
const missing = (now: Set, before: Set) => now.ids.filter((id) => !before.ids.includes(id));

const NEW = ['Paddington 2', 'Arrival', 'Sicario'];

describe('the picks that new ratings changed', () => {
  it.each([
    ['a mood', { moodId: 'tense' }],
    ['a mood with limits and films shown before', { moodId: 'tense', maxRuntimeMin: 150, company: 'couple', exclude: [byTitle('Prisoners')] }],
    ['a typed request', { text: 'a quiet story about language and memory' }],
  ])('are the films the set without them does not hold: %s', async (_, body) => {
    const before = await ask(body);
    for (const title of NEW) await rate(before.cookie, title, 'love');
    const now = await ask(body, before.cookie);
    expect(missing(now, before).length).toBeGreaterThan(0);
    expect(await changedOf(before.cookie, now.requestId, NEW.map(none))).toEqual(missing(now, before));
  });

  it('come, like the picks themselves, without the reads of the fresh pick, which the answer does not hold yet', async () => {
    const closed = (): never => {
      throw new Error('read');
    };
    const source = { ...rt.source, freshCandidates: vi.fn(closed), freshCohort: vi.fn(closed) };
    const without: Runtime = { ...rt, source };
    const res = await handleRecommend(without, send('POST', '/recommend', { moodId: 'tense' }));
    const body = (await res.json()) as { requestId: string; items: unknown[] };
    expect([res.status, body.items.length]).toEqual([200, 5]);
    expect((await handleChanged(without, send('POST', '/recommend/changed', { requestId: body.requestId, ratingsBefore: [none('Arrival')] }, res.headers.get('set-cookie')!.split(';')[0]!))).status).toBe(200);
    expect([source.freshCandidates, source.freshCohort].map((read) => read.mock.calls.length)).toEqual([0, 0]);
  });

  it('are found for a changed and a cleared rating too', async () => {
    const { cookie } = await ask({ moodId: 'tense' });
    for (const title of NEW) await rate(cookie, title, 'love');
    const before = await ask({ moodId: 'tense' }, cookie);
    await rate(cookie, NEW[0]!, 'dislike');
    for (const title of NEW.slice(1)) await handleReactionDelete(rt, send('DELETE', '/reactions', { filmId: byTitle(title), list: 'history' }, cookie));
    const now = await ask({ moodId: 'tense' }, cookie);
    expect(missing(now, before).length).toBeGreaterThan(0);
    const record = NEW.map((title): EarlierRating => ({ filmId: byTitle(title), kind: 'love', rating: null }));
    expect(await changedOf(cookie, now.requestId, record)).toEqual(missing(now, before));
  });

  it('are none when the ratings change no pick', async () => {
    const before = await ask({ moodId: 'tense' });
    const unrelated = byTitle('Paddington 2');
    await handleReactionPost(rt, send('POST', '/reactions', { filmId: unrelated, kind: 'seen' }, before.cookie));
    const now = await ask({ moodId: 'tense' }, before.cookie);
    expect(now.ids).toEqual(before.ids);
    expect(await changedOf(before.cookie, now.requestId, [none('Paddington 2')])).toEqual([]);
  });

  it('are counted without a second log row, a new embedding or a change to the next set', async () => {
    const body = { text: 'a slow film about the sea' };
    const { cookie } = await ask(body);
    await rate(cookie, 'Arrival', 'love');
    const now = await ask(body, cookie);
    const rows = () => h.db.select().from(recommendationLog);
    const logged = await rows();
    embed.mockClear();
    await changedOf(cookie, now.requestId, [none('Arrival')]);
    expect(await rows()).toEqual(logged);
    expect(embed).not.toHaveBeenCalled();
    const [row] = await h.db.select().from(recommendationLog).where(eq(recommendationLog.id, now.requestId));
    expect(row!.request).not.toHaveProperty('ratingsBefore');
    expect((await ask(body, cookie)).ids).toEqual(now.ids);
  });

  it('cannot be asked for after the profile is deleted', async () => {
    const { cookie, requestId } = await ask({ moodId: 'tense' });
    await handleProfileDelete(rt, send('DELETE', '/profile', {}, cookie));
    expect(rt.answered.has(requestId)).toBe(false);
  });

  it('are refused for another profile and for a request that is not known', async () => {
    const mine = await ask({ moodId: 'tense' });
    const other = await ask({ moodId: 'tense' });
    expect((await compare(other.cookie, mine.requestId, [none('Arrival')])).status).toBe(404);
    expect((await compare(mine.cookie, '00000000-0000-4000-8000-000000000000', [none('Arrival')])).status).toBe(404);
    expect((await compare(mine.cookie, mine.requestId, [])).status).toBe(400);
  });
});
