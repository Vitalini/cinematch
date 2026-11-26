import { eq } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { setupStep } from '../db/schema.ts';

export type StepStatus = 'pending' | 'running' | 'done' | 'failed';
export type StepCounts = Record<string, number | string>;

export async function readStep(db: Db, name: string) {
  const [row] = await db.select().from(setupStep).where(eq(setupStep.name, name));
  return row ?? null;
}

export async function writeStep(
  db: Db,
  name: string,
  status: StepStatus,
  fields: { cursor?: unknown; counts?: StepCounts } = {},
): Promise<void> {
  const row = { name, status, ...fields, updatedAt: new Date() };
  await db.insert(setupStep).values(row).onConflictDoUpdate({ target: setupStep.name, set: row });
}

/** A `writeStep` that records nothing: a per-title run of a step leaves the step record as it is. */
export const noStep: typeof writeStep = async () => {};

/** Prints measured rate and ETA for a long step. */
export function progress(label: string, done: number, total: number, startedAt: number): string {
  const secs = (Date.now() - startedAt) / 1000;
  const rate = done / Math.max(secs, 0.001);
  const eta = rate > 0 ? (total - done) / rate : NaN;
  return `${label}: ${done}/${total} in ${fmt(secs)}, ${rate.toFixed(rate < 1 ? 2 : 1)}/s, ETA ${Number.isFinite(eta) ? fmt(eta) : '?'}`;
}

export function fmt(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = Math.round(secs % 60);
  return m > 0 ? `${m}m${String(s).padStart(2, '0')}s` : `${s}s`;
}
