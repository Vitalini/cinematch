/**
 * The pre-registered evaluation of arm G, a marked fresh film in second place: its query set and
 * its judge controls. The contract is `.docs/plans/2026-12-24-arm-g-plan.md`.
 *
 *   npm run eval:arm-g -- --check-controls --dir <catalogue>          # builds both control lists, writes nothing
 *   npm run eval:arm-g -- --draw --day <YYYY-MM-DD> --dir <catalogue> # writes eval/golden/mood-new-queries.jsonl
 *   npm run eval:arm-g -- --controls --dir <catalogue>                # writes eval/arms/g-controls.json
 *
 * The draw and the controls are frozen before any pick of arm G, so both refuse to write a file
 * that exists: there is no second draw.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { isMain, runCli } from '../cli.ts';
import { openDb, type Db } from '../db/client.ts';
import { compareQids, seriesCapKey, tagged } from '../engine/filters.ts';
import { isFresh } from '../engine/fresh.ts';
import { MOODS } from '../engine/moods.ts';
import { round6 } from '../engine/score.ts';
import type { Candidate } from '../engine/types.ts';
import { dot } from '../engine/vector.ts';
import { ARMS_DIR, cards, CONTROL_DRAW, dayOf, drawControls, loadSets, readPoolKeys, SETS, type PoolKeyRow, type SetLabels } from './arms.ts';
import { GOLDEN_DIR, loadGolden, parseQueries, type GoldenQuery, type GoldenSet } from './golden.ts';
import { shuffle } from './prng.ts';
import { loadEvalCatalog } from './run.ts';

/** Pre-registered seeds: the profile of the new queries and the controls of a second judge round. */
export const SEEDS = { draw: 50, secondControls: 47 } as const;
/** The refresh day must be later than the day of the catalogue the failed experiment used. */
export const LAST_OLD_DAY = '2026-12-23';
/** A film people know: the lowest popularity percentile a drawn film may have. */
export const DRAW_MIN_POP = 0.9;
export const LOVED = 6;
export const DISLIKED = 3;
export const NEW_QUERIES_FILE = resolve(GOLDEN_DIR, 'mood-new-queries.jsonl');
export const CONTROLS_FILE = resolve(ARMS_DIR, 'g-controls.json');

// ---------- query set ----------

export interface NewProfile {
  love: string[];
  dislike: string[];
}

/** Stops when the stored tag mark of a film differs from what its mood row says. */
export function checkTagged(films: readonly Candidate[]): void {
  const differ = films.filter((c) => tagged(c) !== c.tagged).map((c) => c.id);
  if (differ.length) throw new Error(`the tag mark and the mood row disagree for ${differ.length} films (${differ.slice(0, 5).join(', ')})`);
}

/** Every film in a profile of the three older sets. */
export const olderProfileFilms = (): Set<string> =>
  new Set(SETS.flatMap((set) => loadGolden(GOLDEN_DIR, set).queries.flatMap(({ profile }) => (profile === 'none' ? [] : [...profile.love, ...(profile.dislike ?? [])]))));

/**
 * The profile of the new queries: a seeded first film among the known, tagged films that are not
 * fresh on `day` and in no older profile, the five films most like it, and the three least like
 * it. No series, or franchise without a series, gives two films.
 */
export function drawProfile(films: readonly Candidate[], older: ReadonlySet<string>, day: string, seed: number = SEEDS.draw): NewProfile {
  checkTagged(films);
  const pool = films.filter((c) => tagged(c) && c.popPct != null && c.popPct >= DRAW_MIN_POP && !isFresh(c.releaseDate, day) && !older.has(c.id)).sort((a, b) => compareQids(a.id, b.id));
  const [first] = shuffle(pool, seed);
  if (!first) throw new Error('the pool of the draw is empty');
  const rest = pool.filter((c) => c !== first).map((film) => ({ film, similarity: round6(dot(film.embedding, first.embedding)) }));
  const drawn = [first];
  /** Adds up to `n` films, the highest `sign * similarity` first. */
  const take = (n: number, sign: 1 | -1): string[] => {
    const before = drawn.length;
    for (const { film } of [...rest].sort((a, b) => sign * (b.similarity - a.similarity) || compareQids(a.film.id, b.film.id))) {
      if (drawn.length === before + n) break;
      const series = seriesCapKey(film);
      if (!drawn.includes(film) && (series == null || !drawn.some((d) => seriesCapKey(d) === series))) drawn.push(film);
    }
    return drawn.slice(before).map((c) => c.id);
  };
  const love = [first.id, ...take(LOVED - 1, 1)];
  const dislike = take(DISLIKED, -1);
  if (love.length < LOVED || dislike.length < DISLIKED) throw new Error(`the draw gives ${love.length} loved and ${dislike.length} disliked films of a pool of ${pool.length}; it needs ${LOVED} and ${DISLIKED}`);
  return { love, dislike };
}

/** The 24 new queries: the 12 mood buttons without a profile, then the same 12 with `profile`. */
export const newQueries = (profile: NewProfile): GoldenQuery[] =>
  (['none', profile] as const).flatMap((p, half) =>
    MOODS.map((m, i): GoldenQuery => ({ id: `n${String(half * MOODS.length + i + 1).padStart(2, '0')}`, kind: 'mood', text: m.label, request: { moodId: m.id, company: 'solo' }, profile: p })),
  );

export async function draw(db: Db, day: string): Promise<GoldenQuery[]> {
  if (day <= LAST_OLD_DAY) throw new Error(`the day must be later than ${LAST_OLD_DAY}`);
  const { films } = await loadEvalCatalog(db);
  return newQueries(drawProfile(films, olderProfileFilms(), day));
}

export const queriesText = (queries: readonly GoldenQuery[]) => queries.map((q) => JSON.stringify(q)).join('\n') + '\n';
/** The new set. It is not one of `GOLDEN_SETS`, so no older evaluation reads it. */
export const loadNewQueries = (file: string = NEW_QUERIES_FILE): GoldenQuery[] => parseQueries(readFileSync(file, 'utf8'));

// ---------- judge controls ----------

export interface Control {
  set: GoldenSet;
  query_id: string;
  request: string;
  film_id: string;
  expected: 'fit' | 'miss';
}
export interface Controls {
  first: Control[];
  second: Control[];
}
type Sets = Record<GoldenSet, SetLabels>;

/** The judge sees the request text and not the query id, so a pair is the text and the film. */
const textPair = (request: string, film: string) => JSON.stringify([request, film]);

/**
 * The controls of both judge rounds. Round one takes the control rows of the third older key;
 * round two draws again, without any row of the four older keys, also under another query id.
 */
export function buildControls(sets: Sets, keys: readonly (readonly PoolKeyRow[])[]): Controls {
  const textOf = (set: GoldenSet, id: string) => {
    const text = sets[set].queryText.get(id);
    if (text == null) throw new Error(`query ${id} is not in the ${set} set`);
    return text;
  };
  const control = (r: { set: GoldenSet; query_id: string; film_id: string; expected?: 'fit' | 'miss' }): Control => {
    if (!r.expected) throw new Error(`control ${r.query_id} ${r.film_id} has no expected label`);
    return { set: r.set, query_id: r.query_id, request: textOf(r.set, r.query_id), film_id: r.film_id, expected: r.expected };
  };
  if (keys.length !== 4) throw new Error(`expected the keys of four older judge rounds, found ${keys.length}`);
  const used = new Set(keys.flat().map((r) => textPair(textOf(r.set, r.query_id), r.film_id)));
  const unused = Object.fromEntries(
    SETS.map((set) => [set, { ...sets[set], labels: sets[set].labels.filter((l) => !used.has(textPair(textOf(set, l.query_id), l.film_id))) }]),
  ) as Sets;
  return { first: keys[2]!.filter((r) => r.control).map(control), second: drawControls(unused, SEEDS.secondControls).map(control) };
}

const CONTROLS = CONTROL_DRAW.reduce((n, [, , count]) => n + count, 0);

/** Stops when a list is short, holds a pair twice, or names a film without a card. */
export function checkControls(controls: Controls, hasCard: (film: string) => boolean): void {
  for (const name of ['first', 'second'] as const) {
    const rows = controls[name];
    const pairs = new Set(rows.map((r) => textPair(r.request, r.film_id)));
    if (rows.length !== CONTROLS || pairs.size !== CONTROLS) throw new Error(`the ${name} control list has ${rows.length} rows and ${pairs.size} different pairs; it needs ${CONTROLS}`);
    const missing = rows.filter((r) => !hasCard(r.film_id)).map((r) => r.film_id);
    if (missing.length) throw new Error(`the ${name} control list has films without a card: ${missing.join(', ')}`);
  }
}

async function controlsOn(db: Db): Promise<Controls> {
  const controls = buildControls(loadSets(), readPoolKeys());
  const films = await cards(db, [...new Set([...controls.first, ...controls.second].map((r) => r.film_id))]);
  checkControls(controls, (id) => films.has(id));
  return controls;
}

// ---------- command line ----------

function writeOnce(file: string, text: string): void {
  if (existsSync(file)) throw new Error(`${file} exists; it is frozen and never written again`);
  writeFileSync(file, text);
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { dir: { type: 'string' }, day: { type: 'string' }, draw: { type: 'boolean' }, controls: { type: 'boolean' }, 'check-controls': { type: 'boolean' } },
  });
  const day = dayOf(values.day);
  if (!values.dir || (!values.draw && !values.controls && !values['check-controls'])) throw new Error('usage: arm-g --check-controls --dir <catalogue> | --draw --day <YYYY-MM-DD> --dir <catalogue> | --controls --dir <catalogue>');
  if (values.draw && !day) throw new Error('--draw takes --day <YYYY-MM-DD>, the day of the refresh');
  const { db, close } = await openDb(`pglite:${values.dir}`);
  try {
    if (values.draw) {
      writeOnce(NEW_QUERIES_FILE, queriesText(await draw(db, day!)));
      console.log(`draw: ${loadNewQueries().length} queries -> ${NEW_QUERIES_FILE}`);
    } else {
      const controls = await controlsOn(db);
      if (values.controls) writeOnce(CONTROLS_FILE, JSON.stringify(controls, null, 1) + '\n');
      const { catalogVersion, catalogChecksum } = await loadEvalCatalog(db);
      console.log(`controls: ${controls.first.length} and ${controls.second.length} different pairs, every film has a card; catalogue ${catalogVersion} (${catalogChecksum})`);
    }
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(main);
