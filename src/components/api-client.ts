import { t } from '../i18n/index.ts';

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** A caller's abort. A time limit throws an `ApiError` with the code `timeout` instead. */
export const isAbort = (err: unknown) => err instanceof DOMException && err.name === 'AbortError';

const MESSAGES: Record<string, string> = {
  model_unavailable: t.errors.model,
  invalid_json: t.errors.invalid,
  invalid_request: t.errors.invalid,
  unknown_film: t.errors.invalid,
  unknown_series: t.errors.invalid,
  network: t.errors.network,
};

export interface ApiInit {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  /** Gives up after this many milliseconds with the code `timeout`. A caller's abort still throws an AbortError. */
  timeoutMs?: number;
}

/** The signal a call runs on: the caller's, or one that also aborts at the time limit. */
function deadline(signal: AbortSignal | undefined, ms: number | undefined) {
  if (ms === undefined) return { signal, timedOut: () => false, done: () => {} };
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, ms);
  const follow = () => ctrl.abort();
  if (signal?.aborted) ctrl.abort();
  else signal?.addEventListener('abort', follow, { once: true });
  return {
    signal: ctrl.signal,
    timedOut: () => timedOut,
    done: () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', follow);
    },
  };
}

/** Calls the CineMatch API and throws an `ApiError` with a dictionary message on failure. */
export async function api<T>(path: string, init: ApiInit = {}): Promise<T> {
  const limit = deadline(init.signal, init.timeoutMs);
  const timeout = () => new ApiError('timeout', t.errors.timeout);
  try {
    let res: Response;
    try {
      res = await fetch(path, {
        method: init.method ?? 'GET',
        headers: init.body !== undefined ? { 'content-type': 'application/json' } : undefined,
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        signal: limit.signal,
      });
    } catch (err) {
      if (limit.timedOut()) throw timeout();
      if (isAbort(err)) throw err;
      throw new ApiError('network', t.errors.network);
    }
    const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
    if (limit.timedOut()) throw timeout();
    if (!res.ok) {
      const code = body?.error?.code ?? 'server_error';
      throw new ApiError(code, MESSAGES[code] ?? t.errors.generic);
    }
    return body as T;
  } finally {
    limit.done();
  }
}
