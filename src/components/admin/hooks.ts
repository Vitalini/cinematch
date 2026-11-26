'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { JobView } from '../../server/admin/jobs.ts';
import { admin, AdminApiError } from './admin-client.ts';

export type { JobView };

export interface AdminData<T> {
  data: T | null;
  error: unknown;
  loading: boolean;
  reload(): void;
  /** Replaces the data with a mutation's answer, without a second request. */
  setData(next: T): void;
}

/** GETs `/api/admin<path>` and again whenever `path` changes or `reload` is called; null waits. */
export function useAdminData<T>(path: string | null): AdminData<T> {
  const [state, setState] = useState<{ data: T | null; error: unknown; loading: boolean }>({ data: null, error: null, loading: path != null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (path == null) return;
    const ctrl = new AbortController();
    setState((s) => ({ ...s, loading: true, error: null }));
    admin
      .get<T>(path, ctrl.signal)
      .then((data) => setState({ data, error: null, loading: false }))
      .catch((error: unknown) => !ctrl.signal.aborted && setState((s) => ({ ...s, error, loading: false })));
    return () => ctrl.abort();
  }, [path, tick]);
  useEffect(() => {
    if (!(state.error instanceof AdminApiError) || state.error.code !== 'maintenance') return;
    const timer = setTimeout(() => setTick((n) => n + 1), 5000);
    return () => clearTimeout(timer);
  }, [state.error]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  const setData = useCallback((data: T) => setState({ data, error: null, loading: false }), []);
  return { ...state, reload, setData };
}

/** Waits until `value` has not changed for `ms`. */
export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/**
 * The running job, or the last one finished, shared by every screen: one poller per tab, every
 * 1.5 s while a job runs and every 10 s otherwise, only while a component listens.
 */
const jobStore: { job: JobView | null; listeners: Set<() => void>; timer: ReturnType<typeof setTimeout> | null; generation: number } = {
  job: null,
  listeners: new Set(),
  timer: null,
  generation: 0,
};

function schedule(gen: number) {
  if (gen !== jobStore.generation || jobStore.listeners.size === 0) return;
  jobStore.timer = setTimeout(() => void pollJob(gen), jobStore.job?.status === 'running' ? 1500 : 10_000);
}

async function pollJob(gen = jobStore.generation) {
  try {
    const { job } = await admin.get<{ job: JobView | null }>('/jobs/current');
    if (gen !== jobStore.generation) return;
    jobStore.job = job;
    jobStore.listeners.forEach((l) => l());
  } catch {
    // A failed poll keeps the last state; the next one tries again.
  }
  schedule(gen);
}

/** Polls now, for example right after a job was started. */
export function refreshJob(): void {
  if (jobStore.timer) clearTimeout(jobStore.timer);
  void pollJob(++jobStore.generation);
}

function subscribe(listener: () => void) {
  jobStore.listeners.add(listener);
  if (jobStore.listeners.size === 1) refreshJob();
  return () => {
    jobStore.listeners.delete(listener);
    if (jobStore.listeners.size === 0 && jobStore.timer) clearTimeout(jobStore.timer);
  };
}

export function useCurrentJob(): JobView | null {
  return useSyncExternalStore(
    subscribe,
    () => jobStore.job,
    () => null,
  );
}
