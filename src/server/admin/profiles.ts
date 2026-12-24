import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db/client.ts';
import { profile, profileTaste, reaction, recommendationLog, tvSeriesWatch } from '../../db/schema.ts';
import { minorRule } from '../../engine/age.ts';
import { textArray } from '../candidates.ts';
import { RATED_KINDS } from '../rating.ts';
import { cookieHeader, signProfileId } from '../session.ts';
import { AdminError, parseOr400 } from './http.ts';

export const profileKey = z.object({ id: z.uuid() });
export const renameBody = z.object({ label: z.string().trim().min(1).max(60).refine((s) => !s.includes('\0'), 'No NUL characters.') }).strict();

export async function requireProfile(db: Pick<Db, 'select'>, id: string) {
  const [row] = await db.select().from(profile).where(eq(profile.id, id));
  if (!row) throw new AdminError(404, 'not_found', 'No such profile.');
  return row;
}

export type AgeBand = 'under_13' | 'teen' | 'adult';

/** The band of a year of birth; the admin shows this and never the year. */
export function ageBand(birthYear: number | null, refYear: number): AgeBand | null {
  if (birthYear == null) return null;
  const rule = minorRule({ birthYear, refYear });
  return rule.childAge != null ? 'under_13' : rule.teenAge != null ? 'teen' : 'adult';
}

/**
 * Counts describe the latest marks, not the number of events in the reaction log. `ratings` counts
 * rated films. The year shows only as an age band and the "About you" answers only as filled or not.
 */
export async function listProfiles(db: Db, refYear = new Date().getUTCFullYear()) {
  const rows = await db.execute<{
    id: string; label: string | null; createdAt: string; lastSeenAt: string; birthYear: number | null; aboutFilled: boolean;
    filmMarks: number; ratings: number; seriesMarks: number;
  }>(sql`
    with latest as (
      select distinct on (profile_id, film_id) profile_id, film_id, kind
      from reaction order by profile_id, film_id, created_at desc, id desc
    )
    select p.id, p.label, p.created_at as "createdAt", p.last_seen_at as "lastSeenAt", p.birth_year as "birthYear",
      p.about is not null as "aboutFilled",
      (select count(*)::int from latest r where r.profile_id = p.id) as "filmMarks",
      (select count(*)::int from latest r where r.profile_id = p.id and r.kind = any(${textArray(RATED_KINDS)})) as ratings,
      (select count(*)::int from tv_series_watch w where w.profile_id = p.id) as "seriesMarks"
    from profile p order by p.created_at desc, p.id`);
  return rows.rows.map(({ birthYear, ...p }) => ({
    ...p,
    createdAt: new Date(p.createdAt).toISOString(),
    lastSeenAt: new Date(p.lastSeenAt).toISOString(),
    ageBand: ageBand(birthYear, refYear),
  }));
}

export async function renameProfile(db: Db, id: string, raw: unknown) {
  const body = parseOr400(renameBody, raw);
  const [row] = await db.update(profile).set(body).where(eq(profile.id, id)).returning({ id: profile.id, label: profile.label, createdAt: profile.createdAt, lastSeenAt: profile.lastSeenAt });
  if (!row) throw new AdminError(404, 'not_found', 'No such profile.');
  return row;
}

export async function resetMarks(db: Db, id: string) {
  return db.transaction(async (tx) => {
    await requireProfile(tx, id);
    await tx.delete(reaction).where(eq(reaction.profileId, id));
    await tx.delete(tvSeriesWatch).where(eq(tvSeriesWatch.profileId, id));
    await tx.delete(profileTaste).where(eq(profileTaste.profileId, id));
    // The log holds the lines of the cards, and a line may name a film that was loved.
    await tx.delete(recommendationLog).where(eq(recommendationLog.profileId, id));
    await tx.update(profile).set({ birthYear: null, about: null }).where(eq(profile.id, id));
    return { reset: true };
  });
}

export async function deleteProfile(db: Db, id: string) {
  return db.transaction(async (tx) => {
    await requireProfile(tx, id);
    await tx.delete(recommendationLog).where(eq(recommendationLog.profileId, id));
    await tx.delete(profile).where(eq(profile.id, id));
    return { deleted: true };
  });
}

export async function useProfile(db: Db, id: string, secret: string): Promise<string> {
  await requireProfile(db, id);
  return cookieHeader(signProfileId(id, secret));
}
