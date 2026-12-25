import { eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db/client.ts';
import { film, profile, reaction, REACTION_KINDS, tvSeries, tvSeriesWatch } from '../../db/schema.ts';
import { textArray } from '../candidates.ts';
import { SEEN_KINDS } from '../rating.ts';
import { rebuildTaste } from '../reactions.ts';
import { AdminError, parseOr400 } from './http.ts';
import { requireProfile } from './profiles.ts';

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_MARKS = 100_000;
const qid = z.string().regex(/^Q\d{1,12}$/);
// Preserve database microseconds: truncating them can change which event wins or defeat deduplication.
const timestamp = z.iso.datetime().refine((s) => (s.split('.')[1]?.length ?? 1) <= 7, 'Use at most six fractional digits.')
  // A future time would win every later merge; the database refuses years before 1 AD.
  .refine((s) => s >= '1970-01-01' && Date.parse(s) <= Date.now() + 86_400_000, 'Use a time from 1970 to now.')
  .transform((s) => s.replace(/(?:\.(\d+))?Z$/, (_, fraction: string | undefined) => `.${(fraction ?? '').padEnd(6, '0')}Z`));
const rating = z.number().int().min(1).max(10).nullable();
const reactionMark = z.object({ filmId: qid, kind: z.enum(REACTION_KINDS), rating, createdAt: timestamp }).strict();
const seriesMark = z.object({
  seriesId: qid, seasonsSeen: z.number().int().min(1).max(32767).nullable(), rating, markedAt: timestamp, updatedAt: timestamp,
}).strict();
export const marksSchema = z.object({
  format: z.literal('cinematch-profile-marks'), version: z.literal(1), exportedAt: timestamp,
  label: z.string().trim().min(1).max(60).refine((s) => !s.includes('\0'), 'No NUL characters.').nullable(),
  reactions: z.array(reactionMark).max(MAX_MARKS), series: z.array(seriesMark).max(MAX_MARKS),
}).strict().refine((v) => v.reactions.length + v.series.length <= MAX_MARKS, 'At most 100,000 marks are allowed.');
export type MarksFile = z.infer<typeof marksSchema>;

/** Bound the streamed body too; Content-Length is optional and cannot be trusted. */
export async function readMarks(req: Request): Promise<MarksFile> {
  if (Number(req.headers.get('content-length')) > MAX_BYTES) throw new AdminError(400, 'invalid_request', 'The marks file exceeds 5 MB.');
  const reader = req.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (reader) {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BYTES) {
          await reader.cancel();
          throw new AdminError(400, 'invalid_request', 'The marks file exceeds 5 MB.');
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
  }
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new AdminError(400, 'invalid_json', 'The body is not valid JSON.');
  }
  return parseOr400(marksSchema, raw);
}

const iso = (column: ReturnType<typeof sql>) => sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

export async function exportMarks(db: Db, id: string): Promise<MarksFile> {
  const p = await requireProfile(db, id);
  const reactions = await db.select({ filmId: reaction.filmId, kind: reaction.kind, rating: reaction.rating, createdAt: iso(sql`${reaction.createdAt}`) })
    .from(reaction).where(eq(reaction.profileId, id)).orderBy(reaction.createdAt, reaction.id);
  const series = await db.select({
    seriesId: tvSeriesWatch.seriesId, seasonsSeen: tvSeriesWatch.seasonsSeen, rating: tvSeriesWatch.rating,
    markedAt: iso(sql`${tvSeriesWatch.markedAt}`), updatedAt: iso(sql`${tvSeriesWatch.updatedAt}`),
  }).from(tvSeriesWatch).where(eq(tvSeriesWatch.profileId, id)).orderBy(tvSeriesWatch.seriesId);
  return { format: 'cinematch-profile-marks', version: 1, exportedAt: new Date().toISOString(), label: p.label, reactions, series };
}

const eventKey = (r: MarksFile['reactions'][number]) => JSON.stringify([r.filmId, r.kind, r.rating, r.createdAt]);

/**
 * Deletes each "Seen it" that comes after a mark that already said so. It would hide the rating, and the
 * app never writes one (`addReaction`), but two logs merged by time can hold it.
 */
const dropEmptySeen = (db: Db, profileId: string) =>
  db.delete(reaction).where(sql`${reaction.id} in (
    select id from (
      select id, kind, lag(kind) over (partition by film_id order by created_at, id) as before
      from reaction where profile_id = ${profileId} and kind <> 'watchlist'
    ) marks where kind = 'watched' and before = any(${textArray(SEEN_KINDS)})
  )`).returning({ id: reaction.id });

/**
 * Merge atomically. The first write puts imports into the same profile in a row, and marks the profile as
 * seen: a clean-up of empty profiles that waits for this row then reads it again and leaves it alone.
 */
export async function importMarks(db: Db, id: string | null, raw: unknown) {
  const file = parseOr400(marksSchema, raw);
  return db.transaction(async (tx) => {
    const profileId = id ?? (await tx.insert(profile).values({ label: file.label }).returning({ id: profile.id }))[0]!.id;
    await tx.update(profile).set({ lastSeenAt: sql`now()` }).where(eq(profile.id, profileId));
    await requireProfile(tx, profileId);
    // Drizzle transactions expose the same query methods used by exportMarks and rebuildTaste.
    const dbTx = tx as unknown as Db;
    const existing = await exportMarks(dbTx, profileId);
    const keys = new Set(existing.reactions.map(eventKey));
    const summary = { profileId, imported: 0, skipped: 0, unknown: 0 };
    const events = [...file.reactions].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    // "Not seen" is no longer a mark, and an older file may still carry it. As migration 0004 does,
    // a film whose latest event in the file is "not seen" is left out whole, so the love or
    // watchlist mark under it does not come back.
    const added = new Set<number>();
    const latestKind = new Map(events.map((r) => [r.filmId, r.kind]));
    const notSeen = new Set([...latestKind].flatMap(([filmId, kind]) => (kind === 'not_seen' ? [filmId] : [])));
    for (let offset = 0; offset < events.length; offset += 500) {
      const batch = events.slice(offset, offset + 500);
      const known = new Set((await tx.select({ id: film.id }).from(film).where(inArray(film.id, batch.map((r) => r.filmId)))).map((r) => r.id));
      const values: (Omit<typeof reaction.$inferInsert, 'createdAt'> & { createdAt: ReturnType<typeof sql> })[] = [];
      for (const r of batch) {
        if (!known.has(r.filmId)) { summary.unknown++; continue; }
        const key = eventKey(r);
        if (r.kind === 'not_seen' || notSeen.has(r.filmId) || keys.has(key)) { summary.skipped++; continue; }
        keys.add(key);
        values.push({ ...r, profileId, createdAt: sql`${r.createdAt}::timestamptz` });
        summary.imported++;
      }
      if (values.length) for (const { id } of await tx.insert(reaction).values(values).returning({ id: reaction.id })) added.add(id);
    }
    const dropped = (await dropEmptySeen(dbTx, profileId)).filter((r) => added.has(r.id)).length;
    summary.imported -= dropped;
    summary.skipped += dropped;
    const current = new Map(existing.series.map((r) => [r.seriesId, r]));
    for (let offset = 0; offset < file.series.length; offset += 500) {
      const batch = file.series.slice(offset, offset + 500);
      const known = new Set((await tx.select({ id: tvSeries.id }).from(tvSeries).where(inArray(tvSeries.id, batch.map((r) => r.seriesId)))).map((r) => r.id));
      for (const r of batch) {
        if (!known.has(r.seriesId)) { summary.unknown++; continue; }
        const old = current.get(r.seriesId);
        if (old && old.updatedAt >= r.updatedAt) { summary.skipped++; continue; }
        const value = { seasonsSeen: r.seasonsSeen, rating: r.rating, markedAt: sql`${r.markedAt}::timestamptz`, updatedAt: sql`${r.updatedAt}::timestamptz` };
        await tx.insert(tvSeriesWatch).values({ profileId, seriesId: r.seriesId, ...value })
          .onConflictDoUpdate({ target: [tvSeriesWatch.profileId, tvSeriesWatch.seriesId], set: value });
        current.set(r.seriesId, r);
        summary.imported++;
      }
    }
    await rebuildTaste(dbTx, profileId);
    return summary;
  });
}
