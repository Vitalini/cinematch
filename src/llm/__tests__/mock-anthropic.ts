/**
 * A stand-in for the Anthropic HTTP API. Every response body here is written for the tests;
 * none is copied from a real response. Nothing in these suites touches the network.
 */

export interface Captured {
  url: string;
  method: string;
  headers: Headers;
  body: unknown;
}

export type Answer = Response | ((req: Captured) => Response | Promise<Response>);

/** A Messages API reply whose only content block is one call of `tool`. */
export function toolReply(tool: string, input: unknown, extra: { stop_reason?: string; usage?: { input_tokens: number; output_tokens: number } } = {}) {
  return {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: 'claude-haiku-5-5',
    content: [{ type: 'tool_use', id: 'toolu_test', name: tool, input }],
    stop_reason: extra.stop_reason ?? 'tool_use',
    stop_sequence: null,
    usage: extra.usage ?? { input_tokens: 120, output_tokens: 40 },
  };
}

/** A fetch that serves `answers` in order and records every request. */
export function mockAnthropic(answers: Answer[]) {
  const calls: Captured[] = [];
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const req: Captured = {
      url: String(input instanceof Request ? input.url : input),
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(req);
    const next = answers.shift();
    if (!next) throw new Error(`unexpected request ${req.method} ${req.url}`);
    return typeof next === 'function' ? next(req) : next;
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

/** A fetch that never answers and fails only when the request is aborted. */
export const hangingFetch = (async (_input: string | URL | Request, init?: RequestInit) =>
  new Promise<Response>((_, reject) => {
    init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  })) as typeof globalThis.fetch;

/** Replaces the global fetch with one that fails the test, so no call can reach a real service. */
export function blockNetwork(): () => void {
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    throw new Error(`network is disabled in tests: ${String(input)}`);
  }) as typeof globalThis.fetch;
  return () => {
    globalThis.fetch = real;
  };
}
