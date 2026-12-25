import { useEffect, useState } from 'react';
import { t } from '../i18n/index.ts';
import type { ReleaseListWindow } from '../server/release-list.ts';
import type { ProfileReleaseList, ReleaseCompany, ReleaseOrder } from '../server/releases.ts';
import { api } from './api-client.ts';
import { LOAD_LIMIT_MS, loadErrorText } from './LoadState.tsx';
import { noteUse } from './visits.ts';

/** `none`: the lists were never filled. */
export type Releases = { status: 'loading' } | { status: 'none' } | { status: 'error'; message: string; retry(): void } | { status: 'done'; list: ProfileReleaseList };

/** The heading over the list, on Tonight and on the page of the lists. */
export const RELEASES_TITLE = 'releases-title';

/** For "Try again": the button goes when the list loads again, so the heading takes the focus. */
export const focusReleases = () => document.getElementById(RELEASES_TITLE)?.focus({ preventScroll: true });

/**
 * The release list of this profile, asked for once `ready`. Another question drops the list in the
 * same render, and the answer of the earlier request with it.
 */
export function useReleases(ready: boolean, { window, order, company }: { window: ReleaseListWindow; order: ReleaseOrder; company?: ReleaseCompany }): Releases {
  const query = String(new URLSearchParams({ window, order, ...(company && { company }) }));
  const [answer, setAnswer] = useState<{ query: string; list?: ProfileReleaseList; error?: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!ready) return;
    const ctrl = new AbortController();
    const settle = (result: { list: ProfileReleaseList } | { error: string }) => !ctrl.signal.aborted && setAnswer({ query, ...result });
    api<ProfileReleaseList>(`/api/v1/profile/fresh?${query}`, { signal: ctrl.signal, timeoutMs: LOAD_LIMIT_MS })
      .then((list) => settle({ list }))
      .catch((err) => settle({ error: loadErrorText(err, t.releases.failed) }));
    return () => ctrl.abort();
  }, [ready, query, attempt]);
  if (!answer || answer.query !== query) return { status: 'loading' };
  const { list, error } = answer;
  if (!list) {
    const retry = () => {
      setAnswer(null);
      setAttempt((n) => n + 1);
    };
    return { status: 'error', message: error!, retry };
  }
  return list.asOf == null ? { status: 'none' } : { status: 'done', list };
}

let listening = false;

/** The start of the visit before this one, read once the page is live. Each tap and key, on any later screen too, keeps the visit going. */
export function useVisitBefore(): number | null {
  const [before, setBefore] = useState<number | null>(null);
  useEffect(() => {
    setBefore(noteUse(Date.now()));
    if (listening) return;
    listening = true;
    for (const use of ['pointerdown', 'keydown']) document.addEventListener(use, () => noteUse(Date.now()), { capture: true, passive: true });
  }, []);
  return before;
}
