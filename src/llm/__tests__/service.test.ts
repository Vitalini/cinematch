import { desc, sql } from 'drizzle-orm';
import * as fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { film, profile, recommendationLog, tmdbDisplay } from '../../db/schema.ts';
import { byTitle, fixtureFilms, fixtureVector } from '../../engine/__tests__/fixture-source.ts';
import { MOOD_IDS, type Axis } from '../../engine/moods.ts';
import { recommend } from '../../engine/recommend.ts';
import { t, type AxisLevel } from '../../i18n/index.ts';
import { createPgSource } from '../../server/candidates.ts';
import { loadProfile } from '../../server/profile.ts';
import { loadTextNames } from '../../server/text-names.ts';
import { recommendForProfile, type RecommendBody, type RecommendResponse } from '../../server/recommend-service.ts';
import { createRuntime, type Runtime } from '../../server/runtime.ts';
import { createLlm, DEFAULT_MODEL, llmFromEnv, type Llm } from '../client.ts';
import { llmParseText, PARSE_TOOL } from '../parse-query.ts';
import { WHY_TOOL } from '../explain.ts';
import { blockNetwork, mockAnthropic, toolReply, type Answer } from './mock-anthropic.ts';

// Any file that exists stands in for the logo, so film images can be on.
vi.mock('../../data/tmdb/logo.ts', () => ({ TMDB_LOGO: 'package.json' }));

const embedder: Embedder = {
  model: 'stub',
  dim: EMBEDDING_DIM,
  async embed(texts) {
    return texts.map(() => fixtureVector(byTitle('Arrival')));
  },
};

let h: DbHandle;
let plain: Runtime;
let profileId: string;
let restore: () => void;

beforeAll(async () => {
  restore = blockNetwork();
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
  plain = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: 'x'.repeat(32), loadEmbedder: async () => embedder });
  const [p] = await h.db.insert(profile).values({}).returning({ id: profile.id });
  profileId = p!.id;
}, 60_000);
afterAll(async () => {
  await h.close();
  restore();
});

const llmWith = (answers: Answer[]) => {
  const api = mockAnthropic(answers);
  return { api, llm: createLlm({ apiKey: 'k', model: DEFAULT_MODEL, dailyCallCap: 10, timeoutMs: 4000 }, { fetch: api.fetch, log: () => {} }) };
};
const withLlm = (llm: Llm | null) => createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: 'x'.repeat(32), loadEmbedder: async () => embedder, llm });
const deps = async () => ({ embedder, names: await loadTextNames(h.db) });
/** A response without its per-call log id. */
const stable = (r: RecommendResponse) => ({ ...r, requestId: undefined });
const failed = () => Response.json({ type: 'error', error: { type: 'api_error', message: 'test' } }, { status: 500 });

describe('LLM text parser', () => {
  it('returns the request shape of the rule-based parser', async () => {
    const { llm } = llmWith([
      Response.json(
        toolReply(PARSE_TOOL.name, { maxRuntimeMin: 110, company: 'couple', seedTitle: 'Arrival', modifiers: ['lighter'], descriptive: 'warm and slow' }),
      ),
    ]);
    const parsed = await llmParseText('something like arrival but lighter for a date, under 110 minutes, warm and slow', llm, await deps());
    expect(parsed).not.toBeNull();
    expect(parsed!.rest).toBe('warm and slow');
    expect(parsed!.request).toMatchObject({ maxRuntimeMin: 110, company: 'couple', seed: { filmId: byTitle('Arrival'), modifiers: ['lighter'] } });
    expect(parsed!.request.queryVector).toBeInstanceOf(Float32Array);
  });

  it('never takes a seed film the user did not type', async () => {
    const { llm } = llmWith([Response.json(toolReply(PARSE_TOOL.name, { seedTitle: 'Arrival', moodId: 'cozy' }))]);
    const parsed = await llmParseText('something cozy', llm, await deps());
    expect(parsed!.request.seed).toBeUndefined();
    expect(parsed!.request.moodId).toBe('cozy');
  });

  it('reads a negated genre as the rules do: it lifts no never genre, filters nothing and leaves the genre out', async () => {
    const { llm } = llmWith([Response.json(toolReply(PARSE_TOOL.name, { genres: ['thriller', 'crime'], descriptive: 'a crime story, not a thriller' }))]);
    const parsed = await llmParseText('a crime story, not a thriller, no horror please', llm, await deps());
    expect(parsed!.request.namedGenres).toEqual(['crime']);
    expect(parsed!.request.genres).toEqual(['crime']);
    expect(parsed!.request.withoutGenres).toEqual(['horror', 'thriller']);
    const romcom = llmWith([Response.json(toolReply(PARSE_TOOL.name, { genres: ['comedy', 'romance'], descriptive: 'something funny' }))]);
    const funny = await llmParseText('something funny, not a romcom', romcom.llm, await deps());
    expect(funny!.request).toMatchObject({ namedGenres: ['comedy'], genres: ['comedy'], withoutGenres: ['romance'] });
  });

  it('reads a recency word by the rules, next to what the model returns', async () => {
    const { llm } = llmWith([Response.json(toolReply(PARSE_TOOL.name, { genres: ['comedy'], descriptive: 'new comedy' }))]);
    expect(await llmParseText('new comedy', llm, await deps())).toMatchObject({ recency: 'new', request: { genres: ['comedy'] } });
  });

  it('returns null on a malformed answer', async () => {
    const { llm } = llmWith([Response.json(toolReply(PARSE_TOOL.name, { company: 'friends' }))]);
    expect(await llmParseText('with friends', llm, await deps())).toBeNull();
  });
});

describe('recommend with the optional LLM', () => {
  const body: RecommendBody = { company: 'solo', text: 'a dark thriller under two hours', k: 5 };

  it('is off without a key, even with the flag on, and makes no call', async () => {
    expect(llmFromEnv({ LLM_ENABLED: true, LLM_DAILY_CALL_CAP: 10 })).toBeNull();
    expect(plain.llm).toBeNull();
  });

  it('falls back to the rules and templates when every call fails, with the same answer as without an LLM', async () => {
    const { api, llm } = llmWith([failed(), failed()]);
    const expected = stable(await recommendForProfile(plain, profileId, body));
    const got = stable(await recommendForProfile(await withLlm(llm), profileId, body));
    expect(api.calls).toHaveLength(2);
    expect(got).toEqual(expected);
    const [log] = await h.db.select().from(recommendationLog).orderBy(desc(recommendationLog.createdAt)).limit(1);
    expect(log!.llmUsed).toBe(false);
  });

  it('falls back with no call once the daily cap is reached', async () => {
    const api = mockAnthropic([]);
    const llm = createLlm({ apiKey: 'k', model: DEFAULT_MODEL, dailyCallCap: 0, timeoutMs: 4000 }, { fetch: api.fetch, log: () => {} });
    expect(stable(await recommendForProfile(await withLlm(llm), profileId, body))).toEqual(stable(await recommendForProfile(plain, profileId, body)));
    expect(api.calls).toHaveLength(0);
  });

  it('rewords a card line that keeps its lead, keeps the template for the others, and sends no TMDB data, critic score or other reason', async () => {
    const request: RecommendBody = { company: 'solo', moodId: 'tense', k: 5 };
    await h.db.update(film).set({ criticScores: [{ source: 'metacritic', value: 0.93 }], awardWins: 7 });
    const expected = await recommendForProfile(plain, profileId, request);
    const words = (n: number) => expected.items[n]!.whyKey.replace('feel:', '').split('+').map((w) => {
      const [axis, level] = w.split('-') as [Axis, AxisLevel];
      return t.axes[axis][level];
    });
    await h.db.insert(tmdbDisplay).values(expected.items.map((i, n) => ({ filmId: i.film.id, tmdbId: 500 + n, posterPath: `/p${n}.jpg`, backdropPath: `/b${n}.jpg`, backdropAsked: true, voteAverage: 7.1, voteCount: 50 })));
    const ids = expected.items.map((i) => i.film.id);
    const { api, llm } = llmWith([
      Response.json(
        toolReply(WHY_TOOL.name, {
          picks: [
            { filmId: ids[0], why: `Tonight is ${words(0).join(' and ')}.` },
            { filmId: ids[1], why: `As ${words(1).join(' and ')} as The Dark Knight.` },
            { filmId: ids[2], why: 'A great film for tonight.' },
            // The first four words of the card above it.
            { filmId: ids[3], why: `${expected.items[2]!.why.replace(/\.$/, '')}, but ${words(3).join(' and ')}.` },
          ],
        }),
      ),
    ]);
    for (const [name, value] of [['TMDB_API_TOKEN', 'test-token'], ['FILM_IMAGES', 'on']] as const) vi.stubEnv(name, value);
    const got = await recommendForProfile(await withLlm(llm), profileId, request);
    vi.unstubAllEnvs();
    await h.db.execute(sql`delete from tmdb_display`);
    await h.db.update(film).set({ criticScores: [], awardWins: 0 });

    expect(got.items.map((i) => i.film.id)).toEqual(ids);
    expect(got.items[0]!.why).toBe(`Tonight is ${words(0).join(' and ')}.`);
    expect(got.items.slice(1).map((i) => i.why)).toEqual(expected.items.slice(1).map((i) => i.why));
    // The details keep the template lines.
    expect(got.items.map((i) => i.reasons)).toEqual(expected.items.map((i) => i.reasons));

    const calls = api.calls.map((c) => c.body as { messages: Array<{ content: string }> });
    const sent = JSON.stringify(calls);
    expect(got.items[0]!.film).toMatchObject({ criticScore: 0.93, awardWins: 7 });
    expect(got.items[0]!.film.tmdb).toBeDefined();
    const tags = Object.values(got.items[0]!.film.images!);
    expect(tags).toHaveLength(2);
    for (const tag of tags) expect(sent).not.toContain(tag);
    expect(sent).not.toMatch(/tmdb|poster|backdrop|images|vote|\/[pb]0\.jpg|critic|93|award win/i);
    const facts = (JSON.parse(calls[0]!.messages[0]!.content) as Array<{ facts: string[] }>).map((p) => p.facts.at(-1));
    expect(facts).toEqual(expected.items.map((i) => i.why));
    const [log] = await h.db.select().from(recommendationLog).orderBy(desc(recommendationLog.createdAt)).limit(1);
    expect(log!.llmUsed).toBe(true);
  });

  it('marks the title inside a reworded line', async () => {
    const request: RecommendBody = { company: 'solo', seed: { filmId: byTitle('Arrival'), modifiers: [] }, k: 5 };
    const { items } = await recommendForProfile(plain, profileId, request);
    const near = items.find((i) => i.whyKey.startsWith('seed:'))!;
    expect(near.why.slice(near.whyTitle!.start, near.whyTitle!.start + near.whyTitle!.length)).toBe('Arrival');
    const { llm } = llmWith([Response.json(toolReply(WHY_TOOL.name, { picks: [{ filmId: near.film.id, why: 'You liked Arrival, so try this one tonight.' }] }))]);
    const got = (await recommendForProfile(await withLlm(llm), profileId, request)).items.find((i) => i.film.id === near.film.id)!;
    expect(got).toMatchObject({ why: 'You liked Arrival, so try this one tonight.', whyTitle: { start: 10, length: 7 } });
  });
});

describe('the reason lines and the ranking', () => {
  it('never change which films a request gets, or their order', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...MOOD_IDS),
        fc.constantFrom('solo' as const, 'kids' as const),
        fc.subarray(fixtureFilms.map((f) => f.id), { maxLength: 10 }),
        fc.constantFrom('feel:tone-low+pace-low', 'loved:Q1', 'plain:comedy:95', 'about:era_fit'),
        async (moodId, company, ids, key) => {
          const request = { moodId, company, excludeIds: ids };
          const { items } = await recommend({ request, profile: await loadProfile(h.db, profileId), catalogVersion: plain.catalogVersion }, { source: plain.source });
          const got = await recommendForProfile(plain, profileId, { moodId, company, k: 5, exclude: ids, taken: ids.map((filmId) => ({ filmId, key })) });
          expect(got.items.map((i) => i.film.id)).toEqual(items.map((i) => i.filmId));
        },
      ),
      { numRuns: 40 },
    );
  }, 60_000);
});
