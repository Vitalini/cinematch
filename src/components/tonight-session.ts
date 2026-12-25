/**
 * The last request on Tonight and the ratings Taste changed, for this visit. They live in module
 * memory beside the films already shown (`session-picks.ts`): moving between screens keeps them, a
 * reload or a change of the profile clears them, and the browser stores only a mark that they are
 * forgotten. Tonight opens folded
 * with the request and asks for its picks, so another screen can open Tonight with a request by
 * keeping one first.
 */
import type { Company, MoodId } from '../engine/types.ts';
import type { SeedFilm } from '../server/api.ts';
import type { EarlierRating } from '../server/profile.ts';
import type { RequestPart } from '../server/request-parts.ts';
import type { OfferedModifier } from './SeedModifiers.tsx';
import type { Preset } from './tonight-request.ts';
import type { Runtime } from './TonightFilters.tsx';
import { levelOf, type StoredRating } from './useRatings.ts';
import { readKey, writeKey } from './visitor.ts';

export type Query =
  | { kind: 'mood'; moodId: MoodId }
  | { kind: 'text'; text: string }
  /** "Films like this": the film the picks are close to, and how they differ from it. */
  | { kind: 'like'; filmId: string; title: string; year: number | null; modifiers: readonly OfferedModifier[] };
export type LikeQuery = Extract<Query, { kind: 'like' }>;

export interface TonightRequest {
  query: Query;
  runtime: Runtime;
  /** Null: not chosen, so the About you answer decides. */
  company: Company | null;
  /** The preset the company was read against, so the same request goes out before the profile answers. */
  preset: Preset | null;
  /** The parts of the request the person took back. */
  drop: readonly RequestPart[];
}

let last: TonightRequest | null = null;
/** The mark of `FORGOTTEN_KEY` when `last` was kept. */
let keptAt: string | null = null;
/** A new value each time this browser forgets its requests: the memory of its other tabs ends with it. */
const FORGOTTEN_KEY = 'cinematch.request-forgotten';

export const lastRequest = (): TonightRequest | null => (keptAt === readKey(FORGOTTEN_KEY) ? last : null);

/** The request for films like `film`. When the last request is for the same film, its modifiers stay. */
export function likeQuery({ id, title, year }: SeedFilm): LikeQuery {
  const kept = lastRequest()?.query;
  return { kind: 'like', filmId: id, title, year, modifiers: kept?.kind === 'like' && kept.filmId === id ? kept.modifiers : [] };
}

export function keepRequest(request: TonightRequest | null) {
  last = request;
  keptAt = readKey(FORGOTTEN_KEY);
}

/** Forgets the last request, in every tab of this browser. */
export function forgetLastRequest() {
  last = null;
  writeKey(FORGOTTEN_KEY, Math.random().toString(36).slice(2));
}

/** Forgets the last request and the ratings Taste changed. */
export function forgetRequest() {
  forgetLastRequest();
  earlier.clear();
}

/** The films whose rating Taste changed since the last set of picks, with the rating each had before (null: none). */
const earlier = new Map<string, StoredRating | null>();

const sameRating = (a: StoredRating | null, b: StoredRating | null) => a?.kind === b?.kind && levelOf(a) === levelOf(b);

/** Notes a saved change on Taste. The first earlier rating stays; a film back at it leaves the record. */
export function noteRating(filmId: string, from: StoredRating | null, to: StoredRating | null) {
  const before = earlier.has(filmId) ? earlier.get(filmId)! : from;
  if (sameRating(before, to)) earlier.delete(filmId);
  else earlier.set(filmId, before);
}

export const hasEarlierRatings = (): boolean => earlier.size > 0;

/** The record, for the first set after Taste. It is used up. */
export function takeEarlierRatings(): EarlierRating[] {
  const taken = [...earlier].map(([filmId, r]) => ({ filmId, kind: r?.kind ?? null, rating: r?.rating ?? null }));
  earlier.clear();
  return taken;
}
