'use client';

import { useEffect, useState } from 'react';
import { t } from '../i18n/index.ts';
import { ApiError } from './api-client.ts';

/** The lists and Stats: give up after 10 s; say "still working" after 5 s. */
export const LOAD_LIMIT_MS = 10_000;
export const LOAD_SLOW_MS = 5_000;

/**
 * True once `key` has stayed the same for `ms` milliseconds; false again for a new key or null.
 * A loading state passes itself as the key, so a new request starts the wait over.
 */
export function useSlow(key: object | null, ms: number): boolean {
  const [slowKey, setSlowKey] = useState<object | null>(null);
  useEffect(() => {
    if (key === null) return;
    const timer = setTimeout(() => setSlowKey(key), ms);
    return () => clearTimeout(timer);
  }, [key, ms]);
  return key !== null && slowKey === key;
}

/** The line a load shows once it has taken long; the live region around it reads it out. */
export function SlowNote() {
  return (
    <p className="note" data-testid="state-slow">
      {t.tonight.slow}
    </p>
  );
}

/** What a failed load says: the timeout line for a timeout, else the screen's own line. */
export const loadErrorText = (err: unknown, fallback: string) => (err instanceof ApiError && err.code === 'timeout' ? err.message : fallback);

/** A load that failed: the reason and Try again. */
export function LoadError({ testId, message, onRetry }: { testId: string; message: string; onRetry(): void }) {
  return (
    <div className="state state-error" role="alert" data-testid={testId}>
      <p>{message}</p>
      <button type="button" className="button button-ghost" onClick={onRetry}>
        {t.tonight.retry}
      </button>
    </div>
  );
}
