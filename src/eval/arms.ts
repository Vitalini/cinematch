/**
 * The pre-registered evaluation of the catalogue work: frozen arms, one pooled blind judging and
 * one score over every arm. An arm is the top 5 of all 92 golden queries (main, relevance, mood),
 * the main-set baselines and the With-kids top 10 of the 12 bare moods, on one catalogue and one
 * commit.
 *
 *   npx tsx src/eval/arms.ts --freeze A --dir data/plan-b/arm-a     # writes eval/arms/A.json and A.top20.json
 *   npx tsx src/eval/arms.ts --guard B --dir data/plan-b/cat-b      # freezes again and compares both files
 *   npx tsx src/eval/arms.ts --guard D --checksum-apart --dir <catalogue>   # reports the catalogue checksum, does not compare it
 *   npx tsx src/eval/arms.ts --pool --dir <catalogue> --out data/plan-b/judge
 *   npx tsx src/eval/arms.ts --pool --append --dir <catalogue> --out data/plan-b/judge/round-2   # next round, key eval/arms/pool-key-2.json
 *   npx tsx src/eval/arms.ts --kids-ages --dir <catalogue> --out data/plan-b/judge
 *   npx tsx src/eval/arms.ts --kids-ages --dir <catalogue> --out data/plan-b/judge --ages data/plan-b/judge/ages.out.txt   # ages-2.txt
 *   npx tsx src/eval/arms.ts --ingest data/plan-b/judge/part-1.out.jsonl data/plan-b/judge/part-2.out.jsonl
 *   npx tsx src/eval/arms.ts --score [--judge-dir data/plan-b/judge] [--dir <catalogue> --ages <file> [--ages <file> ...]]
 *   npx tsx src/eval/arms.ts --freeze F --day <YYYY-MM-DD> --dir <catalogue>   # a dated arm: F, F-taste0, F-taste2
 *   npx tsx src/eval/arms.ts --fresh-counts --day <YYYY-MM-DD> --dir <catalogue>   # qualifying fresh films per mood
 *   npx tsx src/eval/arms.ts --untagged [--day <YYYY-MM-DD>] --dir <catalogue>   # fails on an untagged new film in a list for children
 *
 * Arms A to D belong to the catalogue work and E to F-taste2 to the fresh films. Once arm F is
 * frozen, `--score` prints the gate of F against D instead of D against A.
 *
 * An arm file holds no commit hash and no time, so freezing again on the same catalogue and the
 * same ranking code writes the same bytes. The guard compares the picks section byte for byte
 * (blocking) and the top-20 file with scores. The top-20 file names the catalogue checksum, which
 * holds row timestamps, so a rebuilt catalogue differs there although every score is equal:
 * `--checksum-apart` is for that case. The judge files never name an arm or a control.
 * Labels are appended; no existing row changes. A later judging round writes its own key file and
 * leaves the earlier keys as they are; the controls of the first round stay the binding agreement.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { isMain, runCli } from '../cli.ts';
import { RUBRIC_FILE } from '../data/axes/tagfile/lists.ts';
import { cutWords, modelText } from '../data/wikipedia/text.ts';
import { openDb, type Db } from '../db/client.ts';
import { MOOD_IDS } from '../engine/moods.ts';
import { recommend } from '../engine/recommend.ts';
import { DEFAULT_WEIGHTS, type Weights } from '../engine/weights.ts';
import { fromRoot } from '../paths.ts';
import { buildProfile } from '../server/profile.ts';
import { checkUntagged, childLists, datedDifferences, FIRST_CARDS, formatFreshCounts, freshCounts, freshMoods, untaggedPicks, type FreshMood } from './fresh.ts';
import { GOLDEN_DIR, GOLDEN_SETS, LABELS_FILE, indexLabels, labelSchema, loadGolden, parseJsonl, type GoldenLabel, type GoldenSet, type LabelIndex } from './golden.ts';
import { bootstrap, mean } from './metrics.ts';
import { shuffle } from './prng.ts';
import { loadEvalCatalog, openGoldenRun, runSystems } from './run.ts';

export const ARMS_DIR = fromRoot('eval', 'arms');
export const ARMS = ['A', 'B', 'C', 'D', 'E', 'F', 'F-taste0', 'F-taste2'] as const;
export type Arm = (typeof ARMS)[number];
/** The arms with a request date, and the weights each of them overrides. */
export const DATED_ARMS: Partial<Record<Arm, Partial<Weights>>> = { F: {}, 'F-taste0': { moodTaste: 0 }, 'F-taste2': { moodTaste: 0.2 } };
export const SETS = Object.keys(GOLDEN_SETS) as GoldenSet[];
const TOP = 5;
const KIDS_TOP = 10;
/** The depth of the second guard file, with scores. */
export const GUARD_TOP = 20;

/**
 * Pre-registered seeds and thresholds (the plan's KTD9). `kidsOthersAgain` draws the other films of
 * a later ages file, after the With-kids rule was made stricter.
 */
export const SEEDS = { controls: 44, rejudgeControls: 47, poolOrder: 45, bootstrap: 46, kidsOthers: 48, kidsOthersAgain: 49 } as const;
export const BOOTSTRAP_ITERATIONS = 10_000;
export const COVERAGE_MIN = 0.95;
export const CONTROL_AGREEMENT_MIN = 0.8;
export const MAIN_MAX_DROP = 0.02;
export const RELEVANCE_MAX_DROP = 0.03;
export const MOOD_MIN_GAIN = 0.05;
/** The highest known rating age and the highest second-tagger age a With-kids pick of arm D or F may have. */
export const KIDS_MAX_RATING_AGE = 8;
export const KIDS_MAX_SECOND_AGE = 9;
/** Arm F against arm D: the lowest bound of the interval on the main and the mood set, and the lowest mean on the relevance set. */
export const FRESH_MIN_LOWER_BOUND = -0.05;
export const FRESH_MIN_RELEVANCE = -0.03;
/** Controls (of 60) the judge must agree with. */
export const FRESH_MIN_CONTROLS = 48;
/** Bare moods (of 12) with a fresh film in the first two cards; a miss stops at a report. */
export const FRESH_MIN_MOODS = 10;
/** Controls drawn from existing labels: [set, label, count]. */
export const CONTROL_DRAW: ReadonlyArray<readonly [GoldenSet, 'fit' | 'miss', number]> = [
  ['main', 'fit', 10],
  ['relevance', 'fit', 10],
  ['mood', 'fit', 10],
  ['main', 'miss', 30],
];
/** Films of the kids ages file that are not With-kids picks. */
export const KIDS_OTHERS = 60;

const ranking = z.record(z.string(), z.array(z.string().regex(/^Q\d+$/)));
const picksSchema = z
  .object({
    engine: ranking,
    baselines: z.object({ popular: ranking, genre: ranking }).strict(),
    kids: ranking,
  })
  .strict();
export const armFileSchema = z
  .object({
    arm: z.enum(ARMS),
    catalogVersion: z.string(),
    catalogChecksum: z.string(),
    /** The request date of a dated arm. */
    today: z.iso.date().optional(),
    /** Weights that differ from the defaults. */
    weights: z.object({ moodTaste: z.number() }).strict().optional(),
    picks: picksSchema,
  })
  .strict();
export type ArmFile = z.infer<typeof armFileSchema>;
export type ArmPicks = ArmFile['picks'];

/** The top 20 of every golden query and kids mood with scores: the second guard file. */
export interface ArmTop20 {
  arm: Arm;
  catalogVersion: string;
  catalogChecksum: string;
  engine: Record<string, Array<[string, number]>>;
  kids: Record<string, Array<[string, number]>>;
}

export const armPath = (arm: Arm) => resolve(ARMS_DIR, `${arm}.json`);
export const top20Path = (arm: Arm) => resolve(ARMS_DIR, `${arm}.top20.json`);
/** The bytes of an arm file: stable key order, one space indent, a final newline. */
export const armJson = (file: ArmFile | ArmTop20) => JSON.stringify(file, null, 1) + '\n';
/** The bytes the blocking guard compares: the picks section alone. */
export const picksJson = (file: ArmFile) => JSON.stringify(file.picks, null, 1);

export function readArms(dir: string = ARMS_DIR): ArmFile[] {
  return ARMS.filter((a) => existsSync(resolve(dir, `${a}.json`))).map((a) => armFileSchema.parse(JSON.parse(readFileSync(resolve(dir, `${a}.json`), 'utf8'))));
}

// ---------- freeze ----------

const topOf = (m: ReadonlyMap<string, readonly string[]>, k = TOP) => Object.fromEntries([...m].map(([q, ids]) => [q, ids.slice(0, k)]));

const scored = (items: ReadonlyArray<{ filmId: string; score: number }>): Array<[string, number]> => items.map((i) => [i.filmId, i.score]);

/**
 * The arm on one catalogue: every golden query's top 5, the main-set baselines and the With-kids
 * top 10; and the guard file with the top 20 and scores of the same queries and moods. `rules`
 * holds the request date and the weight override of the arm, which the file keeps.
 */
export async function freezeArm(db: Db, arm: Arm, rules: Pick<ArmFile, 'today' | 'weights'> = {}): Promise<{ file: ArmFile; top20: ArmTop20 }> {
  const cat = await loadEvalCatalog(db);
  const dated = rules.today ? { today: rules.today } : {};
  const weights = { ...DEFAULT_WEIGHTS, ...rules.weights };
  const deps = { source: cat.source, weights };
  const picks: ArmPicks = { engine: {}, baselines: { popular: {}, genre: {} }, kids: {} };
  const top20: ArmTop20 = { arm, catalogVersion: cat.catalogVersion, catalogChecksum: cat.catalogChecksum, engine: {}, kids: {} };
  for (const set of SETS) {
    const run = await openGoldenRun(db, set, cat);
    const prepared = run.prepared.map((p) => ({ ...p, input: { ...p.input, ...dated } }));
    const rankings = await runSystems(prepared, cat, weights);
    Object.assign(picks.engine, topOf(rankings.engine));
    if (set === 'main') picks.baselines = { popular: topOf(rankings.popular), genre: topOf(rankings.genre) };
    for (const p of prepared) {
      const result = await recommend({ ...p.input, request: { ...p.input.request, k: GUARD_TOP } }, deps);
      top20.engine[p.query.id] = scored(result.items);
    }
  }
  const profile = buildProfile([], new Map());
  for (const moodId of MOOD_IDS) {
    const kids = async (k: number) => (await recommend({ request: { moodId, company: 'kids', k }, profile, catalogVersion: cat.catalogVersion, ...dated }, deps)).items;
    picks.kids[moodId] = (await kids(KIDS_TOP)).map((i) => i.filmId);
    top20.kids[moodId] = scored(await kids(GUARD_TOP));
  }
  return { file: { arm, catalogVersion: cat.catalogVersion, catalogChecksum: cat.catalogChecksum, ...dated, ...(rules.weights && { weights: rules.weights }), picks }, top20 };
}

/** The date and weights an arm is frozen with: a dated arm needs `day`, the others refuse one. */
export function armRules(arm: Arm, day: string | undefined): Pick<ArmFile, 'today' | 'weights'> {
  const override = DATED_ARMS[arm];
  if (!override) {
    if (day) throw new Error(`arm ${arm} has no request date; leave --day out`);
    return {};
  }
  return armFileSchema.pick({ today: true, weights: true }).parse({ today: requiredDay(day), ...(Object.keys(override).length > 0 && { weights: override }) });
}

function requiredDay(day: string | undefined): string {
  if (!day || !z.iso.date().safeParse(day).success) throw new Error('--day <YYYY-MM-DD> is needed');
  return day;
}

export interface GuardResult {
  picks: boolean;
  /** Queries and moods whose picks differ. */
  differ: string[];
  top20: boolean;
  checksum: boolean;
}

/**
 * Compares a fresh freeze with the committed files: the picks section byte for byte, then the
 * top-20 file. `checksumApart` leaves the catalogue checksum out of the top-20 comparison.
 */
export function guardArm(committed: ArmFile, committedTop20: string, fresh: { file: ArmFile; top20: ArmTop20 }, checksumApart = false): GuardResult {
  const a = committed.picks;
  const b = fresh.file.picks;
  const changed = (x: Record<string, string[]>, y: Record<string, string[]>, prefix = '') =>
    Object.keys({ ...x, ...y })
      .filter((q) => JSON.stringify(x[q]) !== JSON.stringify(y[q]))
      .map((q) => prefix + q);
  const differ = [...changed(a.engine, b.engine), ...changed(a.baselines.popular, b.baselines.popular, 'popular '), ...changed(a.baselines.genre, b.baselines.genre, 'genre '), ...changed(a.kids, b.kids, 'kids ')];
  const top20 = checksumApart ? { ...fresh.top20, catalogChecksum: (JSON.parse(committedTop20) as ArmTop20).catalogChecksum } : fresh.top20;
  return { picks: picksJson(committed) === picksJson(fresh.file), differ, top20: committedTop20 === armJson(top20), checksum: committed.catalogChecksum === fresh.file.catalogChecksum };
}

/** What the guard prints, and its exit code: 1 when the picks or the top 20 differ. */
export function guardReport(arm: Arm, r: GuardResult, checksumApart = false): { lines: string[]; exitCode: 0 | 1 } {
  const picks = r.picks ? 'identical' : `DIFFERENT (${r.differ.join(', ')})`;
  const top20 = r.top20 ? 'identical' : 'DIFFERENT';
  const lines = checksumApart
    ? [`guard ${arm}: picks ${picks}; top 20 with scores ${top20}; catalogue checksum ${r.checksum ? 'same' : 'differs'} (reported, not compared)`]
    : [`guard ${arm} picks: ${picks}`, `guard ${arm} top 20 with scores: ${top20}`, `guard ${arm} catalogue checksum: ${r.checksum ? 'same' : 'different'}`];
  return { lines, exitCode: r.picks && r.top20 ? 0 : 1 };
}

// ---------- labels ----------

export interface SetLabels {
  queries: string[];
  queryText: Map<string, string>;
  labels: GoldenLabel[];
  index: LabelIndex;
}

export function loadSets(dir: string = GOLDEN_DIR): Record<GoldenSet, SetLabels> {
  return Object.fromEntries(
    SETS.map((set) => {
      const g = loadGolden(dir, set);
      return [set, { queries: g.queries.map((q) => q.id), queryText: new Map(g.queries.map((q) => [q.id, q.text])), labels: g.labels, index: indexLabels(g.labels, g.queries) }];
    }),
  ) as Record<GoldenSet, SetLabels>;
}

const pairKey = (q: string, f: string) => `${q} ${f}`;

// ---------- pool ----------

export interface PoolPair {
  set: GoldenSet;
  query_id: string;
  film_id: string;
}

export const poolKeyRowSchema = z
  .object({ k: z.string().regex(/^j\d{4,}$/), set: z.enum(SETS as [GoldenSet, ...GoldenSet[]]), query_id: z.string(), film_id: z.string().regex(/^Q\d+$/), control: z.boolean(), expected: z.enum(['fit', 'miss']).optional() })
  .strict();
export type PoolKeyRow = z.infer<typeof poolKeyRowSchema>;
/** The key of judging round `round`: `pool-key.json` for the first, `pool-key-<round>.json` after it. */
export const poolKeyPath = (round: number, dir: string = ARMS_DIR) => resolve(dir, round === 1 ? 'pool-key.json' : `pool-key-${round}.json`);
export const POOL_KEY_FILE = poolKeyPath(1);
/** The (query, film) pairs a key sent to the judge, without its controls. */
const pooledPairs = (key: readonly PoolKeyRow[]) => new Set(key.filter((r) => !r.control).map((r) => pairKey(r.query_id, r.film_id)));

/**
 * Every (query, film) pair in any arm's engine top 5 or main-set baseline top 5 that no label
 * file holds, once, in set, query and film order.
 */
export function unjudgedPairs(arms: readonly ArmFile[], sets: Record<GoldenSet, SetLabels>): PoolPair[] {
  const seen = new Set<string>();
  const out: PoolPair[] = [];
  for (const set of SETS) {
    for (const q of sets[set].queries) {
      const picks = arms.flatMap(({ picks: a }) => [...(a.engine[q] ?? []), ...(set === 'main' ? [...(a.baselines.popular[q] ?? []), ...(a.baselines.genre[q] ?? [])] : [])]);
      for (const f of [...new Set(picks)].sort()) {
        if (sets[set].index.get(q)?.has(f) || seen.has(pairKey(q, f))) continue;
        seen.add(pairKey(q, f));
        out.push({ set, query_id: q, film_id: f });
      }
    }
  }
  return out;
}

/**
 * The controls: labelled pairs drawn per set and label with one seed, never a pair the pool holds
 * and never a pair an earlier round pooled (`pooled`), whose label came from the judge itself.
 */
export function drawControls(sets: Record<GoldenSet, SetLabels>, seed: number = SEEDS.controls, pooled: ReadonlySet<string> = new Set()): Array<PoolPair & { expected: 'fit' | 'miss' }> {
  return CONTROL_DRAW.flatMap(([set, label, n], i) => {
    const candidates = sets[set].labels
      .filter((l) => l.label === label && !pooled.has(pairKey(l.query_id, l.film_id)))
      .map((l) => ({ set, query_id: l.query_id, film_id: l.film_id, expected: label }));
    const unique = [...new Map(candidates.map((c) => [pairKey(c.query_id, c.film_id), c])).values()];
    return shuffle(unique, seed + i * 1000).slice(0, n);
  });
}

/** The pool key: pool pairs and controls, shuffled, numbered from `firstK`. */
export function buildPoolKey(pairs: readonly PoolPair[], controls: ReadonlyArray<PoolPair & { expected: 'fit' | 'miss' }>, firstK = 1, seed: number = SEEDS.poolOrder): PoolKeyRow[] {
  const rows = [...pairs.map((p) => ({ ...p, control: false as boolean })), ...controls.map((c) => ({ ...c, control: true }))];
  return shuffle(rows, seed).map((r, i) => ({ k: `j${String(firstK + i).padStart(4, '0')}`, ...r }));
}

export interface JudgeFilm {
  title: string;
  year: number | null;
  runtime: number | null;
  genres: string[];
  directors: string[];
  about: string;
}

/** One judge row: the request and the film card; nothing names an arm or a control. */
export const judgeRow = (k: string, request: string, film: JudgeFilm) => JSON.stringify({ k, request, film });

export const JUDGE_README = `For each row, decide whether the film is a good answer to the request, as the person who typed it would see it. fit: you would be glad to see it among five picks. miss: it ignores or contradicts the request: wrong mood, wrong length when a length is named, wrong era when an era is named, not for children when the request is with kids, or not what 'like <film>' asks for. Use the card and what you know about the film. Do not judge popularity or quality alone. Answer every row. Read no other file.

Input: part-<n>.jsonl, one row per line: {"k", "request", "film": {"title", "year", "runtime", "genres", "directors", "about"}}.
Output: part-<n>.out.jsonl, one row per input row, in the same order: {"k":"j0412","label":"fit"} or {"k":"j0412","label":"miss"}.
`;

type CardRow = {
  id: string;
  title: string;
  year: number | null;
  runtime_min: number | null;
  genre_buckets: string[];
  description: string | null;
  lead: string | null;
  directors: string[] | null;
  genre_labels: string[] | null;
  text_en: string | null;
};

async function cards(db: Db, ids: readonly string[]): Promise<Map<string, CardRow>> {
  if (ids.length === 0) return new Map();
  const res = await db.execute<CardRow>(sql`
    select f.id, f.title, f.year, f.runtime_min, f.genre_buckets, f.description, t.lead_excerpt as lead, t.text_en,
      (select array_agg(p.name order by array_position(f.director_qids, p.id)) from person p where p.id = any(f.director_qids)) as directors,
      (select array_agg(g.label order by array_position(f.genre_qids, g.id)) from genre g where g.id = any(f.genre_qids)) as genre_labels
    from film f left join film_text t on t.film_id = f.id where f.id = any(${`{${ids.join(',')}}`}::text[])`);
  return new Map(res.rows.map((r) => [r.id, r]));
}

const judgeFilm = (c: CardRow): JudgeFilm => ({
  title: c.title,
  year: c.year,
  runtime: c.runtime_min,
  genres: c.genre_buckets,
  directors: c.directors ?? [],
  about: [c.description ? `${c.description.charAt(0).toUpperCase()}${c.description.slice(1)}.` : '', c.lead ? cutWords(c.lead, 60) : ''].filter(Boolean).join(' '),
});

function refuseExisting(path: string): void {
  if (existsSync(path)) throw new Error(`${path} exists; refusing to overwrite it`);
}

async function writePool(db: Db, out: string, opts: { append: boolean; rejudge: boolean }): Promise<void> {
  refuseExisting(out);
  const sets = loadSets();
  const arms = readArms();
  if (arms.length === 0) throw new Error('no arm file in eval/arms; freeze arm A first');
  const rounds = readPoolKeys();
  if (rounds.length > 0 && !opts.append) throw new Error(`${POOL_KEY_FILE} exists; --append writes the key of the next round`);
  const previous = rounds.flat();
  const keyFile = poolKeyPath(rounds.length + 1);
  refuseExisting(keyFile);
  const pairs = unjudgedPairs(arms, sets);
  const controls = drawControls(sets, opts.rejudge ? SEEDS.rejudgeControls : SEEDS.controls, pooledPairs(previous));
  const key = buildPoolKey(pairs, controls, previous.length + 1);
  const films = await cards(db, [...new Set(key.map((r) => r.film_id))]);
  const lines = key.map((r) => {
    const card = films.get(r.film_id);
    if (!card) throw new Error(`film ${r.film_id} of ${r.query_id} is not in the catalogue`);
    return judgeRow(r.k, sets[r.set].queryText.get(r.query_id)!, judgeFilm(card));
  });
  mkdirSync(out, { recursive: true });
  const half = Math.ceil(lines.length / 2);
  writeFileSync(resolve(out, 'part-1.jsonl'), lines.slice(0, half).join('\n') + '\n');
  writeFileSync(resolve(out, 'part-2.jsonl'), lines.slice(half).join('\n') + '\n');
  writeFileSync(resolve(out, 'README.txt'), JUDGE_README);
  mkdirSync(ARMS_DIR, { recursive: true });
  writeFileSync(keyFile, JSON.stringify(key, null, 1) + '\n');
  console.log(`pool round ${rounds.length + 1}: ${pairs.length} unjudged pairs from ${arms.map((a) => a.arm).join(', ')} and ${controls.length} controls -> ${out}/part-1.jsonl (${half}), part-2.jsonl (${lines.length - half}); key ${keyFile}`);
}

export function readPoolKey(file: string = POOL_KEY_FILE): PoolKeyRow[] {
  return z.array(poolKeyRowSchema).parse(JSON.parse(readFileSync(file, 'utf8')));
}

/** The keys of every judging round so far, the first round first. */
export function readPoolKeys(dir: string = ARMS_DIR): PoolKeyRow[][] {
  const rounds: PoolKeyRow[][] = [];
  while (existsSync(poolKeyPath(rounds.length + 1, dir))) rounds.push(readPoolKey(poolKeyPath(rounds.length + 1, dir)));
  return rounds;
}

// ---------- kids ages ----------

/** The first instruction line of an ages file whose output is `outName`. */
const agesHeader = (outName: string) =>
  `Tag every film below by the rubric, but write only "<id> <family> <min_age>" for each film. Write ${outName} next to this file with one line per film in the input order. Read no other file.`;

/**
 * The lead and the first 100 words of the plot: the stored model text without its fact line.
 * Without a plot section the stored text ends with the lead, which is then cut a little longer.
 */
export function agesText(c: Pick<CardRow, 'title' | 'year' | 'description' | 'genre_labels' | 'directors' | 'lead' | 'text_en'>, plotWords = 100): string {
  const facts = modelText({ title: c.title, year: c.year, description: c.description, genres: c.genre_labels ?? [], directors: c.directors ?? [] }, null);
  const text = c.text_en ?? '';
  const about = text.startsWith(facts) ? text.slice(facts.length).trim() : text;
  const lead = c.lead ?? '';
  if (!lead || about.startsWith(lead.slice(0, 40))) return cutWords(about, plotWords + 60);
  return `${lead} ${cutWords(about, plotWords)}`;
}

/** The With-kids picks of the judged arms mixed with `others` other catalogue films, in one shuffled order, with no hint of origin. */
export function kidsAgesIds(kidsPicks: readonly string[], catalogIds: readonly string[], seed: number = SEEDS.kidsOthers, others = KIDS_OTHERS): string[] {
  const picks = [...new Set(kidsPicks)];
  const inPicks = new Set(picks);
  const drawn = shuffle(catalogIds.filter((id) => !inPicks.has(id)).sort(), seed).slice(0, others);
  return shuffle([...picks, ...drawn].sort(), seed);
}

/**
 * A later ages file: only the With-kids picks without a second-tagger age in `ages`, mixed with
 * about half as many other films that have no age either, so no film is tagged twice. Empty when
 * every pick has an age.
 */
export function nextAgesIds(kidsPicks: readonly string[], catalogIds: readonly string[], ages: ReadonlyMap<string, number>): string[] {
  const fresh = [...new Set(kidsPicks)].filter((id) => !ages.has(id));
  if (fresh.length === 0) return [];
  return kidsAgesIds(fresh, catalogIds.filter((id) => !ages.has(id)), SEEDS.kidsOthersAgain, Math.round(fresh.length / 2));
}

/** The With-kids picks the kids limits are checked on: arm D's and, once frozen, arm F's. */
export function kidsPicks(arms: readonly ArmFile[]): string[] {
  return arms.filter((a) => a.arm === 'D' || a.arm === 'F').flatMap((a) => Object.values(a.picks.kids).flat());
}

/**
 * Writes `ages.txt`, or with the outputs of earlier ages files (`known`) the next file
 * `ages-<n>.txt` for the With-kids picks that have no second-tagger age yet.
 */
async function writeKidsAges(db: Db, out: string, known: readonly string[]): Promise<void> {
  const arms = readArms();
  if (!arms.some((a) => a.arm === 'D')) throw new Error('eval/arms/D.json is missing; freeze arm D first');
  const picks = kidsPicks(arms);
  const all = (await db.execute<{ id: string }>(sql`select id from film`)).rows.map((r) => r.id);
  const ids = known.length ? nextAgesIds(picks, all, readAges(known)) : kidsAgesIds(picks, all);
  if (ids.length === 0) {
    console.log(`kids ages: every With-kids pick of arms D and F has a second-tagger age in ${known.join(', ')}; nothing written`);
    return;
  }
  const file = resolve(out, known.length ? `ages-${known.length + 1}.txt` : 'ages.txt');
  refuseExisting(file);
  const rubric = readFileSync(RUBRIC_FILE, 'utf8');
  const films = await cards(db, ids);
  const blocks = ids.map((id) => {
    const c = films.get(id)!;
    return [`=== ${id}`, `Title: ${c.title} (${c.year ?? 'year unknown'}), ${c.runtime_min ?? '?'} min`, `Directors: ${(c.directors ?? []).join(', ')}`, `Genres: ${judgeFilm(c).genres.join(', ')}`, `Text: ${agesText(c)}`].join('\n');
  });
  mkdirSync(out, { recursive: true });
  writeFileSync(file, [agesHeader(basename(file, '.txt') + '.out.txt'), rubric.trim(), ...blocks].join('\n\n') + '\n');
  const inPicks = new Set(picks);
  const asked = ids.filter((id) => inPicks.has(id)).length;
  console.log(`kids ages: ${ids.length} films (${asked} With-kids picks of arms D and F, ${ids.length - asked} other films) -> ${file}`);
}

/** Second-tagger ages from lines `<id> <family> <min_age>`. */
export function parseAges(text: string): Map<string, number> {
  const out = new Map<string, number>();
  text.split('\n').forEach((line, i) => {
    if (line.trim() === '') return;
    const m = /^(Q\d+) ([01]) (\d{1,2})$/.exec(line.trim());
    if (!m || Number(m[3]) > 18) throw new Error(`ages line ${i + 1}: expected "<id> <family 0|1> <min_age 0-18>"`);
    out.set(m[1]!, Number(m[3]));
  });
  return out;
}

/** The ages of several ages outputs; for a film in more than one, the first output wins. */
export function mergeAges(outputs: ReadonlyArray<ReadonlyMap<string, number>>): Map<string, number> {
  const out = new Map<string, number>();
  for (const ages of outputs) for (const [id, age] of ages) if (!out.has(id)) out.set(id, age);
  return out;
}

const readAges = (files: readonly string[]) => mergeAges(files.map((f) => parseAges(readFileSync(f, 'utf8'))));

// ---------- ingest ----------

export const judgedSchema = z.object({ k: z.string(), label: z.enum(['fit', 'miss']) }).strict();
export type Judged = z.infer<typeof judgedSchema>;

/** Judge agreement with the existing labels on the controls. */
export function controlAgreement(key: readonly PoolKeyRow[], judged: readonly Judged[]): { agree: number; total: number } {
  const byK = new Map(judged.map((j) => [j.k, j.label]));
  const controls = key.filter((r) => r.control && byK.has(r.k));
  return { agree: controls.filter((r) => byK.get(r.k) === r.expected).length, total: controls.length };
}

/**
 * Appends the judged non-control pairs of one set to its labels as provisional rows. Throws when
 * a judged pair already has a label (changed or duplicate), when a key is unknown or judged twice.
 */
export function appendJudged(existing: readonly GoldenLabel[], key: readonly PoolKeyRow[], judged: readonly Judged[], set: GoldenSet): GoldenLabel[] {
  const byK = new Map(key.map((r) => [r.k, r]));
  const have = new Map(existing.map((l) => [pairKey(l.query_id, l.film_id), l.label]));
  const seenK = new Set<string>();
  const added: GoldenLabel[] = [];
  for (const j of judged) {
    const row = byK.get(j.k);
    if (!row) throw new Error(`judged row ${j.k} is not in the pool key`);
    if (seenK.has(j.k)) throw new Error(`judged row ${j.k} appears twice`);
    seenK.add(j.k);
    if (row.control || row.set !== set) continue;
    const pair = pairKey(row.query_id, row.film_id);
    if (have.has(pair)) throw new Error(`${row.query_id} ${row.film_id} already has the label "${have.get(pair)}"; labels are never changed or duplicated`);
    have.set(pair, j.label);
    added.push({ query_id: row.query_id, film_id: row.film_id, label: j.label, provisional: true });
  }
  return [...existing, ...added];
}

const labelsFile = (set: GoldenSet) => resolve(GOLDEN_DIR, GOLDEN_SETS[set] + LABELS_FILE);
const readJudged = (files: readonly string[]) => files.flatMap((f) => parseJsonl(readFileSync(f, 'utf8'), judgedSchema, f));

function ingest(files: readonly string[]): void {
  const key = readPoolKeys().flat();
  const judged = readJudged(files);
  const sets = loadSets();
  for (const set of SETS) {
    const merged = appendJudged(sets[set].labels, key, judged, set);
    for (const l of merged) labelSchema.parse(l);
    if (merged.length === sets[set].labels.length) continue;
    writeFileSync(labelsFile(set), merged.map((l) => JSON.stringify(l)).join('\n') + '\n');
    console.log(`${set}: ${sets[set].labels.length} -> ${merged.length} labels`);
  }
  const c = controlAgreement(key, judged);
  console.log(`controls: ${c.agree}/${c.total} agree with the existing labels`);
}

// ---------- score ----------

export interface SystemScore {
  p5: number;
  coverage: number;
  perQuery: Map<string, number>;
}

export interface ArmScore {
  arm: Arm;
  sets: Record<GoldenSet, { engine: SystemScore; popular?: SystemScore; genre?: SystemScore }>;
}

/** P@5 (an unlabelled pick is a miss, divided by 5) and the labelled share of the picks, over the set's queries. */
export function scoreSystem(picks: Readonly<Record<string, readonly string[]>>, queries: readonly string[], index: LabelIndex): SystemScore {
  const perQuery = new Map<string, number>();
  let judged = 0;
  let total = 0;
  for (const q of queries) {
    const top = (picks[q] ?? []).slice(0, TOP);
    perQuery.set(q, top.filter((f) => index.get(q)?.get(f) === 'fit').length / TOP);
    total += top.length;
    judged += top.filter((f) => index.get(q)?.has(f)).length;
  }
  return { p5: mean([...perQuery.values()]), coverage: total === 0 ? 1 : judged / total, perQuery };
}

export function scoreArm(arm: ArmFile, sets: Record<GoldenSet, Pick<SetLabels, 'queries' | 'index'>>): ArmScore {
  const out = {} as ArmScore['sets'];
  for (const set of SETS) {
    const { queries, index } = sets[set];
    out[set] = { engine: scoreSystem(arm.picks.engine, queries, index) };
    if (set === 'main') Object.assign(out[set], { popular: scoreSystem(arm.picks.baselines.popular, queries, index), genre: scoreSystem(arm.picks.baselines.genre, queries, index) });
  }
  return { arm: arm.arm, sets: out };
}

/** The paired bootstrap of mean P@5(D) - mean P@5(A): query resamples with replacement, the 2.5th and 97.5th percentiles. */
export function pairedBootstrap(a: ReadonlyMap<string, number>, d: ReadonlyMap<string, number>, seed: number = SEEDS.bootstrap, iterations = BOOTSTRAP_ITERATIONS) {
  const diffs = [...a.keys()].map((q) => (d.get(q) ?? 0) - a.get(q)!);
  return bootstrap(diffs, { seed, iterations, level: 0.95 });
}

/** Labels without the pooled pairs: the old-label scores, report only. */
export function withoutPooled(sets: Record<GoldenSet, SetLabels>, key: readonly PoolKeyRow[]): Record<GoldenSet, Pick<SetLabels, 'queries' | 'index'>> {
  const pooled = pooledPairs(key);
  return Object.fromEntries(
    SETS.map((set) => {
      const index: LabelIndex = new Map();
      for (const l of sets[set].labels) {
        if (pooled.has(pairKey(l.query_id, l.film_id))) continue;
        if (!index.has(l.query_id)) index.set(l.query_id, new Map());
        index.get(l.query_id)!.set(l.film_id, l.label);
      }
      return [set, { queries: sets[set].queries, index }];
    }),
  ) as Record<GoldenSet, Pick<SetLabels, 'queries' | 'index'>>;
}

/** With-kids picks of one arm with a known rating above PG or a second-tagger age above 9. */
export function kidsViolations(kids: Readonly<Record<string, readonly string[]>>, ratingAge: ReadonlyMap<string, number | null>, secondAge: ReadonlyMap<string, number>): string[] {
  const out: string[] = [];
  for (const [mood, ids] of Object.entries(kids)) {
    for (const id of ids.slice(0, KIDS_TOP)) {
      const rating = ratingAge.get(id);
      const age = secondAge.get(id);
      if (rating != null && rating > KIDS_MAX_RATING_AGE) out.push(`${mood} ${id}: rating age ${rating}`);
      else if (age == null) out.push(`${mood} ${id}: no second-tagger age`);
      else if (age > KIDS_MAX_SECOND_AGE) out.push(`${mood} ${id}: second-tagger age ${age}`);
    }
  }
  return out;
}

export interface GateInput {
  scores: readonly ArmScore[];
  controls?: { agree: number; total: number };
  kids?: string[];
}

const f3 = (x: number) => x.toFixed(3);
const signed = (x: number) => `${x >= 0 ? '+' : ''}${f3(x)}`;

type Verdict = 'pass' | 'miss' | 'fail' | 'void';
const SEVERITY: readonly Verdict[] = ['pass', 'miss', 'fail', 'void'];

/** Gate lines with their verdict: the worst outcome of any line. */
function gateLog() {
  const lines: string[] = [];
  let verdict: Verdict = 'pass';
  return {
    line(ok: boolean, text: string, kind: Exclude<Verdict, 'pass'>) {
      lines.push(`${text}: ${ok ? 'OK' : kind.toUpperCase()}`);
      if (!ok && SEVERITY.indexOf(kind) > SEVERITY.indexOf(verdict)) verdict = kind;
    },
    result: () => ({ lines, verdict }),
  };
}

/** A count of found cases with the first ten of them. */
const listed = (found: readonly string[]) => (found.length ? ` (${found.slice(0, 10).join('; ')})` : '');

/** The coverage line every gate starts with: void when any arm, set and system is judged too thinly. */
function coverageLine(scores: readonly ArmScore[], line: ReturnType<typeof gateLog>['line']): void {
  const low = scores.flatMap((s) =>
    SETS.flatMap((set) =>
      (['engine', 'popular', 'genre'] as const).flatMap((sys) => {
        const c = s.sets[set][sys]?.coverage;
        return c != null && c < COVERAGE_MIN ? [`${s.arm} ${set} ${sys} ${f3(c)}`] : [];
      }),
    ),
  );
  line(low.length === 0, `coverage >= ${COVERAGE_MIN} in every arm and set${low.length ? ` (${low.join('; ')})` : ''}`, 'void');
}

/**
 * The blocking gate lines of the plan's KTD9. Void: a coverage below 0.95 in any arm and set, or
 * the judge agreeing with fewer than 80% of the controls. Fail: a blocking threshold on arm D
 * against arm A, or a With-kids pick of arm D above the kids limits.
 */
export function gateLines({ scores, controls, kids }: GateInput): { lines: string[]; verdict: Verdict } {
  const { line, result } = gateLog();
  coverageLine(scores, line);
  if (!controls || controls.total === 0) line(false, 'controls: not judged yet', 'void');
  else line(controls.agree / controls.total >= CONTROL_AGREEMENT_MIN, `controls ${controls.agree}/${controls.total} agree (>= ${CONTROL_AGREEMENT_MIN})`, 'void');

  const a = scores.find((s) => s.arm === 'A');
  const d = scores.find((s) => s.arm === 'D');
  if (!a || !d) {
    line(false, `arms A and D: ${!a ? 'A' : 'D'} not frozen yet`, 'fail');
    return result();
  }
  const p = (s: ArmScore, set: GoldenSet) => s.sets[set].engine.p5;
  const main = d.sets.main;
  line(p(d, 'main') >= p(a, 'main') - MAIN_MAX_DROP, `main P@5 D ${f3(p(d, 'main'))} >= A ${f3(p(a, 'main'))} - ${MAIN_MAX_DROP}`, 'fail');
  line(main.engine.p5 > main.popular!.p5 && main.engine.p5 > main.genre!.p5, `main P@5 D ${f3(main.engine.p5)} above popular ${f3(main.popular!.p5)} and genre ${f3(main.genre!.p5)}`, 'fail');
  const moodGain = p(d, 'mood') - p(a, 'mood');
  let better = 0;
  let worse = 0;
  for (const [q, x] of a.sets.mood.engine.perQuery) {
    const y = d.sets.mood.engine.perQuery.get(q) ?? 0;
    if (y > x) better++;
    if (y < x) worse++;
  }
  line(moodGain >= MOOD_MIN_GAIN - 1e-9 && better > worse, `mood P@5 D - A ${signed(moodGain)} >= +${MOOD_MIN_GAIN}, improved ${better} > worsened ${worse}`, 'fail');
  line(p(d, 'relevance') >= p(a, 'relevance') - RELEVANCE_MAX_DROP, `relevance P@5 D ${f3(p(d, 'relevance'))} >= A ${f3(p(a, 'relevance'))} - ${RELEVANCE_MAX_DROP}`, 'fail');
  if (kids == null) line(false, 'kids: not checked (needs --dir and --ages)', 'fail');
  else line(kids.length === 0, `kids: ${kids.length} With-kids picks of arm D above the limits${listed(kids)}`, 'fail');
  return result();
}

// ---------- the gate of arm F against arm D ----------

type Interval = ReturnType<typeof pairedBootstrap>;

/** What the catalogue of arm F shows; it needs `--dir`. */
export interface FreshEvidence {
  moods: FreshMood[];
  outside: { checked: number; changed: string[] };
  untagged: string[];
}

export interface FreshGateInput {
  scores: readonly ArmScore[];
  controls?: { agree: number; total: number };
  /** Arm F minus arm D on each set. */
  gain: Record<GoldenSet, Interval>;
  /** The kids violations of arm F; missing when no ages were given. */
  kids?: string[];
  evidence?: FreshEvidence;
  /** Frozen files and labels that changed (`frozenChanges`). */
  changed: string[];
}

const interval = (b: Interval) => `${signed(b.mean)} [${signed(b.lo)}, ${signed(b.hi)}]`;

/**
 * The gate of the fresh films, G1 to G11 of the plan. Void: coverage or the controls. Fail: any
 * blocking line, a check that did not run included. Miss: too few moods show a fresh film (G10);
 * nothing is tuned then, the work stops at a report.
 */
export function freshGateLines({ scores, controls, gain, kids, evidence, changed }: FreshGateInput): { lines: string[]; verdict: Verdict } {
  const { line, result } = gateLog();
  const check = <T>(name: string, seen: T | undefined, needs: string, run: (seen: T) => void) => (seen ? run(seen) : line(false, `${name}: not checked (needs ${needs})`, 'fail'));
  coverageLine(scores, line);
  line((controls?.agree ?? 0) >= FRESH_MIN_CONTROLS, `controls ${controls?.agree ?? 0}/${controls?.total ?? 0} agree (>= ${FRESH_MIN_CONTROLS})`, 'void');
  for (const set of ['main', 'mood'] as const) line(gain[set].lo >= FRESH_MIN_LOWER_BOUND - 1e-9, `${set} P@5 F - D ${interval(gain[set])}, lower bound >= ${FRESH_MIN_LOWER_BOUND}`, 'fail');
  line(gain.relevance.mean >= FRESH_MIN_RELEVANCE - 1e-9, `relevance P@5 F - D ${interval(gain.relevance)}, mean >= ${FRESH_MIN_RELEVANCE}`, 'fail');
  check('fresh place', evidence?.moods, '--dir', (moods) => {
    const missing = moods.filter((m) => m.possible && m.first === 0).map((m) => m.moodId);
    line(missing.length === 0, `fresh place: ${missing.length} moods have a film for it and show none in the first ${FIRST_CARDS} cards${listed(missing)}`, 'fail');
  });
  check('outside the rule', evidence?.outside, '--dir', ({ checked, changed: differ }) => {
    line(checked > 0 && differ.length === 0, `outside the rule: ${differ.length} of ${checked} queries change with the request date${listed(differ)}`, 'fail');
  });
  check('kids', kids, '--dir and --ages', (found) => line(found.length === 0, `kids: ${found.length} With-kids picks of arm F above the limits${listed(found)}`, 'fail'));
  check('untagged', evidence?.untagged, '--dir', (found) => line(found.length === 0, `untagged: ${found.length} untagged fresh-lane films in lists for children${listed(found)}`, 'fail'));
  check('fresh moods', evidence?.moods, '--dir', (moods) => {
    const shown = moods.filter((m) => m.first > 0).map((m) => m.moodId);
    line(shown.length >= FRESH_MIN_MOODS && shown.includes('funny'), `fresh moods: ${shown.length}/${moods.length} show a fresh film in the first ${FIRST_CARDS} cards (>= ${FRESH_MIN_MOODS}, "funny" ${shown.includes('funny') ? 'included' : 'missing'})`, 'miss');
  });
  line(changed.length === 0, `frozen data: ${changed.length} changes in arm D and the labels before this work${listed(changed)}`, 'fail');
  return result();
}

/** SHA-256 of arm D's two files and of the label rows that existed on 2026-12-22, before any pick of arms E or F. */
export const FROZEN = {
  arm: '40b94cf53ec2400f9fe1bd723689b727117f805b26ef52b7713e560d8c426791',
  top20: '3170e3bcabfdef2a7cca97ca03a6707a95768c000d1aa050a05c12df1d0374eb',
  labels: {
    main: { rows: 6831, hash: '4d6c881a20d90a06d73f69cd60694c4a6a99f04b17e73d9a0a40f27d86e95c26' },
    relevance: { rows: 1788, hash: 'd2573967350030ad0225fa39724deeab7fabfe87db58438759d893cc2630be77' },
    mood: { rows: 2232, hash: '3b15e25f8596efc3dfce1ef55dd69c5d198e0c976343df029eb32066d4299356' },
  } satisfies Record<GoldenSet, { rows: number; hash: string }>,
} as const;

export interface FrozenTexts {
  arm: string;
  top20: string;
  labels: Record<GoldenSet, string>;
}
export const readFrozenTexts = (): FrozenTexts => ({
  arm: readFileSync(armPath('D'), 'utf8'),
  top20: readFileSync(top20Path('D'), 'utf8'),
  labels: Object.fromEntries(SETS.map((set) => [set, readFileSync(labelsFile(set), 'utf8')])) as Record<GoldenSet, string>,
});

/** What differs from `FROZEN`: arm D's bytes, an earlier label row, or a pair that has two rows. */
export function frozenChanges(texts: FrozenTexts): string[] {
  const hash = (text: string) => createHash('sha256').update(text).digest('hex');
  const out: string[] = [];
  if (hash(texts.arm) !== FROZEN.arm) out.push('D.json');
  if (hash(texts.top20) !== FROZEN.top20) out.push('D.top20.json');
  for (const set of SETS) {
    const rows = texts.labels[set].trimEnd().split('\n');
    const { rows: n, hash: want } = FROZEN.labels[set];
    if (hash(rows.slice(0, n).join('\n') + '\n') !== want) out.push(`${set} labels`);
    const pairs = rows.map((r) => labelSchema.parse(JSON.parse(r))).map((l) => pairKey(l.query_id, l.film_id));
    if (new Set(pairs).size !== pairs.length) out.push(`${set} labels hold a pair twice`);
  }
  return out;
}

/** The labelled share that fits, over the first `k` picks of every query of one set. */
export function precisionAt(picks: ArmPicks['engine'], { queries, index }: Pick<SetLabels, 'queries' | 'index'>, k: number): number {
  return mean(queries.map((q) => (picks[q] ?? []).slice(0, k).filter((f) => index.get(q)?.get(f) === 'fit').length / k));
}

/** The labels of the films arm F has in a top 5 and arm E has not: what the kept place brought in. */
export function broughtIn(e: ArmFile, f: ArmFile, { queries, index }: Pick<SetLabels, 'queries' | 'index'>): { fit: number; total: number } {
  const labels = queries.flatMap((q) => (f.picks.engine[q] ?? []).filter((id) => !(e.picks.engine[q] ?? []).includes(id)).map((id) => index.get(q)?.get(id)));
  return { fit: labels.filter((l) => l === 'fit').length, total: labels.length };
}

/** The first two cards of the 12 bare moods. */
export function formatFreshMoods(moods: readonly FreshMood[], title: (id: string) => string): string[] {
  const fresh = moods.reduce((n, m) => n + m.first, 0);
  const funny = moods.find((m) => m.moodId === 'funny')?.picks[0];
  return [
    `fresh films in the first ${FIRST_CARDS} cards of the bare moods: ${fresh}/${moods.length * FIRST_CARDS}`,
    ...moods.map((m) => `  ${m.moodId.padEnd(16)} ${m.first}`),
    `first pick of "funny": ${funny ? title(funny) : 'none'}`,
  ];
}

export function formatScores(scores: readonly ArmScore[], title: string): string[] {
  const wide = Math.max(4, ...scores.map((s) => s.arm.length));
  const out = [title, `${'arm'.padEnd(wide)} set        engine P@5  coverage  popular  genre`];
  for (const s of scores) {
    for (const set of SETS) {
      const r = s.sets[set];
      out.push(`${s.arm.padEnd(wide)} ${set.padEnd(10)} ${f3(r.engine.p5)}       ${f3(r.engine.coverage)}     ${r.popular ? f3(r.popular.p5) : '  -  '}    ${r.genre ? f3(r.genre.p5) : '  -'}`);
    }
  }
  return out;
}

const bootstrapSets = (from: ArmScore, to: ArmScore) =>
  Object.fromEntries(SETS.map((set) => [set, pairedBootstrap(from.sets[set].engine.perQuery, to.sets[set].engine.perQuery)])) as Record<GoldenSet, Interval>;

/** `moodTaste` changes only when a variant gains on the mood set beyond chance and does not lose on the main set. */
export const tasteWins = (gain: Record<GoldenSet, Interval>) => gain.mood.lo > 0 && gain.main.lo >= FRESH_MIN_LOWER_BOUND - 1e-9;

async function kidsCheck(db: Db, arm: ArmFile, ages: readonly string[]): Promise<string[]> {
  const ids = [...new Set(Object.values(arm.picks.kids).flat())];
  const res = await db.execute<{ id: string; min_age: number | null }>(sql`select id, min_age from film where id = any(${`{${ids.join(',')}}`}::text[])`);
  return kidsViolations(arm.picks.kids, new Map(res.rows.map((r) => [r.id, r.min_age])), readAges(ages));
}

/** The checks of arm F on its own catalogue, and the first two cards of the bare moods. */
async function freshEvidence(db: Db, f: ArmFile): Promise<{ evidence: FreshEvidence; report: string[] }> {
  const catalog = await loadEvalCatalog(db);
  if (catalog.catalogChecksum !== f.catalogChecksum) throw new Error(`the catalogue of --dir (${catalog.catalogChecksum}) is not the one arm F was frozen on (${f.catalogChecksum})`);
  const { today } = f;
  if (!today) throw new Error('eval/arms/F.json holds no request date');
  const prepared = [];
  for (const set of SETS) prepared.push(...(await openGoldenRun(db, set, catalog)).prepared);
  const moods = await freshMoods(catalog, today);
  const kids = Object.fromEntries(Object.entries(f.picks.kids).map(([mood, ids]) => [`arm F kids ${mood}`, ids]));
  const evidence = { moods, outside: await datedDifferences(catalog, prepared, today), untagged: untaggedPicks({ ...kids, ...(await childLists(catalog, today)) }, catalog.byId) };
  const title = (id: string) => `${catalog.info.get(id)?.title ?? id} (${catalog.info.get(id)?.year ?? 'year unknown'})`;
  return { evidence, report: formatFreshMoods(moods, title) };
}

async function score(opts: { judgeDir?: string; dir?: string; ages: readonly string[] }): Promise<void> {
  const arms = readArms();
  if (arms.length === 0) throw new Error('no arm file in eval/arms');
  const sets = loadSets();
  const key = readPoolKeys().flat();
  const pooled = arms.map((a) => scoreArm(a, sets));
  console.log(formatScores(pooled, key.length ? 'pooled labels' : 'labels (nothing pooled yet)').join('\n'));
  if (key.length) console.log(['', ...formatScores(arms.map((a) => scoreArm(a, withoutPooled(sets, key))), 'old labels (report only)')].join('\n'));
  const scoreOf = (arm: Arm) => pooled.find((s) => s.arm === arm);
  const fileOf = (arm: Arm) => arms.find((a) => a.arm === arm);
  const compare = (from: Arm, to: Arm) => {
    const [x, y] = [scoreOf(from), scoreOf(to)];
    if (!x || !y) return undefined;
    const gain = bootstrapSets(x, y);
    for (const set of SETS) console.log(`bootstrap ${set}: ${to} - ${from} ${f3(gain[set].mean)} [${f3(gain[set].lo)}, ${f3(gain[set].hi)}]`);
    return gain;
  };
  compare('A', 'D');
  compare('D', 'E');
  // The outputs directly in the judge folder: a later round's controls in a subfolder never count here.
  let controls: { agree: number; total: number } | undefined;
  if (opts.judgeDir) {
    const files = readdirSync(opts.judgeDir).filter((f) => /^part-\d+\.out\.jsonl$/.test(f)).map((f) => resolve(opts.judgeDir!, f));
    controls = controlAgreement(key, readJudged(files));
  }
  const print = (gate: { lines: string[]; verdict: Verdict }) => console.log(['', ...gate.lines, `gate: ${gate.verdict === 'miss' ? 'MISS (stop and report; no tuning)' : gate.verdict.toUpperCase()}`].join('\n'));
  const f = fileOf('F');
  const judged = f ?? fileOf('D');
  let kids: string[] | undefined;
  let fresh: Awaited<ReturnType<typeof freshEvidence>> | undefined;
  if (judged && opts.dir) {
    const { db, close } = await openDb(`pglite:${opts.dir}`);
    try {
      if (opts.ages.length) kids = await kidsCheck(db, judged, opts.ages);
      if (f) fresh = await freshEvidence(db, f);
    } finally {
      await close();
    }
  }
  if (!f) return print(gateLines({ scores: pooled, controls, kids }));

  const gain = compare('D', 'F');
  if (!gain) throw new Error('eval/arms/D.json is missing; arm F is scored against it');
  for (const variant of ['F-taste0', 'F-taste2'] as const) {
    const taste = compare('F', variant);
    if (taste) console.log(`moodTaste ${DATED_ARMS[variant]!.moodTaste}: ${tasteWins(taste) ? 'better than the present value' : 'the present value stays'}`);
  }
  for (const set of SETS) console.log(`P@${FIRST_CARDS} ${set}: ${arms.filter((a) => !['A', 'B', 'C'].includes(a.arm)).map((a) => `${a.arm} ${f3(precisionAt(a.picks.engine, sets[set], FIRST_CARDS))}`).join(', ')}`);
  const e = fileOf('E');
  if (e) for (const set of SETS) {
    const { fit, total } = broughtIn(e, f, sets[set]);
    console.log(`films F brings in, ${set}: ${fit} of ${total} fit`);
  }
  if (fresh) console.log(fresh.report.join('\n'));
  print(freshGateLines({ scores: pooled, controls, gain, kids, evidence: fresh?.evidence, changed: frozenChanges(readFrozenTexts()) }));
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      freeze: { type: 'string' },
      pool: { type: 'boolean', default: false },
      'kids-ages': { type: 'boolean', default: false },
      ingest: { type: 'boolean', default: false },
      score: { type: 'boolean', default: false },
      dir: { type: 'string' },
      out: { type: 'string' },
      append: { type: 'boolean', default: false },
      rejudge: { type: 'boolean', default: false },
      'judge-dir': { type: 'string' },
      guard: { type: 'string' },
      'checksum-apart': { type: 'boolean', default: false },
      ages: { type: 'string', multiple: true, default: [] },
      day: { type: 'string' },
      'fresh-counts': { type: 'boolean', default: false },
      untagged: { type: 'boolean', default: false },
    },
  });
  if (values.ingest) return ingest(positionals);
  if (values.score) return score({ judgeDir: values['judge-dir'], dir: values.dir, ages: values.ages });
  if (!values.dir) throw new Error('usage: arms --freeze <arm> [--day <YYYY-MM-DD>] --dir <catalogue> | --guard <arm> [--checksum-apart] --dir <catalogue> | --fresh-counts --day <YYYY-MM-DD> --dir <catalogue> | --untagged [--day <YYYY-MM-DD>] --dir <catalogue> | --pool --dir <catalogue> --out <folder> | --kids-ages --dir <catalogue> --out <folder> | --ingest <files> | --score');
  const { db, close } = await openDb(`pglite:${values.dir}`);
  try {
    if (values.freeze) {
      const arm = z.enum(ARMS).parse(values.freeze);
      const { file, top20 } = await freezeArm(db, arm, armRules(arm, values.day));
      mkdirSync(ARMS_DIR, { recursive: true });
      writeFileSync(armPath(arm), armJson(file));
      writeFileSync(top20Path(arm), armJson(top20));
      console.log(`arm ${arm}: ${Object.keys(file.picks.engine).length} queries, catalogue ${file.catalogVersion} (${file.catalogChecksum}) -> eval/arms/${arm}.json, ${arm}.top20.json`);
    } else if (values.guard) {
      const arm = z.enum(ARMS).parse(values.guard);
      const committed = readArms().find((a) => a.arm === arm);
      if (!committed || !existsSync(top20Path(arm))) throw new Error(`eval/arms/${arm}.json or ${arm}.top20.json is missing`);
      const apart = values['checksum-apart'];
      const { lines, exitCode } = guardReport(arm, guardArm(committed, readFileSync(top20Path(arm), 'utf8'), await freezeArm(db, arm, committed), apart), apart);
      lines.forEach((l) => console.log(l));
      process.exitCode = exitCode;
    } else if (values.pool) {
      await writePool(db, values.out ?? fromRoot('data', 'plan-b', 'judge'), { append: values.append, rejudge: values.rejudge });
    } else if (values['kids-ages']) {
      await writeKidsAges(db, values.out ?? fromRoot('data', 'plan-b', 'judge'), values.ages);
    } else if (values['fresh-counts']) {
      console.log(formatFreshCounts(await freshCounts(await loadEvalCatalog(db), requiredDay(values.day))));
    } else if (values.untagged) {
      const catalog = await loadEvalCatalog(db);
      console.log(checkUntagged(await childLists(catalog, values.day && requiredDay(values.day)), catalog.byId));
    } else throw new Error('name one of --freeze, --guard, --pool, --kids-ages, --ingest, --score, --fresh-counts, --untagged');
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(main);
