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

/** The era cap holds per this many picks: 2 of 5, so a list of 10 takes up to 4 films of one band and its first 5 at most 2. */
export const ERA_CAP_PICKS = 5;

/**
 * True when taking `s` would put a third film of one series or one primary genre into `picked`, a
 * second film of the seed's series, or more than `maxPerEra` films of one release band per
 * `ERA_CAP_PICKS` picks.
 */
export function breaksCap(s: Scored, picked: readonly Scored[], weights: Caps): boolean {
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

/**
 * Maximal marginal relevance over the top `mmrPool` films by score:
 * picks `argmax lambda * score - (1 - lambda) * max cos(e_i, e_picked)`, skipping any film that
 * breaks a cap. Returns fewer than `k` films rather than break a cap.
 */
export function selectDiverse(scored: readonly Scored[], k: number, weights: Caps): Scored[] {
  const pool = [...scored].sort(byScore).slice(0, weights.mmrPool);
  const maxSim = new Array<number>(pool.length).fill(0);
  const taken = new Array<boolean>(pool.length).fill(false);
  const picked: Scored[] = [];
  while (picked.length < k) {
    let best = -1;
    let bestValue = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      if (taken[i] || breaksCap(pool[i]!, picked, weights)) continue;
      const value = round6(weights.mmrLambda * pool[i]!.score - (1 - weights.mmrLambda) * maxSim[i]!);
      // Pool order already breaks ties by score, then QID.
      if (value > bestValue) {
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

/** The caps without the era spread: what a list the era cap would leave short fills under. */
export const withoutEraCap = (caps: Caps): Caps => ({ ...caps, maxPerEra: Infinity });

/**
 * The films that fill a list the era cap would leave short: the films of `ranked`, in its order,
 * that are not in `taken` and keep every other cap, until there are `k` picks. None when `taken`
 * is full, so a list full under the caps stays as it is.
 */
export function pastEraCap(taken: readonly Scored[], ranked: readonly Scored[], k: number, caps: Caps): Scored[] {
  const loose = withoutEraCap(caps);
  const all = [...taken];
  const ids = new Set(taken.map((s) => s.candidate.id));
  const fill: Scored[] = [];
  for (const s of ranked) {
    if (all.length >= k) break;
    if (ids.has(s.candidate.id) || breaksCap(s, all, loose)) continue;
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

/**
 * The picks of a "like X" request under the seed rules: the films whose best moods share one with
 * the seed's (`topMoods`) first, by `selectDiverse`; when fewer than `k` share one, the rest fill
 * by score under the caps.
 */
export function sharedMoodFirst(pool: readonly Scored[], seed: Candidate, k: number, caps: Caps): Scored[] {
  const seedMoods = topMoods(seed);
  const shares = (s: Scored) => topMoods(s.candidate).some((m) => seedMoods.includes(m));
  const picked = selectDiverse(pool.filter(shares), k, caps);
  for (const s of [...pool].sort(byScore)) {
    if (picked.length >= k) break;
    if (!shares(s) && !breaksCap(s, picked, caps)) picked.push(s);
  }
  return picked;
}

/**
 * Films a bare mood request counts as fitting it well: the best this many by the score without
 * the taste term (`fitScore`, the request alone), ties at the cut included. Taste orders the
 * films inside this set; it never brings one in from outside.
 */
export const MOOD_FIT_POOL = 30;

/** The films of `scored` that fit the request well: the best `size` by `fitScore`, with ties. */
export function wellFitting(scored: readonly Scored[], size = MOOD_FIT_POOL): Scored[] {
  const fits = scored.map((s) => s.fitScore).sort((a, b) => b - a);
  const floor = fits[Math.min(size, fits.length) - 1] ?? -Infinity;
  return scored.filter((s) => s.fitScore >= floor);
}

/**
 * The well-fitting sets a bare mood request tries, the narrowest first and ending with all of
 * `scored`. With `family` (Kids in the watch company) each set also holds as many of the family
 * films that fit best: the mood still orders each group, and the kids lean chooses between them.
 */
export function moodFitSets(scored: readonly Scored[], family?: (c: Candidate) => boolean): Scored[][] {
  const families = family ? scored.filter((s) => family(s.candidate)) : [];
  const sets = [MOOD_FIT_POOL, 3 * MOOD_FIT_POOL].map((size) => {
    const set = new Set([...wellFitting(scored, size), ...wellFitting(families, size)]);
    return scored.filter((s) => set.has(s));
  });
  return [...sets, [...scored]];
}

/** Liked films a profile needs before one pick is kept close to its taste. */
export const TASTE_PICK_MIN_LIKED = 3;

/** Whether a pick is close to a liked film other than itself. */
export const closeToAny = (liked: readonly Candidate[], isClose: (c: Candidate, liked: Candidate) => boolean) => (s: Scored) =>
  liked.some((l) => l.id !== s.candidate.id && isClose(s.candidate, l));

/**
 * Keeps one taste-driven pick. MMR can push out every film close to a liked one when the
 * request pulls elsewhere (a hide reshuffles the list, and the next taste film loses on
 * diversity). With at least `TASTE_PICK_MIN_LIKED` liked films and no pick close to any of
 * them (`isClose`), the last pick gives way to the best-scored film of the MMR pool that
 * is that close and keeps the caps. The caller passes only films that may be picked: for a
 * bare mood that is the well-fitting set (`wellFitting`), so a taste pick never trades the
 * mood away. Without such a film the picks stay as they are.
 */
export function keepTastePick(
  picked: readonly Scored[],
  scored: readonly Scored[],
  liked: readonly Candidate[],
  weights: Weights,
  isClose: (c: Candidate, liked: Candidate) => boolean,
): Scored[] {
  if (liked.length < TASTE_PICK_MIN_LIKED || picked.length === 0) return [...picked];
  const close = closeToAny(liked, isClose);
  if (picked.some(close)) return [...picked];
  const kept = picked.slice(0, -1);
  const swap = [...scored]
    .sort(byScore)
    .slice(0, weights.mmrPool)
    .find((s) => close(s) && !picked.includes(s) && !breaksCap(s, kept, weights));
  return swap ? [...kept, swap] : [...picked];
}

/** Picks inside the stated eras an implicit request keeps, when the well-fitting set holds them. */
export const STATED_ERA_MIN = 3;

/** Whether a pick is from one of `eras`. */
export const inEras = (eras: readonly EraId[]) => (s: Scored) => {
  const era = eraOf(s.candidate.year);
  return era != null && eras.includes(era);
};

/**
 * The stated-era quota: while fewer than `STATED_ERA_MIN` picks are inside `eras`, the lowest
 * pick outside them gives way to the best-scored film of `pool` (the well-fitting set) inside
 * them that keeps the caps. Stops when no such film is left.
 */
export function keepStatedEras(picked: readonly Scored[], pool: readonly Scored[], eras: readonly EraId[], weights: Weights): Scored[] {
  const inEra = inEras(eras);
  const out = [...picked];
  const ranked = [...pool].sort(byScore).filter(inEra);
  while (out.filter(inEra).length < Math.min(STATED_ERA_MIN, out.length)) {
    const at = out.findLastIndex((s) => !inEra(s));
    const rest = out.filter((_, i) => i !== at);
    const swap = ranked.find((s) => !out.some((p) => p.candidate.id === s.candidate.id) && !breaksCap(s, rest, weights));
    if (!swap) break;
    out[at] = swap;
  }
  return out;
}

/** Picks a list holds on purpose: the kept place leaves `min` of them, or as many as there were. */
export interface Quota {
  counts: (s: Scored) => boolean;
  min: number;
}

/**
 * The kept place for a fresh film, the last step of a ranking: one film of `qualifying` (in score
 * order) goes to the first two cards. It leads when its `measure` is at least that of the first
 * pick, else it is second. A qualifying film that is a pick already moves; otherwise the first one
 * with a legal swap enters (`broughtIn`), and the lowest pick whose removal keeps the caps and the
 * `quotas` leaves. Without a legal swap the picks stay as they are.
 */
export function keepFreshPlace(
  picked: readonly Scored[],
  qualifying: readonly Scored[],
  measure: 'mood' | 'quality',
  caps: Caps,
  quotas: readonly Quota[],
): { picked: Scored[]; broughtIn: Scored | null } {
  if (!picked.length) return { picked: [], broughtIn: null };
  const ids = new Set(qualifying.map((s) => s.candidate.id));
  const present = picked.filter((p) => ids.has(p.candidate.id));
  for (const film of present.length ? present : qualifying) {
    const from = picked.indexOf(film);
    const to = film.components[measure] >= picked[0]!.components[measure] ? 0 : 1;
    if (to >= picked.length) continue;
    for (const out of from >= 0 ? [from] : picked.map((_, i) => i).reverse()) {
      const rest = picked.filter((_, i) => i !== out);
      const next = [...rest.slice(0, to), film, ...rest.slice(to)];
      // The era cap holds for the first cards on their own too; a move inside them changes no cap.
      const others = next.slice(0, ERA_CAP_PICKS).filter((s) => s !== film);
      if (from >= 0 ? from >= ERA_CAP_PICKS && breaksCap(film, others, caps) : breaksCap(film, rest, caps) || breaksCap(film, others, caps)) continue;
      const kept = (list: readonly Scored[], q: Quota) => list.filter(q.counts).length;
      if (quotas.some((q) => kept(next, q) < Math.min(q.min, kept(picked, q)))) continue;
      return { picked: next, broughtIn: from >= 0 ? null : film };
    }
  }
  return { picked: [...picked], broughtIn: null };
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
