import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, eq, isNull, notExists, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { profile, reaction, recommendationLog, tvSeriesWatch } from '../db/schema.ts';
import { deleteOldRows } from './film-images/rows.ts';
import type { Runtime } from './runtime.ts';

/** The device cookie: `<profile uuid>.<HMAC-SHA256 of the uuid>`, base64url. */
export const COOKIE_NAME = 'cm_device';
const MAX_AGE_S = 400 * 24 * 60 * 60;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const mac = (id: string, secret: string) => createHmac('sha256', secret).update(id).digest('base64url');

export const signProfileId = (id: string, secret: string) => `${id}.${mac(id, secret)}`;

/** The profile id of a signed cookie value, or null when the value is malformed or tampered with. */
export function verifyProfileId(value: string | undefined, secret: string): string | null {
  if (!value) return null;
  const dot = value.indexOf('.');
  const id = value.slice(0, dot);
  if (dot < 0 || !UUID_RE.test(id)) return null;
  const given = Buffer.from(value.slice(dot + 1));
  const expected = Buffer.from(mac(id, secret));
  return given.length === expected.length && timingSafeEqual(given, expected) ? id : null;
}

export function readCookie(header: string | null, name: string): string | undefined {
  for (const part of header?.split(';') ?? []) {
    const eqAt = part.indexOf('=');
    if (eqAt > 0 && part.slice(0, eqAt).trim() === name) {
      // A malformed value ("%") reads as no cookie: the request has no profile, and is no 500.
      try {
        return decodeURIComponent(part.slice(eqAt + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export const cookieHeader = (value: string) => `${COOKIE_NAME}=${encodeURIComponent(value)}; Path=/; Max-Age=${MAX_AGE_S}; HttpOnly; SameSite=Lax`;

/** The id a read uses without a profile. No row has it, so every query answers as for a new visitor. */
export const NO_PROFILE = '00000000-0000-0000-0000-000000000000';

type SessionRuntime = Pick<Runtime, 'db' | 'cookieSecret'>;

/** The id the cookie of a request or of a page's headers proves, or null. The profile may be gone. */
export const signedProfileId = (rt: Pick<Runtime, 'cookieSecret'>, req: { headers: Pick<Headers, 'get'> }): string | null =>
  verifyProfileId(readCookie(req.headers.get('cookie'), COOKIE_NAME), rt.cookieSecret);

/** Notes that the profile was seen; false when it is not stored. In a transaction this locks the row to its end. */
async function touch(db: Pick<Db, 'update'>, id: string): Promise<boolean> {
  return (await db.update(profile).set({ lastSeenAt: sql`now()` }).where(eq(profile.id, id)).returning({ id: profile.id })).length > 0;
}

/** The stored profile of a request, else `NO_PROFILE`. It never starts a profile and never sets a cookie. */
export async function readSession(rt: SessionRuntime, req: Request): Promise<string> {
  const id = signedProfileId(rt, req);
  const stored = id && (await touch(rt.db, id)) ? id : NO_PROFILE;
  // The clean-up is housekeeping: its failure must not cost a person the answer or the first save.
  await cleanUp(rt.db).catch((err: unknown) => console.error('[cinematch] the hourly clean-up failed', err));
  return stored;
}

/**
 * Runs `run` in one transaction that first locks the profile, so a delete waits for it or comes
 * before it; null, with nothing run, when the profile is not stored. `run` must use only the
 * transaction it gets: the local database has one connection, and a query past it waits for ever.
 */
export async function withProfile<T>(db: Db, id: string, run: (tx: Db) => Promise<T>): Promise<{ value: T } | null> {
  return db.transaction(async (tx) => ((await touch(tx, id)) ? { value: await run(tx as unknown as Db) } : null));
}

export type Written<T> = { ok: true; profileId: string; value: T } | { ok: false; /** The cookie is valid, but its profile is not stored. */ cookie: boolean };

/** A write for the stored profile of a request, by the rules of `withProfile`. Without a profile nothing is written. */
export async function writeProfile<T>(rt: SessionRuntime, req: Request, run: (tx: Db, profileId: string) => Promise<T>): Promise<Written<T>> {
  const id = signedProfileId(rt, req);
  const done = id ? await withProfile(rt.db, id, (tx) => run(tx, id)) : null;
  return id && done ? { ok: true, profileId: id, value: done.value } : { ok: false, cookie: id !== null };
}

/** Deletes a profile with its marks and its request log, which keeps the typed text; false when it is not stored. */
export async function removeProfile(db: Db, id: string): Promise<boolean> {
  const done = await withProfile(db, id, async (tx) => {
    await tx.delete(recommendationLog).where(eq(recommendationLog.profileId, id));
    await tx.delete(profile).where(eq(profile.id, id));
  });
  return done !== null;
}

/** The server's own host as the browser sees it; a proxy reports it in the forwarding header. */
export const ownHost = (req: Request): string =>
  req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || req.headers.get('host') || new URL(req.url).host;

/**
 * True when a page of another origin sent the request. Such a post arrives without the `SameSite=Lax`
 * cookie, so its answer would replace a valid one. Only the hosts and ports are compared, because a proxy
 * may hide `https`; the default port counts as none. A command line sends neither header and passes.
 */
export function fromOtherOrigin(req: Request): boolean {
  const site = req.headers.get('sec-fetch-site');
  if (site) return site !== 'same-origin';
  const origin = req.headers.get('origin');
  if (!origin) return false;
  if (!URL.canParse(origin)) return true;
  const page = new URL(origin);
  const own = `${page.protocol}//${ownHost(req)}`;
  return !URL.canParse(own) || new URL(own).host !== page.host;
}

const CLEANUP_EVERY_MS = 60 * 60 * 1000;
const cleanedAt = new WeakMap<object, number>();

/** At most once an hour: deletes the TMDB rows past their limit, and the profiles that hold nothing and were not seen for a day. */
async function cleanUp(db: Db): Promise<void> {
  const last = cleanedAt.get(db);
  if (last !== undefined && Date.now() - last < CLEANUP_EVERY_MS) return;
  cleanedAt.set(db, Date.now());
  await deleteOldRows(db);
  const none = (table: typeof reaction | typeof tvSeriesWatch | typeof recommendationLog) => notExists(db.select({ one: sql`1` }).from(table).where(eq(table.profileId, profile.id)));
  await db
    .delete(profile)
    .where(
      and(
        sql`${profile.lastSeenAt} < now() - interval '1 day'`,
        isNull(profile.about),
        isNull(profile.birthYear),
        isNull(profile.label),
        none(reaction),
        none(tvSeriesWatch),
        none(recommendationLog),
      ),
    );
}

/**
 * Keeps the stored profile of the cookie (null), or starts one and gives its `Set-Cookie` value. This is the only
 * request of the app that starts a profile. Parallel calls without a cookie start one each: nothing
 * tells the server that they come from one browser. The clean-up takes those that stay empty.
 */
export async function startSession(rt: SessionRuntime, req: Request): Promise<string | null> {
  const stored = await readSession(rt, req);
  if (stored !== NO_PROFILE) return null;
  const [created] = await rt.db.insert(profile).values({}).returning({ id: profile.id });
  return cookieHeader(signProfileId(created!.id, rt.cookieSecret));
}
