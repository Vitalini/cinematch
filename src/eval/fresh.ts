/**
 * The checks of the fresh films that need a catalogue: what the first two cards of the bare moods
 * show, whether the picks ignore the request date, and whether a list for children holds an untagged
 * new film. `src/eval/arms.ts` prints them (`--score`, `--untagged`); the evaluation gate runs the
 * last one.
 */
import { ADULT_AGE, ageFloor } from '../engine/age.ts';
import { isFresh } from '../engine/fresh.ts';
import { MOOD_IDS } from '../engine/moods.ts';
import { recommend } from '../engine/recommend.ts';
import type { Candidate, MoodId, RecommendInput, Viewer } from '../engine/types.ts';
import { buildProfile } from '../server/build-profile.ts';
import { BIRTH_YEARS, REF_YEAR } from './age.ts';
import type { EvalCatalog, PreparedQuery } from './run.ts';

/** The first cards in which a fresh film counts. */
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

const ranked = async (catalog: Catalog, input: RecommendInput) => (await recommend(input, { source: catalog.source })).items.map((i) => i.filmId);

// ---------- the first two cards ----------

export interface FreshMood {
  moodId: MoodId;
  /** The top five with the request date. */
  picks: string[];
  /** How many of the first two cards are fresh. */
  first: number;
}

/** How many of the first two cards are fresh. */
export const freshFirst = (picks: readonly string[], byId: ReadonlyMap<string, Pick<Candidate, 'releaseDate'>>, today: string) =>
  picks.slice(0, FIRST_CARDS).filter((id) => isFresh(byId.get(id)?.releaseDate ?? null, today)).length;

/** The 12 bare moods with the request date. */
export async function freshMoods(catalog: Catalog, today: string): Promise<FreshMood[]> {
  const rows: FreshMood[] = [];
  for (const moodId of MOOD_IDS) {
    const picks = await ranked(catalog, { ...bareMood(catalog, moodId, TOP), today });
    rows.push({ moodId, picks, first: freshFirst(picks, catalog.byId, today) });
  }
  return rows;
}

// ---------- the request date ----------

/** The golden queries whose picks change with the request date. */
export async function datedDifferences(catalog: Catalog, prepared: readonly PreparedQuery[], today: string): Promise<{ checked: number; changed: string[] }> {
  const changed: string[] = [];
  for (const { query, input } of prepared) {
    const [undated, dated] = [await ranked(catalog, input), await ranked(catalog, { ...input, today })];
    if (undated.join() !== dated.join()) changed.push(query.id);
  }
  return { checked: prepared.length, changed };
}

// ---------- untagged films in lists for children ----------

export type ChildLists = Record<string, readonly string[]>;

/** The top ten of every bare mood With kids and for each evaluated viewer under 18, by list name. */
export async function childLists(catalog: Catalog, today?: string): Promise<ChildLists> {
  const lists: ChildLists = {};
  const minors = BIRTH_YEARS.filter((y) => ageFloor(y, REF_YEAR) < ADULT_AGE);
  for (const moodId of MOOD_IDS) {
    const bare = bareMood(catalog, moodId, CHILD_TOP);
    const requests: Array<[string, RecommendInput]> = [
      ['kids', { ...bare, request: { ...bare.request, company: 'kids' } }],
      ...minors.map((birthYear): [string, RecommendInput] => [`born ${birthYear}`, bareMood(catalog, moodId, CHILD_TOP, { birthYear, refYear: REF_YEAR })]),
    ];
    for (const [who, input] of requests) lists[`${who} ${moodId}`] = await ranked(catalog, { ...input, ...(today && { today }) });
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

/** The gate verdict: throws when a list for children holds an untagged fresh-lane film. It says how many such films the catalogue holds: with none, nothing was tried. */
export function checkUntagged(lists: ChildLists, byId: Parameters<typeof untaggedPicks>[1]): string {
  const found = untaggedPicks(lists, byId);
  if (found.length) throw new Error(`untagged fresh-lane films in lists for children: ${found.join(', ')}`);
  const held = [...byId.values()].filter((c) => c.lane === 'fresh' && !c.tagged).length;
  return `untagged fresh-lane films in ${Object.keys(lists).length} lists for children: 0 of the ${held} in the catalogue, OK`;
}
