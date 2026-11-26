import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db/client.ts';
import { profile, profileTaste, reaction, recommendationLog, tvSeriesWatch } from '../../db/schema.ts';
import { cookieHeader, signProfileId } from '../session.ts';
import { AdminError, parseOr400 } from './http.ts';

export const profileKey = z.object({ id: z.uuid() });
export const renameBody = z.object({ label: z.string().trim().min(1).max(60).refine((s) => !s.includes('\0'), 'No NUL characters.') }).strict();

export async function requireProfile(db: Pick<Db, 'select'>, id: string) {
  const [row] = await db.select().from(profile).where(eq(profile.id, id));
  if (!row) throw new AdminError(404, 'not_found', 'No such profile.');
  return row;
}

/** Counts describe the latest marks, not the number of events in the reaction log. */
export async function listProfiles(db: Db) {
  const rows = await db.execute<{
    id: string; label: string | null; createdAt: string; lastSeenAt: string;
    filmMarks: number; ratings: number; seriesMarks: number;
  }>(sql`
    with latest as (
      select distinct on (profile_id, film_id) profile_id, film_id, rating
      from reaction order by profile_id, film_id, created_at desc, id desc
    )
    select p.id, p.label, p.created_at as "createdAt", p.last_seen_at as "lastSeenAt",
      (select count(*)::int from latest r where r.profile_id = p.id) as "filmMarks",
      (select count(*)::int from latest r where r.profile_id = p.id and r.rating is not null) as ratings,
      (select count(*)::int from tv_series_watch w where w.profile_id = p.id) as "seriesMarks"
    from profile p order by p.created_at desc, p.id`);
  return rows.rows.map((p) => ({ ...p, createdAt: new Date(p.createdAt).toISOString(), lastSeenAt: new Date(p.lastSeenAt).toISOString() }));
}

export async function renameProfile(db: Db, id: string, raw: unknown) {
  const body = parseOr400(renameBody, raw);
  const [row] = await db.update(profile).set(body).where(eq(profile.id, id)).returning();
  if (!row) throw new AdminError(404, 'not_found', 'No such profile.');
  return row;
}

export async function resetMarks(db: Db, id: string) {
  return db.transaction(async (tx) => {
    await requireProfile(tx, id);
    await tx.delete(reaction).where(eq(reaction.profileId, id));
    await tx.delete(tvSeriesWatch).where(eq(tvSeriesWatch.profileId, id));
    await tx.delete(profileTaste).where(eq(profileTaste.profileId, id));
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
