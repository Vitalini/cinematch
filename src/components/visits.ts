import { readKey, removeKey, writeKey } from './visitor.ts';

/**
 * The visits of this browser, for the marks "New" and the strip on Tonight. Only the browser knows
 * them: the server's `last_seen_at` changes with every request. The clock is always an argument.
 */
export const VISITS_KEY = 'cinematch.visits';
/** The latest `listedAt` the person has closed the strip for. */
export const STRIP_CLOSED_KEY = 'cinematch.releases-closed';

/** A visit ends after this long without use. */
export const VISIT_GAP_MS = 30 * 60_000;

interface Visits {
  /** The start of this visit. */
  start: number;
  /** The start of the visit before it; null on the first one. */
  before: number | null;
  /** The last use. */
  used: number;
}

function stored(): Visits | null {
  try {
    const v = JSON.parse(readKey(VISITS_KEY) ?? 'null') as Partial<Visits> | null;
    return Number.isFinite(v?.start) && Number.isFinite(v?.used) ? { start: v!.start!, before: Number.isFinite(v!.before) ? v!.before! : null, used: v!.used! } : null;
  } catch {
    return null;
  }
}

/** Notes a use at `now`, and answers the start of the visit before this one: null on a first visit, or without storage. */
export function noteUse(now: number): number | null {
  const last = stored();
  const next = !last ? { start: now, before: null, used: now } : now - last.used > VISIT_GAP_MS ? { start: now, before: last.start, used: now } : { ...last, used: now };
  writeKey(VISITS_KEY, JSON.stringify(next));
  return next.before;
}

/** True for a film that joined the list after the start of the visit before. */
export const isNewSince = (listedAt: string | null, before: number | null): boolean => before != null && listedAt != null && Date.parse(listedAt) > before;

type Listed = { listedAt: string | null };

/** How many films the strip counts: those new to this person that joined after the last closed strip. */
export function newFilms(films: readonly Listed[], before: number | null): number {
  if (before == null) return 0;
  const since = Math.max(before, Number(readKey(STRIP_CLOSED_KEY)) || 0);
  return films.filter((f) => isNewSince(f.listedAt, since)).length;
}

/** The latest `listedAt` of every list this page has shown: "With kids" shows fewer films than the page opened with. */
let latestShown = 0;

/** Notes the films the strip counts, for a later close. */
export function noteListed(films: readonly Listed[]): void {
  latestShown = Math.max(latestShown, ...films.map((f) => (f.listedAt ? Date.parse(f.listedAt) : 0)));
}

/** Closes the strip for these films and for those shown before them: it comes back only for one that joins later. */
export function closeStrip(films: readonly Listed[]): void {
  noteListed(films);
  writeKey(STRIP_CLOSED_KEY, String(latestShown));
}

/** For "Reset profile": the next visit is a first one. */
export function forgetVisits(): void {
  removeKey(VISITS_KEY);
  removeKey(STRIP_CLOSED_KEY);
  latestShown = 0;
}
