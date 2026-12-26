/**
 * The last request on Tonight and the ratings Taste changed, for this visit. They live in module
 * memory beside the films already shown (`session-picks.ts`): moving between screens keeps them, a
 * page load clears them, and the browser stores neither. Tonight opens folded with the request and
 * asks for its picks, so another screen can open Tonight with a request by keeping one first.
 */
import type { Company, MoodId } from '../engine/types.ts';
import type { SeedFilm } from '../server/api.ts';
import type { EarlierRating } from '../server/profile.ts';
import type { Removal } from '../server/request-parts.ts';
import { pageIsCurrent } from './fresh-page.ts';
import { PICKS_K, requestKey } from './pick-chain.ts';
import type { OfferedModifier } from './SeedModifiers.tsx';
import { companyField, type Preset } from './tonight-request.ts';
import type { Familiarity, Runtime } from './TonightFilters.tsx';
import { levelOf, type StoredRating } from './useRatings.ts';

export type Query =
  | { kind: 'mood'; moodId: MoodId }
  | { kind: 'text'; text: string }
  /** No mood, text or film: the picks come from the answers and the ratings alone. */
  | { kind: 'taste' }
  /** "Films like this": the film the picks are close to, and how they differ from it. */
  | { kind: 'like'; filmId: string; title: string; year: number | null; modifiers: readonly OfferedModifier[] };
export type LikeQuery = Extract<Query, { kind: 'like' }>;

export interface TonightRequest {
  query: Query;
  runtime: Runtime;
  /** Null: not chosen, so the About you answer decides. */
  company: Company | null;
  /** The person chose the company in the limits; false when it only repeats the preset. */
  chosen: boolean;
  familiarity: Familiarity;
  /** The preset the company was read against, so the same request goes out before the profile answers. */
  preset: Preset | null;
  /** The parts of the request the person took back. */
  drop: readonly Removal[];
}

let last: TonightRequest | null = null;

/** None once the year or the profile has changed: the page is then about to load again. */
export const lastRequest = (): TonightRequest | null => (pageIsCurrent() ? last : null);

/** The request for films like `film`. When the last request is for the same film, its modifiers stay. */
export function likeQuery({ id, title, year }: SeedFilm): LikeQuery {
  const kept = lastRequest()?.query;
  return { kind: 'like', filmId: id, title, year, modifiers: kept?.kind === 'like' && kept.filmId === id ? kept.modifiers : [] };
}

/** A request with the limits of the last one, and with every part of its own. */
export const withLastLimits = (query: Query): TonightRequest => ({ runtime: 'any', company: null, chosen: false, familiarity: 'any', preset: null, ...lastRequest(), drop: [], query });

/** "Show my picks": the taste list, inside the limits of the last request. */
export const tasteRequest = (): TonightRequest => withLastLimits({ kind: 'taste' });

/** What the request says about the films, as the API reads it; a taste list says nothing. */
function askedFor(q: Query) {
  switch (q.kind) {
    case 'mood':
      return { moodId: q.moodId };
    case 'text':
      return { text: q.text };
    case 'like':
      return { seed: { filmId: q.filmId, modifiers: [...q.modifiers] } };
    case 'taste':
      return {};
  }
}

/** The body of the request to the API. */
export const requestBody = ({ query, runtime, company, chosen, familiarity, preset, drop }: TonightRequest) => ({
  ...askedFor(query),
  ...companyField(company, preset?.company ?? null, { dropped: drop.includes('company'), chosen }),
  k: PICKS_K,
  ...(runtime !== 'any' ? { maxRuntimeMin: Number(runtime) } : {}),
  ...(familiarity !== 'any' ? { familiarity } : {}),
  ...(drop.length ? { drop: [...drop] } : {}),
});

/** The requests whose picks were on screen in this visit: only their next set can be compared with an earlier one. */
const shown = new Set<string>();
export const markShown = (body: object) => void shown.add(requestKey(body));
export const wasShown = (body: object): boolean => shown.has(requestKey(body));

export function keepRequest(request: TonightRequest | null) {
  last = request;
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
