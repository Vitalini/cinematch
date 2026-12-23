import { desc, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { profile, recommendationLog, tmdbDisplay } from '../../db/schema.ts';
import { byTitle, fixtureVector } from '../../engine/__tests__/fixture-source.ts';
import { createPgSource } from '../../server/candidates.ts';
import { loadTextNames } from '../../server/text-names.ts';
import { recommendForProfile, type RecommendBody, type RecommendResponse } from '../../server/recommend-service.ts';
import { createRuntime, type Runtime } from '../../server/runtime.ts';
import { createLlm, DEFAULT_MODEL, llmFromEnv, type Llm } from '../client.ts';
import { llmParseText, PARSE_TOOL } from '../parse-query.ts';
import { WHY_TOOL } from '../explain.ts';
import { blockNetwork, mockAnthropic, toolReply, type Answer } from './mock-anthropic.ts';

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

  it('rewords card lines that pass the fact check, keeps the template for a foreign title, and sends no TMDB data', async () => {
    const expected = await recommendForProfile(plain, profileId, { company: 'solo', moodId: 'tense', k: 5 });
    const [first, second] = expected.items;
    await h.db.insert(tmdbDisplay).values(expected.items.map((i, n) => ({ filmId: i.film.id, tmdbId: 500 + n, posterPath: `/p${n}.jpg`, voteAverage: 7.1, voteCount: 50 })));
    const { api, llm } = llmWith([
      Response.json(
        toolReply(WHY_TOOL.name, {
          picks: [
            { filmId: first!.film.id, why: `A tense night with ${first!.film.title}.` },
            { filmId: second!.film.id, why: 'As gripping as The Dark Knight.' },
          ],
        }),
      ),
    ]);
    const got = await recommendForProfile(await withLlm(llm), profileId, { company: 'solo', moodId: 'tense', k: 5 });
    await h.db.execute(sql`delete from tmdb_display`);

    expect(got.items.map((i) => i.film.id)).toEqual(expected.items.map((i) => i.film.id));
    expect(got.items[0]!.why).toBe(`A tense night with ${first!.film.title}.`);
    expect(got.items[1]!.why).toBe(second!.why);
    expect(got.items.slice(2).map((i) => i.why)).toEqual(expected.items.slice(2).map((i) => i.why));
    // The details keep the template lines.
    expect(got.items.map((i) => i.reasons)).toEqual(expected.items.map((i) => i.reasons));

    const sent = JSON.stringify(api.calls.map((c) => c.body));
    expect(got.items[0]!.film.tmdb).toBeDefined();
    expect(sent).not.toMatch(/tmdb|poster|vote|\/p0\.jpg/i);
    const [log] = await h.db.select().from(recommendationLog).orderBy(desc(recommendationLog.createdAt)).limit(1);
    expect(log!.llmUsed).toBe(true);
  });
});
