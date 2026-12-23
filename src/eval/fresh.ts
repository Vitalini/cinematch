/**
 * The checks of the fresh rule that need a catalogue: how many fresh films fit each bare mood, what
 * the first two cards show, whether requests outside the rule ignore the request date, and whether a
 * list for children holds an untagged new film. `src/eval/arms.ts` prints them (`--fresh-counts`,
 * `--untagged`, `--score`); the evaluation gate runs the last one.
 */
import { ADULT_AGE, ageFloor } from '../engine/age.ts';
import { FRESH_FIT_SET, freshMeasure, isFresh, keepsFreshPlace, qualifyingFresh } from '../engine/fresh.ts';
import { breaksCap, requestCaps, wellFitting } from '../engine/mmr.ts';
import { MOOD_IDS } from '../engine/moods.ts';
import { candidateQuery, recommend } from '../engine/recommend.ts';
import { scoreCandidate, scoringContext, type Scored } from '../engine/score.ts';
import type { Candidate, MoodId, RecommendInput, Viewer } from '../engine/types.ts';
import { DEFAULT_WEIGHTS, type Weights } from '../engine/weights.ts';
import { buildProfile } from '../server/profile.ts';
import { BIRTH_YEARS, REF_YEAR } from './age.ts';
import type { EvalCatalog, PreparedQuery } from './run.ts';

/** The set sizes `--fresh-counts` compares. */
export const COUNT_SIZES = [30, 90] as const;
/** The cards the fresh rule promises: one of the first two. */
export const FIRST_CARDS = 2;
const TOP = 5;
const CHILD_TOP = 10;

type Catalog = Pick<EvalCatalog, 'source' | 'byId' | 'catalogVersion'>;

/** A bare mood as the app sends it for a new viewer. */
const bareMood = (catalog: Catalog, moodId: MoodId, k: number, viewer?: Viewer): RecommendInput => ({
  request: { moodId, company: 'solo', k },
  profile: { ...buildProfile([], new Map()), ...(viewer && { viewer }) },
  catalogVersion: catalog.catalogVersion,
});

const ranked = async (catalog: Catalog, input: RecommendInput, weights: Weights) => (await recommend(input, { source: catalog.source, weights })).items.map((i) => i.filmId);

/** Scores the ordinary and the fresh candidates of a bare mood; `fits(size)` gives the fresh films that pass the fit test. */
async function moodFit(catalog: Catalog, moodId: MoodId, today: string, weights: Weights) {
  const input = bareMood(catalog, moodId, TOP);
  const ctx = scoringContext(input, weights);
  const query = await candidateQuery(input, weights, null, catalog.source);
  const score = (films: readonly Candidate[]) => films.map((c) => scoreCandidate(c, ctx));
  const all = score(await catalog.source.candidates(query));
  const fresh = score(await catalog.source.freshCandidates(query, today));
  return { input, ctx, fits: (size: number) => qualifyingFresh(fresh, wellFitting(all, size), freshMeasure(ctx)) };
}

// ---------- counts ----------

export interface FreshCount {
  moodId: MoodId;
  /** Qualifying fresh films, one count per size of `COUNT_SIZES`. */
  counts: number[];
}

export async function freshCounts(catalog: Catalog, today: string, weights: Weights = DEFAULT_WEIGHTS): Promise<FreshCount[]> {
  const rows: FreshCount[] = [];
  for (const moodId of MOOD_IDS) {
    const { fits } = await moodFit(catalog, moodId, today, weights);
    rows.push({ moodId, counts: COUNT_SIZES.map((size) => fits(size).length) });
  }
  return rows;
}

/** One line per mood and the number of moods with a qualifying film; counts only, never a title. */
export function formatFreshCounts(rows: readonly FreshCount[]): string {
  const line = (name: string, cells: ReadonlyArray<string | number>) => name.padEnd(16) + cells.map((c) => String(c).padStart(8)).join('');
  const moods = COUNT_SIZES.map((_, i) => `${rows.filter((r) => r.counts[i]! > 0).length}/${rows.length}`);
  return [line('mood', COUNT_SIZES.map((s) => `size ${s}`)), ...rows.map((r) => line(r.moodId, r.counts)), line('moods with one', moods)].join('\n');
}

// ---------- the first two cards ----------

export interface FreshMood {
  moodId: MoodId;
  /** The top five with the request date. */
  picks: string[];
  /** How many of the first two cards are fresh. */
  first: number;
  /** A qualifying fresh film could stand in the undated list under the caps. */
  possible: boolean;
}

/** True when `film` is one of `picks`, or can replace one of them under the caps. */
function hasPlace(film: Scored, picks: readonly Scored[], caps: Parameters<typeof breaksCap>[2]): boolean {
  if (picks.some((p) => p.candidate.id === film.candidate.id)) return true;
  return picks.some((out) => !breaksCap(film, picks.filter((p) => p !== out), caps));
}

/** How many of the first two cards are fresh. */
export const freshFirst = (picks: readonly string[], byId: ReadonlyMap<string, Pick<Candidate, 'releaseDate'>>, today: string) =>
  picks.slice(0, FIRST_CARDS).filter((id) => isFresh(byId.get(id)?.releaseDate ?? null, today)).length;

/** The 12 bare moods with the request date: the first two cards, and whether the rule had a film to place. */
export async function freshMoods(catalog: Catalog, today: string, weights: Weights = DEFAULT_WEIGHTS): Promise<FreshMood[]> {
  const rows: FreshMood[] = [];
  for (const moodId of MOOD_IDS) {
    const { input, ctx, fits } = await moodFit(catalog, moodId, today, weights);
    const undated = (await ranked(catalog, input, weights)).map((id) => scoreCandidate(catalog.byId.get(id)!, ctx));
    const picks = await ranked(catalog, { ...input, today }, weights);
    const caps = requestCaps(input, weights);
    rows.push({ moodId, picks, first: freshFirst(picks, catalog.byId, today), possible: fits(FRESH_FIT_SET).some((f) => hasPlace(f, undated, caps)) });
  }
  return rows;
}

// ---------- requests outside the rule ----------

/** The golden queries outside the fresh rule, and those of them whose picks change with the request date. */
export async function datedDifferences(catalog: Catalog, prepared: readonly PreparedQuery[], today: string, weights: Weights = DEFAULT_WEIGHTS): Promise<{ checked: number; changed: string[] }> {
  const outside = prepared.filter((p) => !keepsFreshPlace(p.input));
  const changed: string[] = [];
  for (const { query, input } of outside) {
    const [undated, dated] = [await ranked(catalog, input, weights), await ranked(catalog, { ...input, today }, weights)];
    if (undated.join() !== dated.join()) changed.push(query.id);
  }
  return { checked: outside.length, changed };
}

// ---------- untagged films in lists for children ----------

export type ChildLists = Record<string, readonly string[]>;

/** The top ten of every bare mood With kids and for each evaluated viewer under 18, by list name. */
export async function childLists(catalog: Catalog, today?: string, weights: Weights = DEFAULT_WEIGHTS): Promise<ChildLists> {
  const lists: ChildLists = {};
  const minors = BIRTH_YEARS.filter((y) => ageFloor(y, REF_YEAR) < ADULT_AGE);
  for (const moodId of MOOD_IDS) {
    const bare = bareMood(catalog, moodId, CHILD_TOP);
    const requests: Array<[string, RecommendInput]> = [
      ['kids', { ...bare, request: { ...bare.request, company: 'kids' } }],
      ...minors.map((birthYear): [string, RecommendInput] => [`born ${birthYear}`, bareMood(catalog, moodId, CHILD_TOP, { birthYear, refYear: REF_YEAR })]),
    ];
    for (const [who, input] of requests) lists[`${who} ${moodId}`] = await ranked(catalog, { ...input, ...(today && { today }) }, weights);
  }
  return lists;
}

/**
 * The picks that are fresh-lane films without committed tags. `familyFilm`, `childOk` and `teenOk`
 * do not know this guard, so the age properties cannot see such a pick.
 */
export function untaggedPicks(lists: ChildLists, byId: ReadonlyMap<string, Pick<Candidate, 'lane' | 'tagged'>>): string[] {
  return Object.entries(lists).flatMap(([name, ids]) =>
    ids.filter((id) => {
      const c = byId.get(id);
      return c?.lane === 'fresh' && !c.tagged;
    }).map((id) => `${name} ${id}`),
  );
}

/** The gate verdict: throws when a list for children holds an untagged fresh-lane film. */
export function checkUntagged(lists: ChildLists, byId: Parameters<typeof untaggedPicks>[1]): string {
  const found = untaggedPicks(lists, byId);
  if (found.length) throw new Error(`untagged fresh-lane films in lists for children: ${found.join(', ')}`);
  return `untagged fresh-lane films in ${Object.keys(lists).length} lists for children: 0, OK`;
}
