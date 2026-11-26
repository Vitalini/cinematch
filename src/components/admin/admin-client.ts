import { t } from '../../i18n/index.ts';

/**
 * The one way admin screens call `/api/admin`. Mutations always send JSON (an empty body is
 * `{}`), as the access rules require; a 503 `maintenance` during a restore is retried with
 * back-off; every failure becomes an `AdminApiError` whose message comes from the dictionary.
 */
export class AdminApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** The dictionary message for an error code, else the server's own message, else a generic one. */
export function errorMessage(err: unknown): string {
  if (err instanceof AdminApiError) return t.admin.errors[err.code] ?? (err.message || t.admin.errors.server_error!);
  return t.admin.errors.server_error!;
}

/** Waits before each retry of a 503 `maintenance`; then the error is reported. */
export const MAINTENANCE_BACKOFF_MS = [1000, 2000, 4000, 8000];

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export interface AdminClient {
  get<T>(path: string, signal?: AbortSignal): Promise<T>;
  post<T>(path: string, body?: unknown): Promise<T>;
  patch<T>(path: string, body?: unknown): Promise<T>;
  del<T>(path: string, body?: unknown): Promise<T>;
}

async function errorOf(res: Response): Promise<AdminApiError> {
  const body = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } & Record<string, unknown> } | null;
  const { code, message, ...extra } = body?.error ?? {};
  return new AdminApiError(res.status, code ?? (res.status === 404 ? 'not_found' : 'server_error'), message ?? '', extra);
}

export function createAdminClient(opts: { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>; backoff?: readonly number[] } = {}): AdminClient {
  const doFetch = opts.fetch ?? ((input, init) => fetch(input, init));
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const backoff = opts.backoff ?? MAINTENANCE_BACKOFF_MS;

  async function call<T>(method: Method, path: string, body: unknown, signal?: AbortSignal): Promise<T> {
    const init: RequestInit = { method, credentials: 'same-origin', headers: { accept: 'application/json' }, signal };
    if (method !== 'GET') init.headers = { accept: 'application/json', 'content-type': 'application/json' };
    if (method !== 'GET') init.body = JSON.stringify(body ?? {});
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await doFetch(`/api/admin${path}`, init);
      } catch (err) {
        if (signal?.aborted) throw err;
        throw new AdminApiError(0, 'network', '');
      }
      if (res.ok) return (res.status === 204 ? null : await res.json()) as T;
      const err = await errorOf(res);
      if (err.code !== 'maintenance' || attempt >= backoff.length) throw err;
      await sleep(backoff[attempt]!);
    }
  }

  return {
    get: (path, signal) => call('GET', path, undefined, signal),
    post: (path, body) => call('POST', path, body),
    patch: (path, body) => call('PATCH', path, body),
    del: (path, body) => call('DELETE', path, body),
  };
}

export const admin = createAdminClient();

/** A query string from the set values only: `{ q: 'a', page: 2, kind: undefined }` → `?q=a&page=2`. */
export function query(params: Record<string, string | number | boolean | null | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '' && v !== false) p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** Whether this tab may show the Admin entry: asked once per tab session, kept in sessionStorage. */
export const ADMIN_STATUS_KEY = 'cm-admin-available';
export function rememberAdminAvailable(available: boolean): void {
  try {
    sessionStorage.setItem(ADMIN_STATUS_KEY, available ? '1' : '0');
    window.dispatchEvent(new Event(ADMIN_STATUS_KEY));
  } catch {
    // Storage can be off; the entry then follows the next status call.
  }
}
