import { createHmac, timingSafeEqual } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { profile } from '../db/schema.ts';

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
      // A malformed value ("%") reads as no cookie: the request gets a new profile, not a 500.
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
/** Expires the device cookie. */
export const clearCookieHeader = () => `${COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;

export interface Session {
  profileId: string;
  /** A `Set-Cookie` value when this request created the profile. */
  setCookie: string | null;
}

/**
 * The anonymous profile of a request. A valid cookie for a stored profile keeps it; a missing,
 * tampered or unknown cookie starts a new profile and a new cookie.
 */
export async function resolveSession(db: Db, req: Request, secret: string): Promise<Session> {
  const id = verifyProfileId(readCookie(req.headers.get('cookie'), COOKIE_NAME), secret);
  if (id) {
    const seen = await db.update(profile).set({ lastSeenAt: sql`now()` }).where(eq(profile.id, id)).returning({ id: profile.id });
    if (seen.length > 0) return { profileId: id, setCookie: null };
  }
  const [created] = await db.insert(profile).values({}).returning({ id: profile.id });
  return { profileId: created!.id, setCookie: cookieHeader(signProfileId(created!.id, secret)) };
}
