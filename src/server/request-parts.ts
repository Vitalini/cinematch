import { MODIFIERS } from '../engine/modifiers.ts';
import type { RecommendRequest } from '../engine/types.ts';
import { conditionFields, originItem, type Condition, type ConditionId } from './conditions.ts';
import { APPLIED_BOUNDS, APPLIED_WORDS, type AppliedWord, type ParsedText } from './parse-text.ts';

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
  // No part any more: each genre left out has an id of its own. An older page can still send it, and it changes nothing.
  'without',
  // With kids as the text says it; the company of the form is `form_company`, which the page clears itself.
  'company',
  'form_company',
  'documentaries',
  'lesser_known',
  // "Less widely known" of the form; the typed words are the condition `lesser_known`. The page clears the field itself.
  'familiarity',
] as const;
export type RequestPart = (typeof REQUEST_PARTS)[number];
/** What one removal names: a part, or one condition of the text by its id. */
export type Removal = RequestPart | ConditionId;

/** What the text says beside the request itself: a removal needs to know where a limit came from. */
export interface Asked {
  applied?: readonly AppliedWord[];
  conditions?: readonly Condition[];
}
/** The limits of the form, which hold beside the typed ones. */
type Form = Pick<RecommendRequest, 'maxRuntimeMin' | 'company' | 'lesserKnown'>;

const isOneOf = <T extends string>(list: readonly T[], part: string): part is T => (list as readonly string[]).includes(part);
/** `o` without `key`; undefined when nothing else is left. */
function omit<T extends object>(o: T | undefined, key: keyof T): T | undefined {
  const rest = { ...o } as T;
  delete rest[key];
  return Object.keys(rest).length ? rest : undefined;
}

/** The request without one part. The embedded text stays: the sentence still ranks by its meaning. */
function withoutPart(request: RecommendRequest, part: Removal, applied: readonly AppliedWord[]): RecommendRequest {
  const next = { ...request };
  if (isOneOf(MODIFIERS, part)) {
    if (next.seed) next.seed = { ...next.seed, modifiers: next.seed.modifiers.filter((m) => m !== part) };
    return next;
  }
  if (isOneOf(APPLIED_WORDS, part)) {
    if (!applied.includes(part)) return next;
    const axis = APPLIED_BOUNDS[part]?.[0];
    if (!axis) return next;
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
    case 'company':
      // Named, not absent: an absent company would bring the preset of the profile back.
      next.company = 'solo';
      break;
    case 'documentaries':
      delete next.includeDocumentaries;
      break;
  }
  return next;
}

/**
 * The conditions without one part, each once: a shortened list can say what another condition says. The
 * id of a list takes that list alone. One country or language ("country_out:US") leaves every list that
 * refuses it, and the others of the list stay out. A list of wanted ones is one limit: any of them will
 * do. "runtime" takes every time limit of the text.
 */
function conditionsWithoutPart(conditions: readonly Condition[], part: Removal): Condition[] {
  const left = conditions.flatMap((c) => {
    if (c.id === part || (c.kind === 'minutes' && part === 'runtime')) return [];
    if (c.kind !== 'country_out' && c.kind !== 'language_out') return [c];
    const codes = c.codes.filter((code) => part !== `${c.kind}:${code}`);
    return [codes.length === c.codes.length ? c : originItem(c.kind, codes)];
  });
  return left.filter((c, i) => left.findIndex((other) => other.id === c.id) === i);
}

/** The conditions left once `parts` are taken back, in the order the person took them: a row can name a list that a chip made shorter. */
const conditionsWithout = (conditions: readonly Condition[], parts: readonly Removal[]): Condition[] => parts.reduce<Condition[]>(conditionsWithoutPart, [...conditions]);

/** The request without `parts`; a part it does not have changes nothing. The conditions left are enforced again, so the next time limit holds once the lowest is gone. */
export function withoutParts(request: RecommendRequest, parts: readonly Removal[], { applied = [], conditions = [] }: Asked = {}): RecommendRequest {
  const next = parts.reduce((r, part) => withoutPart(r, part, applied), { ...request });
  const left = conditionsWithout(conditions, parts);
  if (left.length === conditions.length && left.every((c, i) => c === conditions[i])) return next;
  for (const field of ['maxRuntimeMin', 'withoutGenres', 'lesserKnown', 'origins'] as const) delete next[field];
  return { ...next, ...conditionFields(left) };
}

export const minDefined = (a?: number, b?: number) => (a == null ? b : b == null ? a : Math.min(a, b));

/** The request without the parts taken back. What the form says stays: the page clears a field of the form itself. */
export function takenBack(request: RecommendRequest, form: Form, drop: readonly Removal[], asked?: Asked): RecommendRequest {
  const next = withoutParts(request, drop, asked);
  const maxRuntimeMin = minDefined(form.maxRuntimeMin, next.maxRuntimeMin);
  if (maxRuntimeMin != null) next.maxRuntimeMin = maxRuntimeMin;
  if (form.lesserKnown) next.lesserKnown = true;
  if (drop.includes('company') && form.company) next.company = form.company;
  return next;
}

/** What the text said, without `parts`, for the chips. */
export function readingWithout(parsed: ParsedText, parts: readonly Removal[]): ParsedText {
  const applied = parsed.applied?.filter((w) => !parts.includes(w));
  const conditions = conditionsWithout(parsed.conditions ?? [], parts);
  return { ...parsed, applied: applied?.length ? applied : undefined, conditions: conditions.length ? conditions : undefined, person: parts.includes('person') ? undefined : parsed.person };
}

/**
 * The parts and conditions that keep films out, in the order the chips name them. A seed, a feel and
 * a wish for documentaries keep none out, so taking them away frees none. `never`: the genres the
 * profile keeps out anyway, so a removal of the typed one frees none either. "runtime" is the time
 * limit of the form; each typed one has its own id.
 */
export function limitsOf(request: RecommendRequest, { form, kids, never, applied = [], conditions = [] }: Asked & { form: Form; kids: { typed?: boolean; form?: boolean }; never: readonly string[] }): Removal[] {
  return [
    ...(request.seed?.modifiers ?? []),
    ...(request.onlyIds ? (['person'] as const) : []),
    ...(request.genres?.length ? (['genres'] as const) : []),
    ...(request.years ? (['era'] as const) : []),
    ...(request.released ? (['released'] as const) : []),
    ...applied,
    ...(form.maxRuntimeMin != null ? (['runtime'] as const) : []),
    // "Not scary" stands among the rule words.
    ...conditions.flatMap((c) => (c.id === 'not_scary' || (c.kind === 'genre_out' && never.includes(c.genre)) ? [] : [c.id])),
    ...(form.lesserKnown ? (['familiarity'] as const) : []),
    ...(kids.typed ? (['company'] as const) : []),
    ...(kids.form ? (['form_company'] as const) : []),
  ];
}
