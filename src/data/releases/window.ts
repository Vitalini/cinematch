import type { ReleaseWindow } from '../../engine/types.ts';

/** "New releases" holds a film from its release day until this many days after it. */
export const RECENT_DAYS = 56;

/** "Coming soon" looks this many days ahead. */
export const SOON_DAYS = 90;

/** The UTC day `days` after `day` (`YYYY-MM-DD`). */
export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The release days of "New releases" on `today`, both ends inclusive. */
export const recentWindow = (today: string): ReleaseWindow => ({ from: addDays(today, -RECENT_DAYS), to: today });

/** The release days of "Coming soon" on `today`, both ends inclusive. It starts the day after `recentWindow` ends. */
export const soonWindow = (today: string): ReleaseWindow => ({ from: addDays(today, 1), to: addDays(today, SOON_DAYS) });
