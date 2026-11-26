import Anthropic from '@anthropic-ai/sdk';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openDb, type DbHandle } from '../../../../db/client.ts';
import { loadFixtureCatalog } from '../../../../db/fixture-catalog.ts';
import { filmMood, setupStep } from '../../../../db/schema.ts';
import { byTitle } from '../../../../engine/__tests__/fixture-source.ts';
import { blockNetwork } from '../../../../llm/__tests__/mock-anthropic.ts';
import { writeStep } from '../../../setup-state.ts';
import { BATCH_PRICE, CostCapError, EST, projectCostUsd, STEP, tagWithHaiku, usageCostUsd } from '../batch.ts';
import { filmPrompt, TAG_SYSTEM, TAG_TOOL } from '../prompt.ts';

/** What the fake batch service answers for one request: a valid tag, an invalid one, or an error. */
type Outcome = 'valid' | 'invalid' | 'errored';
const USAGE = { input_tokens: 2656, output_tokens: 350, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const VALID = { tone: 2, pace: 4, intensity: 3, complexity: 5, moods: [{ id: 'mind_bending', fit: 0.91 }, { id: 'tense', fit: 0.7 }], family_ok: false };

/**
 * A fake Message Batches API. Responses are written for the tests. A batch ends on the second
 * status check, and `outcome` decides each result from the film id and the batch number.
 */
function fakeBatches(outcome: (filmId: string, batch: number) => Outcome) {
  const batches: Array<{ id: string; requests: Array<{ custom_id: string; params: Record<string, unknown> }>; polls: number }> = [];
  const base = 'https://api.anthropic.com/v1/messages/batches';
  const batchJson = (b: (typeof batches)[number], ended: boolean) => ({
    id: b.id,
    type: 'message_batch',
    processing_status: ended ? 'ended' : 'in_progress',
    request_counts: { processing: ended ? 0 : b.requests.length, succeeded: 0, errored: 0, canceled: 0, expired: 0 },
    results_url: ended ? `${base}/${b.id}/results` : null,
    created_at: '2027-01-01T00:00:00Z',
    expires_at: '2027-01-02T00:00:00Z',
    ended_at: ended ? '2027-01-01T01:00:00Z' : null,
    archived_at: null,
    cancel_initiated_at: null,
  });
  const result = (customId: string, n: number) => {
    const o = outcome(customId, n);
    if (o === 'errored') return { custom_id: customId, result: { type: 'errored', error: { type: 'error', error: { type: 'api_error', message: 'test' } } } };
    const input = o === 'valid' ? VALID : { ...VALID, tone: 9 };
    return {
      custom_id: customId,
      result: {
        type: 'succeeded',
        message: { id: `msg_${customId}`, type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [{ type: 'tool_use', id: 'toolu_x', name: TAG_TOOL.name, input }], stop_reason: 'tool_use', stop_sequence: null, usage: USAGE },
      },
    };
  };
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url === base && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as { requests: (typeof batches)[number]['requests'] };
      const b = { id: `msgbatch_test_${batches.length + 1}`, requests: body.requests, polls: 0 };
      batches.push(b);
      return Response.json(batchJson(b, false));
    }
    const m = url.match(/batches\/(msgbatch_test_(\d+))(\/results)?$/);
    const b = m && batches.find((x) => x.id === m[1]);
    if (!b) throw new Error(`unexpected request ${init?.method ?? 'GET'} ${url}`);
    if (m[3]) return new Response(b.requests.map((r) => JSON.stringify(result(r.custom_id, Number(m[2])))).join('\n'));
    return Response.json(batchJson(b, ++b.polls >= 2));
  }) as typeof globalThis.fetch;
  return { client: new Anthropic({ apiKey: 'test-key', fetch, maxRetries: 0 }), batches };
}

let h: DbHandle;
let restore: () => void;
const A = byTitle('Arrival');
const B = byTitle('Memento');
const C = byTitle('Primer');
const noSleep = async () => {};

beforeAll(async () => {
  restore = blockNetwork();
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
}, 60_000);
afterAll(async () => {
  await h.close();
  restore();
});
beforeEach(async () => {
  await h.db.delete(setupStep).where(eq(setupStep.name, STEP));
  await h.db.update(filmMood).set({ method: 'zero_shot', methodVersion: 'zs-1' });
});

const rows = (ids: string[]) => h.db.select().from(filmMood).where(inArray(filmMood.filmId, ids));

describe('Haiku batch tagger', () => {
  it('builds forced tool calls with Wikidata and Wikipedia facts only', async () => {
    const fake = fakeBatches(() => 'valid');
    await tagWithHaiku(h.db, fake.client, { limit: 2, sleep: noSleep });
    const [first] = fake.batches[0]!.requests;
    expect(first!.params).toMatchObject({ model: 'claude-haiku-5-5', system: TAG_SYSTEM, tools: [TAG_TOOL], tool_choice: { type: 'tool', name: 'tag_film' } });
    expect(JSON.stringify(fake.batches[0]!.requests)).not.toMatch(/tmdb|poster|vote/i);
  });

  it('retries an invalid item once, then marks it failed and keeps its zero-shot tags', async () => {
    const outcome = (id: string, batch: number): Outcome => (id === B ? (batch === 1 ? 'invalid' : 'valid') : id === C ? 'errored' : 'valid');
    const fake = fakeBatches(outcome);
    const r = await tagWithHaiku(h.db, fake.client, { chunkSize: 5000, sleep: noSleep });
    const total = fake.batches[0]!.requests.length;

    expect(fake.batches).toHaveLength(2);
    expect(fake.batches[1]!.requests.map((x) => x.custom_id).sort()).toEqual([B, C].sort());
    expect(r).toMatchObject({ tagged: total - 1, failed: 1, batches: 2 });
    const tagged = await rows([A, B, C]);
    expect(tagged.find((x) => x.filmId === A)).toMatchObject({ method: 'haiku', methodVersion: 'haiku-1', tone: 2, complexity: 5, moods: VALID.moods });
    expect(tagged.find((x) => x.filmId === B)!.method).toBe('haiku');
    expect(tagged.find((x) => x.filmId === C)!.method).toBe('zero_shot');

    const [step] = await h.db.select().from(setupStep).where(eq(setupStep.name, STEP));
    expect(step).toMatchObject({ status: 'done', cursor: { pending: null, failed: [C] } });
  });

  it('adds up the cost from the reported usage', async () => {
    const fake = fakeBatches(() => 'valid');
    const r = await tagWithHaiku(h.db, fake.client, { limit: 4, sleep: noSleep });
    const perItem = (USAGE.input_tokens * BATCH_PRICE.input + USAGE.output_tokens * BATCH_PRICE.output) / 1e6;
    expect(usageCostUsd(USAGE)).toBeCloseTo(perItem, 12);
    expect(r.spentUsd).toBeCloseTo(4 * perItem, 12);
  });

  it('projects the planned cost for 12,000 films: about $2.64 at most, as the film text is capped', () => {
    const long = { id: 'Q1', title: 'A Film', year: 2001, runtimeMin: 100, genres: ['drama'], mpaRating: 'PG', text: 'word '.repeat(2000), textHash: '' };
    const perFilmInput = EST.overheadTokens + Math.ceil(filmPrompt(long).length / 4);
    expect(perFilmInput).toBeLessThanOrEqual(2656);
    const expected = (12_000 * perFilmInput * BATCH_PRICE.input + 12_000 * EST.outputTokens * BATCH_PRICE.output) / 1e6;
    expect(projectCostUsd(Array.from({ length: 12_000 }, () => long))).toBeCloseTo(expected, 9);
    expect(expected).toBeGreaterThan(2.5);
    expect(expected).toBeLessThanOrEqual(2.65);
  });

  it('stops before submitting when the projection passes the cap', async () => {
    const fake = fakeBatches(() => 'valid');
    await expect(tagWithHaiku(h.db, fake.client, { costCapUsd: 0.0001, sleep: noSleep })).rejects.toBeInstanceOf(CostCapError);
    expect(fake.batches).toHaveLength(0);
  });

  it('resumes an open batch instead of submitting it again', async () => {
    const fake = fakeBatches(() => 'valid');
    // A first run submitted a batch and stopped.
    await fake.client.messages.batches.create({ requests: [{ custom_id: A, params: { model: 'claude-haiku-5-5', max_tokens: 1, messages: [] } }] });
    await writeStep(h.db, STEP, 'running', { cursor: { pending: { batchId: 'msgbatch_test_1', filmIds: [A], attempt: 1 }, failed: [], spentUsd: 0.5 } });
    const r = await tagWithHaiku(h.db, fake.client, { limit: 2, sleep: noSleep });
    expect((await rows([A]))[0]!.method).toBe('haiku');
    expect(fake.batches.map((b) => b.requests.map((x) => x.custom_id))).toEqual([[A], expect.not.arrayContaining([A])]);
    expect(r.spentUsd).toBeGreaterThan(0.5);
  });
});
