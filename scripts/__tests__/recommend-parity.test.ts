import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { POST } from '../../src/app/api/public/v1/recommend/route.ts';
import type { DbHandle } from '../../src/db/client.ts';
import { handleRecommend } from '../../src/server/api.ts';
import { answerOf, openCatalog, post, runtimeOn, TODAY } from '../../src/server/public/__tests__/helpers.ts';
import { getRuntime, type Runtime } from '../../src/server/runtime.ts';
import { answerFlags } from '../recommend-cli.ts';

vi.mock('../../src/server/runtime.ts', async (original) => ({ ...(await original<typeof import('../../src/server/runtime.ts')>()), getRuntime: vi.fn() }));

let h: DbHandle;
let rt: Runtime;

beforeAll(async () => {
  vi.stubEnv('CINEMATCH_TODAY', TODAY);
  h = await openCatalog();
  rt = await runtimeOn(h);
  vi.mocked(getRuntime).mockResolvedValue(rt);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await h.close();
});

const app = async (body: object) => ((await (await handleRecommend(rt, post(body))).json()) as { items: Array<{ film: { id: string } }> }).items.map((i) => i.film.id);
const api = async (body: object) => (await answerOf(await POST(post({ ...body, ageBand: 'adult' })))).items.map((i) => i.id);
const line = async (argv: string[]) => (await answerFlags(rt, argv)).answer.picks.map((p) => p.film.id);

const typed = (text: string) => ({ text });

/** One request in the words of each way in. */
interface Ask {
  app: object;
  api?: object;
  argv: string[];
}

const ASKS: Record<string, Ask> = {
  'no words at all': { app: {}, argv: [] },
  'a mood': { app: { moodId: 'cozy' }, api: { mood: 'cozy' }, argv: ['--mood', 'cozy'] },
  'a mood, a length and a company': { app: { moodId: 'tense', maxRuntimeMin: 120, company: 'couple' }, api: { mood: 'tense', maxRuntimeMin: 120, company: 'couple' }, argv: ['--mood', 'tense', '--max-runtime', '120', '--company', 'couple'] },
  'a mood with kids': { app: { moodId: 'feel_good', company: 'kids' }, api: { mood: 'feel_good', company: 'kids' }, argv: ['--mood', 'feel_good', '--company', 'kids'] },
};
const TEXTS = ['thriller', 'a slow drama under 2 hours', 'no horror or thriller', 'a comedy from the 1990s', 'a new film', 'lesser-known drama', 'a cozy film for the kids', 'like Arrival but lighter', 'zzqx vvkw'];
for (const text of TEXTS) ASKS[`"${text}"`] = { app: typed(text), argv: ['--text', text] };
// A typed company wins over the company of the form, whichever way the request came in.
ASKS['a text and a company'] = { app: { text: 'a drama for a date night', company: 'solo' }, argv: ['--text', 'a drama for a date night', '--company', 'solo'] };

describe('the app, the public API and the command line', () => {
  it.each(Object.entries(ASKS))('give the same picks for %s', async (_, ask) => {
    for (const k of [5, 10]) {
      const picks = await app({ ...ask.app, k });
      expect(await api({ ...(ask.api ?? ask.app), k })).toEqual(picks);
      expect(await line([...ask.argv, '--k', String(k)])).toEqual(picks);
    }
  });

  it('answer most of these requests with films', async () => {
    const pages = await Promise.all(Object.values(ASKS).map((ask) => line(ask.argv)));
    expect(pages.filter((p) => p.length === 0)).toHaveLength(1);
  });
});
