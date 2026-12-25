import { t } from '../../i18n/index.ts';

export function progressPercent(done: number, total: number | null): number | null {
  if (total == null || !Number.isFinite(total) || total <= 0 || !Number.isFinite(done)) return null;
  return Math.max(0, Math.min(100, done / total * 100));
}

export function formatDuration(ms: number): string {
  const seconds = Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 1000)) : 0;
  return t.admin.job.duration(Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60);
}

export function estimateRemaining(elapsedMs: number, done: number, total: number | null): number | null {
  const percent = progressPercent(done, total);
  if (percent == null || percent <= 0 || elapsedMs <= 0 || !Number.isFinite(elapsedMs)) return null;
  return elapsedMs * (100 - percent) / percent;
}

export function growCount(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 2000 ? n : null;
}

/** What a job card sends. Only a job that changes the catalog takes the backup switch, and the server refuses a field it does not know. */
export function jobParams(meta: { kind: string; changesCatalog: boolean }, backupFirst: boolean, count: string): Record<string, unknown> {
  return { ...(meta.changesCatalog ? { backupFirst } : {}), ...(meta.kind === 'grow' ? { n: growCount(count) } : {}) };
}
