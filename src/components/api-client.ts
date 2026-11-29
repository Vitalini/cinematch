import { t } from '../i18n/index.ts';

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const isAbort = (err: unknown) => err instanceof DOMException && err.name === 'AbortError';

const MESSAGES: Record<string, string> = {
  model_unavailable: t.errors.model,
  invalid_json: t.errors.invalid,
  invalid_request: t.errors.invalid,
  unknown_film: t.errors.invalid,
  unknown_series: t.errors.invalid,
  network: t.errors.network,
};

/** Calls the CineMatch API and throws an `ApiError` with a dictionary message on failure. */
export async function api<T>(path: string, init: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? 'GET',
      headers: init.body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: init.signal,
    });
  } catch (err) {
    if (isAbort(err)) throw err;
    throw new ApiError('network', t.errors.network);
  }
  const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
  if (!res.ok) {
    const code = body?.error?.code ?? 'server_error';
    throw new ApiError(code, MESSAGES[code] ?? t.errors.generic);
  }
  return body as T;
}
