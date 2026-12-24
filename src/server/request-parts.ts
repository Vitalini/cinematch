import type { RecommendRequest, SeedModifier } from '../engine/types.ts';
import { APPLIED_BOUNDS, APPLIED_WORDS, type AppliedWord, type ParsedText } from './parse-text.ts';

export const MODIFIERS = ['lighter', 'darker', 'shorter', 'faster', 'newer'] as const satisfies readonly SeedModifier[];

/**
 * The parts of a request a person can take back one at a time. The viewer's age rule, the never
 * genres and the intensity ceiling belong to the profile, so they are no parts.
 */
export const REQUEST_PARTS = [
  'seed',
  ...MODIFIERS,
  'person',
  'runtime',
  'era',
  'released',
  'genres',
  'axes',
  ...APPLIED_WORDS,
  'without',
  'company',
  'documentaries',
  'lesser_known',
] as const;
export type RequestPart = (typeof REQUEST_PARTS)[number];

const isOneOf = <T extends string>(list: readonly T[], part: string): part is T => (list as readonly string[]).includes(part);
/** `o` without `key`; undefined when nothing else is left. */
function omit<T extends object>(o: T | undefined, key: keyof T): T | undefined {
  const rest = { ...o } as T;
  delete rest[key];
  return Object.keys(rest).length ? rest : undefined;
}

/** The request without one part. The embedded text stays: the sentence still ranks by its meaning. */
function withoutPart(request: RecommendRequest, part: RequestPart, applied: readonly AppliedWord[]): RecommendRequest {
  const next = { ...request };
  if (isOneOf(MODIFIERS, part)) {
    if (next.seed) next.seed = { ...next.seed, modifiers: next.seed.modifiers.filter((m) => m !== part) };
    return next;
  }
  if (isOneOf(APPLIED_WORDS, part)) {
    if (!applied.includes(part)) return next;
    const axis = APPLIED_BOUNDS[part]?.[0];
    if (!axis) {
      next.withoutGenres = next.withoutGenres?.filter((g) => g !== 'horror');
      return next;
    }
    next.axisBounds = omit(next.axisBounds, axis);
    // "Slow" and "fast" also aim at a pace; "not dark" aims at nothing.
    if (part !== 'not_dark') next.axisTarget = omit(next.axisTarget, axis);
    return next;
  }
  switch (part) {
    case 'seed':
      delete next.seed;
      break;
    case 'person':
      delete next.onlyIds;
      break;
    case 'runtime':
      delete next.maxRuntimeMin;
      break;
    case 'era':
      delete next.years;
      break;
    case 'released':
      delete next.released;
      break;
    case 'genres':
      // A genre that is taken back lifts no never genre any more.
      next.namedGenres = next.namedGenres?.filter((g) => !next.genres?.includes(g));
      delete next.genres;
      break;
    case 'axes':
      delete next.axisTarget;
      break;
    case 'without':
      // "Not scary" is a part of its own.
      next.withoutGenres = applied.includes('not_scary') ? next.withoutGenres?.filter((g) => g === 'horror') : undefined;
      break;
    case 'company':
      // Named, not absent: an absent company would bring the preset of the profile back.
      next.company = 'solo';
      break;
    case 'documentaries':
      delete next.includeDocumentaries;
      break;
    case 'lesser_known':
      delete next.lesserKnown;
      break;
  }
  return next;
}

/** The request without `parts`; a part it does not have changes nothing. */
export const withoutParts = (request: RecommendRequest, parts: readonly RequestPart[], applied: readonly AppliedWord[] = []): RecommendRequest =>
  parts.reduce((r, part) => withoutPart(r, part, applied), request);

/**
 * The request without the parts taken back. A length or a company the form names stays: it was
 * chosen after the text's own was taken back.
 */
export function takenBack(request: RecommendRequest, form: Pick<RecommendRequest, 'maxRuntimeMin' | 'company'>, drop: readonly RequestPart[], applied?: readonly AppliedWord[]): RecommendRequest {
  const next = withoutParts(request, drop, applied);
  if (drop.includes('runtime') && form.maxRuntimeMin != null) next.maxRuntimeMin = form.maxRuntimeMin;
  if (drop.includes('company') && form.company) next.company = form.company;
  return next;
}

/** What the text said, without `parts`, for the chips. */
export function readingWithout(parsed: ParsedText, parts: readonly RequestPart[]): ParsedText {
  const applied = parsed.applied?.filter((w) => !parts.includes(w));
  return { ...parsed, applied: applied?.length ? applied : undefined, person: parts.includes('person') ? undefined : parsed.person };
}

/**
 * The parts that keep films out, in the order the chips name them. A seed, a feel and a wish for
 * documentaries or lesser-known films keep none out, so taking them away frees none. `leftOut`: the
 * genres only the text rules out; a never genre stays out without it.
 */
export function limitsOf(request: RecommendRequest, { kids, applied = [], leftOut }: { kids: boolean; applied?: readonly AppliedWord[]; leftOut: readonly string[] }): RequestPart[] {
  return [
    ...(request.seed?.modifiers ?? []),
    ...(request.onlyIds ? (['person'] as const) : []),
    ...(request.genres?.length ? (['genres'] as const) : []),
    ...(request.years ? (['era'] as const) : []),
    ...(request.released ? (['released'] as const) : []),
    ...applied,
    ...(request.maxRuntimeMin != null ? (['runtime'] as const) : []),
    ...(kids ? (['company'] as const) : []),
    ...(leftOut.length ? (['without'] as const) : []),
  ];
}
