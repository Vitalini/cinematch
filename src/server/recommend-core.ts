import { activeNeverGenres, ceilingOf, implicitRequest, requestCompany } from '../engine/about.ts';
import { SHORTER_BY_MIN } from '../engine/filters.ts';
import { DEFAULT_K, recommend } from '../engine/recommend.ts';
import type { Axes, CandidateSource, Ceiling, Company, MoodId, RecommendProfile, RecommendRequest, RecommendResult, SeedModifier } from '../engine/types.ts';
import { DEFAULT_WEIGHTS, ENGINE_VERSION } from '../engine/weights.ts';
import type { Embedder } from '../data/embed/model.ts';
import type { Condition, ConditionId } from './conditions.ts';
import { parseText, unreadText, withFirstReading, withReleaseBound, type AppliedWord, type DroppedPhrase, type FirstReading, type ParseDeps, type ParsedText } from './parse-text.ts';
import { cardLines, type CardLine, type CardPick, type TakenLine } from './reason-line.ts';
import { askedLevels, renderReasons } from './reason-templates.ts';
import { shownPhrases } from './refused-titles.ts';
import { limitsOf, minDefined, readingWithout, takenBack, type Removal } from './request-parts.ts';
import type { SearchIndex } from './search.ts';
import { suitabilityOf } from './suitability.ts';
import { NO_NAMES, textNames, type TextNames } from './text-names.ts';

/** What the core reads of a film: the facts of a card line, and the genres that lift a never genre. */
export type CoreFilm = CardPick['film'] & { genres: string[] };

/** A request in the core's words: the form's fields and the free text. */
export interface CoreBody extends Pick<RecommendRequest, 'moodId' | 'maxRuntimeMin' | 'company' | 'seed' | 'k'> {
  text?: string;
  /** "Less widely known", from the form: the same hard condition as the typed words. Absent: any film. */
  familiarity?: 'less';
  /** Films that must not appear. */
  exclude?: string[];
  /** The parts and the conditions of the request the person took back. */
  drop?: Removal[];
  /** The card lines that stay on the page, so a new card says something else. */
  taken?: TakenLine[];
}

/** The catalogue functions the core needs. None of them reads a stored profile. */
export interface CoreDeps<F extends CoreFilm> {
  source: CandidateSource;
  catalogVersion: string;
  embedder(): Promise<Embedder>;
  searchIndex(): Promise<SearchIndex>;
  /** The films by id, in the order of `ids`; unknown ids are skipped. */
  films(ids: readonly string[]): Promise<F[]>;
  /** True when one of `words` occurs in the title or model text of a film; `only` leaves the other films out. */
  knowsWord(words: readonly string[], only?: ReadonlySet<string>): Promise<boolean>;
  /**
   * Reads the feel and the seed beside the rules, which read every condition (`withFirstReading`);
   * null leaves all of it to the rules. It gets the text outside its negations only.
   */
  parseFirst?(text: string, deps: ParseDeps): Promise<FirstReading | null>;
  /** False until every stored film was asked for its countries and languages. Absent: they are there. */
  originReady?(): Promise<boolean>;
}

export interface CoreInput {
  body: CoreBody;
  /** Read after the text: a language model can take seconds, and a mark saved meanwhile counts. */
  profile(): Promise<RecommendProfile>;
  /** The day of the request, `YYYY-MM-DD`. */
  today: string;
  /** Fields that win over what the text says, for a caller that sends exact values. */
  explicit?: ExplicitFields;
  /**
   * The films an answer for this company may name. A text that names any other film, or a person
   * with other films only, counts as unread, and then nothing of the text shows. Undefined: no
   * limit. It is asked after `profile`.
   */
  allowed?(company: Company): Promise<ReadonlySet<string> | undefined>;
  /** Under the limit of `allowed`, a text that names a series counts as unread too. */
  refuseSeries?: boolean;
}

/** `years` and `released` replace both date limits of the text; a company gives way only to a text that names children. */
export type ExplicitFields = Pick<RecommendRequest, 'years' | 'released' | 'company' | 'onlyIds'>;

/** What the server took from the request, so the UI can show it back. */
export interface Understood {
  /** The company the picks are for: the one the request names, else the one the "About you" answers preset. */
  company: Company;
  /** The text itself asks for a film with kids, and that is not taken back: a condition of its own beside the company of the form. */
  typedKids?: true;
  moodId?: MoodId;
  maxRuntimeMin?: number;
  genres?: string[];
  seed?: { filmId: string; title: string; year: number | null; modifiers: SeedModifier[] };
  /** What "newer" and "shorter" come to for this seed: the first release year and the longest runtime. */
  seedLimits?: { fromYear?: number; maxRuntimeMin?: number };
  /** The person the text names: the picks are their films (as director, else as actor). */
  person?: { id: string; name: string; role: 'director' | 'actor' };
  /** The text asks for films like a series: the picks are empty. */
  series?: { id: string; title: string };
  /** The text asks for films like a title the catalog does not have, spelled close to this film: the picks are empty. */
  didYouMean?: { phrase: string; filmId: string; title: string; year: number | null };
  axes?: Partial<Axes>;
  /** The decade or the year the text names: every pick is from it. */
  era?: { from: number; to: number };
  /** The text asks for new films: every pick is released on or after this day (`YYYY-MM-DD`). */
  releasedSince?: string;
  /** The rule words the text applies: "slow", "fast" (a pace bound), "not_dark" (a tone bound), "not_scary" (no horror). */
  applied?: AppliedWord[];
  /** The text has words no rule reads: the picks also rank by their meaning. */
  semantic?: true;
  /** The phrases the text has that were understood but set nothing, with the reason. */
  dropped?: DroppedPhrase[];
  /** The hard conditions of the text that hold, each under the id that `drop` takes back. */
  conditions?: Condition[];
  /** The ids of the country and language conditions that nothing can check yet: the picks are empty. */
  notReady?: string[];
  /** Words that set nothing, as typed: something the catalogue does not know ("silent"), a country or a language no rule can place, "about 2 hours". */
  unknown?: string[];
  includeDocumentaries?: boolean;
  lesserKnown?: boolean;
  /** The text named nothing the app knows and found no clear match: the picks are empty. */
  unclear?: true;
  /** The viewer's age rule filters the picks: the child rule under 13, the teen rule from 13 to 17. */
  suitability?: 'family' | 'child' | 'teen';
  /** Under a kids rule fewer than five films fit the mood: how many picks fit it, then picks that fit these close moods. */
  kidsFill?: { fit: number; moods: MoodId[] };
  /** Genre buckets no pick has: the viewer's never genres this request does not lift, then those its text rules out ("not a western"). */
  without?: string[];
  /** The genres of `without` that only the text rules out, so the person can take them back. */
  leftOut?: string[];
  /** The viewer's intensity ceiling, on a request that names no topic. */
  ceiling?: Ceiling;
  /** Too few picks to fill the page: the limits the person can take away, one at a time. */
  limits?: Removal[];
  /** The profile has many ratings, so a line under the picks offers less widely known films. Only the app sets it. */
  offerLessKnown?: true;
}

/** One pick with its card line and every reason as a sentence, in the engine's order. */
export interface CorePick<F extends CoreFilm> {
  film: F;
  line: CardLine;
  reasons: string[];
  score: number;
}

export interface CoreAnswer<F extends CoreFilm> {
  /** The request as the engine ran it. */
  request: RecommendRequest;
  result: Omit<RecommendResult, 'inputHash'>;
  picks: CorePick<F>[];
  understood: Understood;
  /** True when `parseFirst` read the text. */
  parsedFirst: boolean;
}

interface EngineRequest {
  request: RecommendRequest;
  parsed: ParsedText | null;
  reading: ParsedText | null;
  parsedFirst: boolean;
  names: TextNames;
}

function withExplicit(request: RecommendRequest, { years, released, company, onlyIds }: ExplicitFields): RecommendRequest {
  return {
    ...request,
    ...((years || released) && { years, released }),
    ...(onlyIds && { onlyIds }),
    company: request.company === 'kids' ? 'kids' : (company ?? request.company),
  };
}

/** The request of the form's fields alone. */
const formRequest = (body: CoreBody): EngineRequest => ({
  request: { company: body.company, moodId: body.moodId, maxRuntimeMin: body.maxRuntimeMin, seed: body.seed, k: body.k, ...(body.familiarity && { lesserKnown: true }), ...(body.exclude?.length && { excludeIds: body.exclude }) },
  parsed: null,
  reading: null,
  parsedFirst: false,
  names: NO_NAMES,
});

/**
 * The engine request: the form's fields, then whatever the free text adds. The rules read the text,
 * and `parseFirst` adds its feel and its seed when it is given. "With kids" holds when the form or
 * the text says it; otherwise a typed company replaces the form's. A recency word becomes dates
 * here, counted from the request day. The parts in `drop` leave last, so `parsed` still says all the
 * text holds and `reading` what is left of it.
 */
async function engineRequest(deps: Pick<CoreDeps<CoreFilm>, 'embedder' | 'searchIndex' | 'parseFirst'>, body: CoreBody, today: string): Promise<EngineRequest> {
  const form = formRequest(body);
  const base = form.request;
  const drop = body.drop ?? [];
  if (!body.text) return { ...form, request: takenBack(base, base, drop) };
  const names = textNames(await deps.searchIndex());
  const parseDeps = { embedder: await deps.embedder(), names };
  const rules = await parseText(body.text, parseDeps);
  const wish = rules.wish ?? body.text;
  const first = (wish !== '' && (await deps.parseFirst?.(wish, parseDeps))) || null;
  const parsed = withReleaseBound(first ? withFirstReading(rules, first) : rules, today);
  const request = {
    ...base,
    ...parsed.request,
    company: body.company === 'kids' ? body.company : (parsed.request.company ?? body.company),
    maxRuntimeMin: minDefined(body.maxRuntimeMin, parsed.request.maxRuntimeMin),
    k: body.k,
  };
  return {
    request: takenBack(request, base, drop, parsed),
    parsed,
    reading: readingWithout(parsed, drop),
    parsedFirst: first != null,
    names,
  };
}

/** True when a film the request or its text names is not in `allowed`, or when the person it names has no film there. */
function namesOutside(allowed: ReadonlySet<string>, { request, parsed }: EngineRequest): boolean {
  const films = [request.seed?.filmId, parsed?.request.seed?.filmId, parsed?.didYouMean?.filmId, parsed?.altTitle?.filmId, ...(parsed?.datedTitles ?? [])];
  return films.some((id) => id != null && !allowed.has(id)) || (parsed?.person != null && !parsed.request.onlyIds?.some((id) => allowed.has(id)));
}

/** True when free text alone makes the request and the app cannot read it (`unreadText`). */
const unclearText = async (deps: Pick<CoreDeps<CoreFilm>, 'source' | 'knowsWord'>, body: CoreBody, parsed: ParsedText | null, only?: ReadonlySet<string>) =>
  body.text != null && !body.moodId && !body.seed && parsed != null && (await unreadText(deps, parsed.wish ?? body.text, parsed.request, only));

/** The films that the reasons of `items` name: the loved films and the seed. */
export const reasonFilms = (items: RecommendResult['items']): string[] =>
  items.flatMap((i) => i.reasons.flatMap((f) => (f.kind === 'similar_to_liked' ? f.filmIds : f.kind === 'similar_to_seed' ? [f.filmId] : [])));

/** The picks without the reasons that name a loved film outside `only`: a rating may be older than the year of birth. */
export const admittedReasons = (items: RecommendResult['items'], only: ReadonlySet<string> | undefined): RecommendResult['items'] =>
  only ? items.map((i) => ({ ...i, reasons: i.reasons.filter((f) => f.kind !== 'similar_to_liked' || f.filmIds.every((id) => only.has(id))) })) : items;

/**
 * Answers one request for one engine profile: reads the text, ranks, writes the card lines and says
 * what it understood. It stores and logs nothing; the callers own the profile and the log.
 */
export async function recommendCore<F extends CoreFilm>(deps: CoreDeps<F>, { body, profile: readProfile, today, explicit, allowed, refuseSeries }: CoreInput): Promise<CoreAnswer<F>> {
  let asked = await engineRequest(deps, body, today);
  const profile = await readProfile();
  const { viewer, stated } = profile;
  if (explicit) asked.request = withExplicit(asked.request, explicit);
  const only = await allowed?.(requestCompany(asked.request, stated));
  const outside = only != null && (namesOutside(only, asked) || (refuseSeries === true && asked.parsed?.series != null));
  // Genres, dates or a company can come from the title itself, so only the form's fields stay.
  if (outside) {
    asked = formRequest({ ...body, seed: undefined });
    asked.request = withExplicit(asked.request, explicit ?? {});
  }
  const { parsed, reading, parsedFirst } = asked;
  const request = only && asked.request.onlyIds ? { ...asked.request, onlyIds: asked.request.onlyIds.filter((id) => only.has(id)) } : asked.request;
  // A series, a "Did you mean" or unread text gets no picks: default picks would look like an answer.
  const named = !outside && !body.seed && (parsed?.series != null || parsed?.didYouMean != null);
  const unclear = outside || (!named && (await unclearText(deps, body, parsed, only)));
  // Without the facts every film would fail, and "nothing fits" would be false.
  const origins = reading?.conditions?.filter((c) => 'codes' in c) ?? [];
  const notReady = origins.length > 0 && !named && !unclear && (await deps.originReady?.()) === false;
  const input = { request, profile, catalogVersion: deps.catalogVersion, today };
  const result: Omit<RecommendResult, 'inputHash'> =
    named || unclear || notReady ? { items: [], engineVersion: ENGINE_VERSION, weights: DEFAULT_WEIGHTS, catalogVersion: deps.catalogVersion } : await recommend(input, { source: deps.source });
  result.items = admittedReasons(result.items, only);

  const seedId = request.seed?.filmId;
  const close = named ? parsed?.didYouMean : undefined;
  const lovedOnPage = (body.taken ?? []).flatMap((l) => (l.key.startsWith('loved:') ? [l.key.slice('loved:'.length)] : []));
  const shown = [...result.items.map((i) => i.filmId), ...reasonFilms(result.items), ...lovedOnPage, ...(seedId ? [seedId] : []), ...(close ? [close.filmId] : [])];
  const views = new Map((await deps.films([...new Set(shown)])).map((v) => [v.id, v]));
  const title = (id: string) => views.get(id)?.title ?? id;
  const modifiers = request.seed?.modifiers ?? [];

  // "As you asked" stands for a mood the person picked, never for one the app took from a typed genre.
  const picked = parsed ? undefined : request.moodId;
  const ctx = { title, modifiers, asked: askedLevels({ ...request, moodId: picked }), seed: seedId ? views.get(seedId) : undefined };
  const page = result.items.flatMap((item) => (views.has(item.filmId) ? [{ item, film: views.get(item.filmId)! }] : []));
  const lines = cardLines(page.map(({ item, film }) => ({ film, facts: item.reasons })), ctx, body.taken);
  const picks = page.map(({ item, film }, n): CorePick<F> => ({ film, line: lines[n]!, reasons: renderReasons(item.reasons, ctx, lines[n]!.why), score: item.score }));

  const understood: Understood = { company: requestCompany(request, stated) };
  if (parsed?.request.company === 'kids' && !body.drop?.includes('company')) understood.typedKids = true;
  if (request.moodId) understood.moodId = request.moodId;
  if (request.maxRuntimeMin != null) understood.maxRuntimeMin = request.maxRuntimeMin;
  if (request.genres?.length) understood.genres = request.genres;
  if (seedId && views.has(seedId)) understood.seed = { filmId: seedId, title: title(seedId), year: views.get(seedId)!.year, modifiers };
  const { year, runtimeMin } = (seedId && views.get(seedId)) || { year: null, runtimeMin: null };
  const seedLimits = {
    ...(modifiers.includes('newer') && year != null && { fromYear: year + 1 }),
    ...(modifiers.includes('shorter') && runtimeMin != null && { maxRuntimeMin: runtimeMin - SHORTER_BY_MIN }),
  };
  if (Object.keys(seedLimits).length) understood.seedLimits = seedLimits;
  if (reading?.person) understood.person = reading.person;
  if (named && parsed?.series) understood.series = parsed.series;
  if (close) understood.didYouMean = { ...close, year: views.get(close.filmId)?.year ?? null };
  if (request.axisTarget && !request.moodId) understood.axes = request.axisTarget;
  if (request.years) understood.era = request.years;
  if (request.released) understood.releasedSince = request.released.from;
  if (reading?.applied) understood.applied = reading.applied;
  // Only ranked picks can be matched by meaning: a series, a "Did you mean" or unread text has none.
  if (parsed?.semantic && !named && !unclear && !notReady) understood.semantic = true;
  const phrases = parsed && (only ? shownPhrases(parsed, asked.names, (hit) => (hit.kind === 'film' ? !only.has(hit.id) : refuseSeries === true)) : parsed);
  if (phrases?.dropped?.length) understood.dropped = phrases.dropped;
  if (reading?.conditions) understood.conditions = reading.conditions;
  if (notReady) understood.notReady = origins.map((c) => c.id);
  if (phrases?.unused?.length) understood.unknown = phrases.unused;
  if (request.includeDocumentaries) understood.includeDocumentaries = true;
  if (request.lesserKnown) understood.lesserKnown = true;
  if (unclear) understood.unclear = true;
  const suitability = suitabilityOf(viewer);
  if (suitability) understood.suitability = suitability;
  if (result.kidsFill) understood.kidsFill = result.kidsFill;
  // The never genres this request keeps, then the genres its text leaves out ("Not scary" already says horror).
  const never = stated ? activeNeverGenres(stated, request, (seedId && views.get(seedId)?.genres) || []) : [];
  const leftOut = (request.withoutGenres ?? []).filter((g) => !(g === 'horror' && reading?.applied?.includes('not_scary')));
  const without = [...new Set([...never, ...leftOut])];
  if (without.length) understood.without = without;
  const onlyText = leftOut.filter((g) => !never.includes(g));
  if (onlyText.length) understood.leftOut = onlyText;
  if (stated) {
    const ceiling = implicitRequest(request) ? ceilingOf(stated.intensity) : null;
    if (ceiling) understood.ceiling = ceiling;
  }
  // A card that asks for a replacement (`taken`) has no room for the offers.
  if (!named && !unclear && !body.taken) {
    if (notReady) understood.limits = origins.map((c) => c.id as ConditionId);
    else if (picks.length < Math.min(body.k ?? DEFAULT_K, DEFAULT_K)) {
      const form = withExplicit(formRequest(body).request, explicit ?? {});
      const kids = understood.company === 'kids' && { typed: understood.typedKids === true, form: requestCompany(form, stated) === 'kids' };
      const limits = limitsOf(request, { ...reading, form, kids: kids || {}, never });
      if (limits.length) understood.limits = limits;
    }
  }

  return { request, result, picks, understood, parsedFirst };
}
