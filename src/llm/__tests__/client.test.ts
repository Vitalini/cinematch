import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createLlm, DEFAULT_MODEL, llmConfig, llmFromEnv, llmOffReason, type LlmConfig } from '../client.ts';
import { blockNetwork, hangingFetch, mockAnthropic, toolReply } from './mock-anthropic.ts';

let restore: () => void;
beforeAll(() => {
  restore = blockNetwork();
});
afterAll(() => restore());

const config: LlmConfig = { apiKey: 'test-key', model: DEFAULT_MODEL, dailyCallCap: 300, timeoutMs: 4000 };
const call = {
  system: 'system text',
  user: 'user text',
  tool: { name: 'echo', input_schema: { type: 'object' as const, properties: { n: { type: 'integer' } } } },
  schema: z.object({ n: z.number().int() }).strict(),
  maxTokens: 256,
};
const quiet = { log: () => {} };

describe('LLM switch', () => {
  it('is off unless both the flag and the key are set', () => {
    expect(llmOffReason({})).toBe('ANTHROPIC_API_KEY not set');
    expect(llmOffReason({ LLM_ENABLED: true })).toBe('ANTHROPIC_API_KEY not set');
    expect(llmOffReason({ ANTHROPIC_API_KEY: 'k' })).toBe('LLM_ENABLED is not true');
    expect(llmConfig({ ANTHROPIC_API_KEY: 'k', LLM_ENABLED: false })).toBeNull();
    expect(llmFromEnv({ LLM_ENABLED: true })).toBeNull();
  });

  it('defaults to Claude Haiku, 300 calls a day and a 4 s timeout', () => {
    expect(llmConfig({ ANTHROPIC_API_KEY: 'k', LLM_ENABLED: true })).toEqual({ apiKey: 'k', model: 'claude-haiku-5-5', dailyCallCap: 300, timeoutMs: 4000 });
    expect(llmConfig({ ANTHROPIC_API_KEY: 'k', LLM_ENABLED: true, LLM_MODEL: 'other-model', LLM_DAILY_CALL_CAP: 5 })).toMatchObject({ model: 'other-model', dailyCallCap: 5 });
  });
});

describe('LLM client', () => {
  it('sends one forced tool call to the Messages API and returns the validated input', async () => {
    const api = mockAnthropic([Response.json(toolReply('echo', { n: 3 }))]);
    const llm = createLlm(config, { fetch: api.fetch, ...quiet });
    expect(await llm.callTool(call)).toEqual({ n: 3 });
    expect(api.calls).toHaveLength(1);
    const [req] = api.calls;
    expect(req!.url).toBe('https://api.anthropic.com/v1/messages');
    expect(req!.headers.get('authorization')).toBe('Bearer test-key');
    expect(req!.body).toEqual({
      model: 'claude-haiku-5-5',
      max_tokens: 256,
      system: 'system text',
      messages: [{ role: 'user', content: 'user text' }],
      tools: [call.tool],
      tool_choice: { type: 'tool', name: 'echo' },
      output_config: { effort: 'low' },
    });
  });

  it('falls back on an API error, a malformed input or another stop reason, with one attempt each', async () => {
    const api = mockAnthropic([
      Response.json({ type: 'error', error: { type: 'overloaded_error', message: 'test' } }, { status: 529 }),
      Response.json(toolReply('echo', { n: 'three' })),
      Response.json(toolReply('echo', { n: 1 }, { stop_reason: 'max_tokens' })),
    ]);
    const llm = createLlm(config, { fetch: api.fetch, ...quiet });
    expect(await llm.callTool(call)).toBeNull();
    expect(await llm.callTool(call)).toBeNull();
    expect(await llm.callTool(call)).toBeNull();
    expect(api.calls).toHaveLength(3);
    expect(llm.stats).toEqual({ calls: 3, fallbacks: 3 });
  });

  it('gives up after the timeout', async () => {
    const llm = createLlm({ ...config, timeoutMs: 50 }, { fetch: hangingFetch, ...quiet });
    const started = Date.now();
    expect(await llm.callTool(call)).toBeNull();
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('stops calling at the daily cap and starts again the next day', async () => {
    let now = new Date('2027-01-01T10:00:00Z');
    const api = mockAnthropic([Response.json(toolReply('echo', { n: 1 })), Response.json(toolReply('echo', { n: 2 })), Response.json(toolReply('echo', { n: 3 }))]);
    const llm = createLlm({ ...config, dailyCallCap: 2 }, { fetch: api.fetch, now: () => now, ...quiet });
    expect(await llm.callTool(call)).toEqual({ n: 1 });
    expect(await llm.callTool(call)).toEqual({ n: 2 });
    expect(await llm.callTool(call)).toBeNull();
    expect(api.calls).toHaveLength(2);
    now = new Date('2027-01-02T00:00:01Z');
    expect(await llm.callTool(call)).toEqual({ n: 3 });
  });
});
