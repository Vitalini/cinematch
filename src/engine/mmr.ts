import { eraOf, implicitRequest } from './about.ts';
import { compareQids, seriesCapKey } from './filters.ts';
import type { Candidate, EraId, MoodId, RecommendInput } from './types.ts';
import { round6, seedRules, topMoods, type Scored } from './score.ts';
import { dot } from './vector.ts';
import type { Weights } from './weights.ts';

/** Higher score first; ties by QID, ascending. */
export const byScore = (a: Scored, b: Scored) => b.score - a.score || compareQids(a.candidate.id, b.candidate.id);

/** The caps of a request: the weights' caps and, under the seed rules, the seed's series or franchise. */
export type Caps = Weights & { seedSeries?: string | null };
/** A "like X" request with a tagged seed takes at most this many films of the seed's series or franchise. */
export const SEED_SERIES_MAX = 1;

/** What the caps read of a film. */
type Capped = Pick<Scored, 'candidate'>;
/** The era cap holds per this many picks: 2 of 5, so a list of 10 takes up to 4 films of one band and its first 5 at most 2. */
export const ERA_CAP_PICKS = 5;

/**
 * True when taking `s` would put a third film of one series or one primary genre into `picked`, a
 * second film of the seed's series, or more than `maxPerEra` films of one release band per
 * `ERA_CAP_PICKS` picks.
 */
export function breaksCap(s: Capped, picked: readonly Capped[], weights: Caps): boolean {
  const series = seriesCapKey(s.candidate);
  const genre = s.candidate.primaryGenre;
  const era = eraOf(s.candidate.year);
  let sameSeries = 0;
  let sameGenre = 0;
  let sameEra = 0;
  for (const p of picked) {
    if (series != null && seriesCapKey(p.candidate) === series) sameSeries++;
    if (genre != null && p.candidate.primaryGenre === genre) sameGenre++;
    if (era != null && eraOf(p.candidate.year) === era) sameEra++;
  }
  const seriesMax = series != null && series === weights.seedSeries ? SEED_SERIES_MAX : weights.maxPerSeries;
  const eraMax = weights.maxPerEra * Math.ceil((picked.length + 1) / ERA_CAP_PICKS);
  return sameSeries >= seriesMax || sameGenre >= weights.maxPerGenre || sameEra >= eraMax;
}

/** "About you" answers naming at least one and fewer than this many bands turn the era spread off. */
export const ERA_SPREAD_MIN_BANDS = 3;

/**
 * The caps of one request. A person's films keep the series cap but not the genre or era cap: a
 * director's films often share one genre and one period. The era spread is also off when the
 * request bounds the release (a decade, a year, new films, or newer than the seed) and, on an implicit request, when
 * the "About you" answers name 1 or 2 bands, which the stated-era quota fills on purpose. Under the
 * seed rules (`seedRules`) the seed's own series or franchise admits one film.
 */
export function requestCaps(input: RecommendInput, weights: Weights, seed?: Candidate | null): Caps {
  const { request, profile } = input;
  const bands = implicitRequest(request) ? (profile.stated?.eras.length ?? 0) : 0;
  const spread = !request.onlyIds && !request.years && !request.released && !request.seed?.modifiers.includes('newer') && (bands === 0 || bands >= ERA_SPREAD_MIN_BANDS);
  return {
    ...weights,
    ...(request.onlyIds && { maxPerGenre: Infinity }),
    ...(!spread && { maxPerEra: Infinity }),
    ...(seedRules(input, seed) && { seedSeries: seriesCapKey(seed) }),
  };
}

/** Whether a film may stand next to the films picked so far. */
export type Admits = (s: Scored, picked: readonly Scored[]) => boolean;
const admitsAll: Admits = () => true;

/**
 * Maximal marginal relevance over the top `mmrPool` films by score:
 * picks `argmax lambda * score - (1 - lambda) * max cos(e_i, e_picked)`, skipping any film that
 * breaks a cap. Returns fewer than `k` films rather than break a cap. The list starts with `start`;
 * `admits` may refuse a film next to the films picked so far.
 */
export function selectDiverse(scored: readonly Scored[], k: number, weights: Caps, start: readonly Scored[] = [], admits: Admits = admitsAll): Scored[] {
  const pool = [...scored].sort(byScore).slice(0, weights.mmrPool);
  const picked = [...start];
  const ids = new Set(start.map((s) => s.candidate.id));
  const taken = pool.map((s) => ids.has(s.candidate.id));
  const maxSim = pool.map((s) => start.reduce((max, p) => Math.max(max, dot(s.candidate.embedding, p.candidate.embedding)), 0));
  while (picked.length < k) {
    let best = -1;
    let bestValue = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      if (taken[i] || breaksCap(pool[i]!, picked, weights)) continue;
      const value = round6(weights.mmrLambda * pool[i]!.score - (1 - weights.mmrLambda) * maxSim[i]!);
      // Pool order already breaks ties by score, then QID.
      if (value > bestValue && admits(pool[i]!, picked)) {
        best = i;
        bestValue = value;
      }
    }
    if (best < 0) break;
    taken[best] = true;
    const chosen = pool[best]!;
    picked.push(chosen);
    for (let i = 0; i < pool.length; i++) {
      if (!taken[i]) maxSim[i] = Math.max(maxSim[i]!, dot(pool[i]!.candidate.embedding, chosen.candidate.embedding));
    }
  }
  return picked;
}

/** The caps without the era spread. */
const withoutEraCap = (caps: Caps): Caps => ({ ...caps, maxPerEra: Infinity });

/** The caps as they give way, in this order, while a page has fewer films than it shows: era, then genre, then series. */
export function givingWay(caps: Caps): Caps[] {
  const era = withoutEraCap(caps);
  const genre = { ...era, maxPerGenre: Infinity };
  return [era, genre, { ...genre, maxPerSeries: Infinity, seedSeries: null }];
}

/**
 * The films that fill a list its caps left short: the films of `ranked`, in its order, that are not
 * in `taken` and keep `caps`, until there are `k` picks. None when `taken` is full, so a full list
 * stays as it is. `admits` may refuse a film next to the picks so far, as in `selectDiverse`.
 */
export function fillUnder(taken: readonly Scored[], ranked: readonly Scored[], k: number, caps: Caps, admits: Admits = admitsAll): Scored[] {
  const all = [...taken];
  const ids = new Set(taken.map((s) => s.candidate.id));
  const fill: Scored[] = [];
  for (const s of ranked) {
    if (all.length >= k) break;
    if (ids.has(s.candidate.id) || breaksCap(s, all, caps) || !admits(s, all)) continue;
    ids.add(s.candidate.id);
    all.push(s);
    fill.push(s);
  }
  return fill;
}

/**
 * The picks of `select` over `pools`, the narrowest first, until one gives `k`. Under the caps a
 * wider pool can give fewer picks than a narrower one, so the fullest list is kept, with its pool;
 * on a tie, the wider one. `widest` is the last pool tried.
 */
export function fullestOver(pools: Iterable<readonly Scored[]>, k: number, select: (pool: readonly Scored[]) => Scored[]): { picked: Scored[]; pool: readonly Scored[]; widest: readonly Scored[] } {
  let best: { picked: Scored[]; pool: readonly Scored[] } = { picked: [], pool: [] };
  let widest: readonly Scored[] = [];
  for (const pool of pools) {
    widest = pool;
    const picked = select(pool);
    if (picked.length >= best.picked.length) best = { picked, pool };
    if (picked.length >= k) break;
  }
  return { ...best, widest };
}

/** True for a film whose best moods (`topMoods`) share one with the seed's. */
export function sharesMood(seed: Candidate): (s: Scored) => boolean {
  const seedMoods = topMoods(seed);
  return (s) => topMoods(s.candidate).some((m) => seedMoods.includes(m));
}

/**
 * The picks of a "like X" request under the seed rules: the films that share a mood with the
 * seed (`sharesMood`) first, by `selectDiverse`; when fewer than `k` share one, the rest fill
 * by score under the caps. `start` and `admits` are those of `selectDiverse`.
 */
export function sharedMoodFirst(pool: readonly Scored[], seed: Candidate, k: number, caps: Caps, start: readonly Scored[] = [], admits: Admits = admitsAll): Scored[] {
  const shares = sharesMood(seed);
  const picked = selectDiverse(pool.filter(shares), k, caps, start, admits);
  return [...picked, ...fillUnder(picked, pool.filter((s) => !shares(s)).sort(byScore), k, caps, admits)];
}

/** The genres of a seed that its neighbours are compared by: without drama, which is on most films, unless it is the only one. */
export function seedGenres(seed: Pick<Candidate, 'genres'>): readonly string[] {
  const telling = seed.genres.filter((g) => g !== 'drama');
  return telling.length > 0 ? telling : seed.genres;
}

/** The share of the seed's genres (`seedGenres`) that a film needs to stand before the other neighbours. */
export const GENRE_KEEP_MIN = 0.5;
/** True for a film with at least `GENRE_KEEP_MIN` of the seed's genres. */
export function keepsGenres(seed: Pick<Candidate, 'genres'>): (s: Pick<Scored, 'candidate'>) => boolean {
  const genres = seedGenres(seed);
  return ({ candidate }) => genres.filter((g) => candidate.genres.includes(g)).length >= GENRE_KEEP_MIN * genres.length;
}

/**
 * The picks of a "like X" request over the seed's `neighbourhoods`, the narrowest first. The films
 * that keep its genres (`keepsGenres`) come first, each neighbourhood by `select`; the others take
 * the places these leave empty under the caps, by score. No pick may take the room that the genre
 * needs to fill the first `page` picks, when it can.
 */
export function sharedGenreFirst(neighbourhoods: ReadonlyArray<readonly Scored[]>, seed: Candidate, k: number, page: number, caps: Caps, select: (pool: readonly Scored[], start: readonly Scored[], admits: Admits) => Scored[]): Scored[] {
  const keeps = keepsGenres(seed);
  const keeping = neighbourhoods.map((films) => films.filter(keeps));
  const want = Math.min(k, page);
  const enough = keeping.find((films) => roomFor([], films, want, caps) === want) ?? keeping.at(-1) ?? [];
  const admits = leavesRoom(enough, roomFor([], enough, want, caps), caps);
  let picked: Scored[] = [];
  for (const films of keeping) {
    picked = select(films, picked, admits);
    picked.push(...fillUnder(picked, [...films].sort(byScore), k, caps, admits));
  }
  for (const films of neighbourhoods) picked.push(...fillUnder(picked, films.filter((s) => !keeps(s)).sort(byScore), k, caps));
  return picked;
}

/**
 * Films a bare mood request counts as fitting it well: the best this many by the score without
 * the taste term (`fitScore`, the request alone), ties at the cut included. Taste orders the
 * films inside this set; it never brings one in from outside.
 */
export const MOOD_FIT_POOL = 30;

/** The films of `scored` that fit the request well: the best `size` by `fitScore`, or by the score, with ties. */
export function wellFitting(scored: readonly Scored[], size = MOOD_FIT_POOL, by: 'fitScore' | 'score' = 'fitScore'): Scored[] {
  const values = scored.map((s) => s[by]).sort((a, b) => b - a);
  const floor = values[Math.min(size, values.length) - 1] ?? -Infinity;
  return scored.filter((s) => s[by] >= floor);
}

/**
 * The well-fitting sets a bare mood request tries, the narrowest first and ending with all of
 * `scored`. With `family` (Kids in the watch company) each set also holds as many of the family
 * films that fit best: the mood still orders each group, and the kids lean chooses between them.
 */
export function moodFitSets(scored: readonly Scored[], family?: (c: Candidate) => boolean): Scored[][] {
  const families = family ? scored.filter((s) => family(s.candidate)) : [];
  const sets = [MOOD_FIT_POOL, LEAD_POOL].map((size) => {
    const set = new Set([...wellFitting(scored, size), ...wellFitting(families, size)]);
    return scored.filter((s) => set.has(s));
  });
  return [...sets, [...scored]];
}

/** Liked films a profile needs before one pick is kept close to its taste. */
export const TASTE_PICK_MIN_LIKED = 3;

/**
 * Keeps one taste-driven pick. MMR can push out every film close to a liked one when the
 * request pulls elsewhere (a hide reshuffles the list, and the next taste film loses on
 * diversity). With at least `TASTE_PICK_MIN_LIKED` liked films and no pick close to any of
 * them (`isClose`), the last pick gives way to the best-scored film of the MMR pool that
 * is that close and keeps the caps. The caller passes only films that may be picked: for a
 * bare mood that is the well-fitting set (`wellFitting`), so a taste pick never trades the
 * mood away. Without such a film, or when `keeps` refuses the new list, the picks stay as they are.
 */
export function keepTastePick(
  picked: readonly Scored[],
  scored: readonly Scored[],
  liked: readonly Candidate[],
  weights: Weights,
  isClose: (c: Candidate, liked: Candidate) => boolean,
  keeps: (next: readonly Scored[]) => boolean = () => true,
): Scored[] {
  if (liked.length < TASTE_PICK_MIN_LIKED || picked.length === 0) return [...picked];
  const close = (s: Scored) => liked.some((l) => l.id !== s.candidate.id && isClose(s.candidate, l));
  if (picked.some(close)) return [...picked];
  const kept = picked.slice(0, -1);
  const swap = [...scored]
    .sort(byScore)
    .slice(0, weights.mmrPool)
    .find((s) => close(s) && !picked.includes(s) && !breaksCap(s, kept, weights) && keeps([...kept, s]));
  return swap ? [...kept, swap] : [...picked];
}

/** Films the lead rule reads: the size of the second well-fitting set. */
export const LEAD_POOL = 3 * MOOD_FIT_POOL;
/** Picks of the first five inside the stated eras, the lead included, when enough films fit. */
export const STATED_ERA_MIN = 4;

/** True for a film of one of `eras`. */
export const inEras = (eras: readonly EraId[]) => (s: Scored) => {
  const era = eraOf(s.candidate.year);
  return era != null && eras.includes(era);
};

/** The highest normalised intensity of a calm film: level 3 of 5. */
export const CALM_MAX = 0.5;
/** True for a film whose intensity is known and calm. */
const isCalm = ({ candidate }: Scored) => (candidate.mood?.axes.intensity ?? Infinity) <= CALM_MAX;

/** Never fewer films than fit: what each cap alone lets through, so `roomFor` can stop when it finds that many. */
function roomBound(picked: readonly Capped[], open: readonly Capped[], want: number, caps: Caps): number {
  const eraMax = caps.maxPerEra * Math.ceil((picked.length + want) / ERA_CAP_PICKS);
  const through = (key: (c: Candidate) => string | null, max: (key: string) => number) => {
    const counts = new Map<string | null, number>();
    for (const { candidate } of open) counts.set(key(candidate), (counts.get(key(candidate)) ?? 0) + 1);
    let room = 0;
    for (const [k, n] of counts) room += k == null ? n : Math.min(n, max(k) - picked.filter((p) => key(p.candidate) === k).length);
    return room;
  };
  return Math.min(
    want,
    through((c) => c.primaryGenre, () => caps.maxPerGenre),
    through((c) => eraOf(c.year), () => eraMax),
    through(seriesCapKey, (series) => (series === caps.seedSeries ? SEED_SERIES_MAX : caps.maxPerSeries)),
  );
}

/** The most films of `pool`, `want` at most, that keep the caps beside `picked`: an exact search. */
export function roomFor(picked: readonly Capped[], pool: readonly Capped[], want: number, caps: Caps): number {
  if (want <= 0) return 0;
  const open = pool.filter((s) => !breaksCap(s, picked, caps));
  // Films alike to every cap leave the same room, so one of them stands for all. A series with one
  // film left caps nothing.
  const inSeries = new Map<string | null, number>();
  for (const { candidate } of open) inSeries.set(seriesCapKey(candidate), (inSeries.get(seriesCapKey(candidate)) ?? 0) + 1);
  const seen = new Set<string>();
  const bound = roomBound(picked, open, want, caps);
  let most = 0;
  for (const [i, s] of open.entries()) {
    const series = seriesCapKey(s.candidate);
    const alike = [inSeries.get(series)! > 1 ? series : null, s.candidate.primaryGenre, eraOf(s.candidate.year)].join('|');
    if (seen.has(alike)) continue;
    seen.add(alike);
    most = Math.max(most, 1 + roomFor([...picked, s], open.slice(i + 1), want - 1, caps));
    if (most === bound) break;
  }
  return most;
}

/** Admits a film only when `pool` can still bring the list to `size` picks under the caps. */
function leavesRoom(pool: readonly Scored[], size: number, caps: Caps): Admits {
  return (s, picked) => {
    const next = [...picked, s];
    const left = Math.max(0, size - next.length);
    return roomFor(next, pool.filter((o) => !next.includes(o)), left, caps) === left;
  };
}

/**
 * The start of a list for a viewer with stated eras or, with `calm`, the answer "some tension":
 * the lead, then the films of `eras` that bring the first five to `STATED_ERA_MIN` of them. The
 * lead is the best-scored film of the first group that has one: calm and in the eras, calm, in the
 * eras. The others are picked by `selectDiverse`, which passes over a film that would leave too
 * little room under the caps for the rest; when `set` has too few, as many as fit are used.
 * Empty when no film of `set` can lead by the answers.
 */
export function statedStart(set: readonly Scored[], eras: readonly EraId[], calm: boolean, k: number, caps: Caps): Scored[] {
  const inEra = inEras(eras);
  const best = [...set].sort(byScore);
  const quiet = calm ? best.filter(isCalm) : [];
  const lead = quiet.find(inEra) ?? quiet[0] ?? best.find(inEra);
  if (!lead || k < 1) return [];
  const others = set.filter((s) => s !== lead && inEra(s));
  const size = 1 + roomFor([lead], others, Math.min(STATED_ERA_MIN - (inEra(lead) ? 1 : 0), k - 1), caps);
  return selectDiverse(others, size, { ...caps, mmrPool: Infinity }, [lead], leavesRoom(others, size, caps));
}

/** The continuous mood fit at which a film fits a mood under a kids rule. */
export const KIDS_FIT_MIN = 0.5;
/** Under a kids rule a mood request with fewer fitting films than this is filled from close moods. */
export const KIDS_FILL_BELOW = 5;
/** The moods closest to each mood, nearest first (by target distance, ties in mood order): the kids fill takes them in this order. */
export const CLOSE_MOODS: Readonly<Record<MoodId, readonly MoodId[]>> = {
  cozy: ['funny', 'feel_good', 'romantic'],
  funny: ['cozy', 'feel_good', 'epic'],
  feel_good: ['cozy', 'funny', 'romantic'],
  romantic: ['feel_good', 'epic', 'calm_beautiful'],
  adrenaline: ['tense', 'epic', 'romantic'],
  tense: ['dark_gritty', 'scary', 'moving'],
  scary: ['dark_gritty', 'tense', 'moving'],
  mind_bending: ['tense', 'epic', 'romantic'],
  moving: ['tense', 'romantic', 'scary'],
  dark_gritty: ['tense', 'scary', 'moving'],
  epic: ['romantic', 'feel_good', 'adrenaline'],
  calm_beautiful: ['romantic', 'feel_good', 'epic'],
};

/** True when a film fits a mood under a kids rule. */
export const fitsMood = (c: Candidate, moodId: MoodId) => (c.mood?.fits[moodId] ?? 0) >= KIDS_FIT_MIN;

/**
 * The kids fill after `picked`: for each close mood of `moodId` in turn, the best-scored films of
 * `scored` that fit it and keep the caps, until there are `k` picks. Each fill pick comes with the
 * close mood it fits.
 */
export function closeMoodFill(picked: readonly Scored[], scored: readonly Scored[], moodId: MoodId, k: number, weights: Weights): Array<{ scored: Scored; moodId: MoodId }> {
  const taken = [...picked];
  const ids = new Set(picked.map((s) => s.candidate.id));
  const fill: Array<{ scored: Scored; moodId: MoodId }> = [];
  const ranked = [...scored].sort(byScore);
  for (const close of CLOSE_MOODS[moodId]) {
    for (const s of ranked) {
      if (taken.length >= k) return fill;
      if (ids.has(s.candidate.id) || !fitsMood(s.candidate, close) || breaksCap(s, taken, weights)) continue;
      taken.push(s);
      ids.add(s.candidate.id);
      fill.push({ scored: s, moodId: close });
    }
  }
  return fill;
}
