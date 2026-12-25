import { beforeEach, expect, it, vi } from 'vitest';

const forgetNamedFilms = vi.fn();
const loadAfresh = vi.fn();
let job: { id: string; kind: string; status: string } | null;
vi.mock('../forget-visit.ts', () => ({ forgetNamedFilms }));
vi.mock('../fresh-page.ts', () => ({ loadAfresh }));
vi.mock('../admin/admin-client.ts', () => ({ admin: { get: async () => ({ job }) }, AdminApiError: Error }));

let poll: (next: typeof job) => Promise<{ forgotten: number; loads: number }>;
beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.useFakeTimers();
  const { refreshJob } = await import('../admin/hooks.ts');
  poll = async (next) => {
    job = next;
    refreshJob();
    await vi.advanceTimersByTimeAsync(0);
    return { forgotten: forgetNamedFilms.mock.calls.length, loads: loadAfresh.mock.calls.length };
  };
  return () => vi.useRealTimers();
});
const restore = (status: string, id = 'r1') => ({ id, kind: 'restore', status });

it('a restore forgets at its start and loads the page in full when it ends, from Backups or from Jobs', async () => {
  expect(await poll(null)).toEqual({ forgotten: 0, loads: 0 });
  expect(await poll(restore('running'))).toEqual({ forgotten: 1, loads: 0 });
  // No screen of Admin listens any more: the restore is followed to its end.
  job = restore('done');
  await vi.advanceTimersByTimeAsync(1500);
  expect([forgetNamedFilms.mock.calls.length, loadAfresh.mock.calls.length]).toEqual([2, 1]);
});

it('a restore that ends between two polls loads the page too', async () => {
  await poll({ id: 'b1', kind: 'backup', status: 'done' });
  expect(await poll(restore('done'))).toEqual({ forgotten: 1, loads: 1 });
});

it('a page that finds a finished restore on its first poll does not load again, nor does any other job', async () => {
  expect(await poll(restore('done'))).toEqual({ forgotten: 0, loads: 0 });
  expect(await poll(restore('done'))).toEqual({ forgotten: 0, loads: 0 });
  expect(await poll({ id: 'b1', kind: 'backup', status: 'running' })).toEqual({ forgotten: 0, loads: 0 });
  expect(await poll({ id: 'b1', kind: 'backup', status: 'done' })).toEqual({ forgotten: 0, loads: 0 });
});
