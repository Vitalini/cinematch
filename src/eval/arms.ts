/**
 * The pre-registered evaluation of the catalogue work: frozen arms, one pooled blind judging and
 * one score over every arm. An arm is the top 5 of all 92 golden queries (main, relevance, mood),
 * the main-set baselines and the With-kids top 10 of the 12 bare moods, on one catalogue and one
 * commit.
 *
 *   npx tsx src/eval/arms.ts --freeze A --dir data/plan-b/arm-a     # writes eval/arms/A.json and A.top20.json
 *   npx tsx src/eval/arms.ts --guard B --dir data/plan-b/cat-b      # freezes again and compares both files
 *   npx tsx src/eval/arms.ts --pool --dir <catalogue> --out data/plan-b/judge
 *   npx tsx src/eval/arms.ts --pool --append --dir <catalogue> --out data/plan-b/judge/round-2   # next round, key eval/arms/pool-key-2.json
 *   npx tsx src/eval/arms.ts --kids-ages --dir <catalogue> --out data/plan-b/judge
 *   npx tsx src/eval/arms.ts --kids-ages --dir <catalogue> --out data/plan-b/judge --ages data/plan-b/judge/ages.out.txt   # ages-2.txt
 *   npx tsx src/eval/arms.ts --ingest data/plan-b/judge/part-1.out.jsonl data/plan-b/judge/part-2.out.jsonl
 *   npx tsx src/eval/arms.ts --score [--judge-dir data/plan-b/judge] [--dir <catalogue> --ages <file> [--ages <file> ...]]
 *
 * An arm file holds no commit hash and no time, so freezing again on the same catalogue and the
 * same ranking code writes the same bytes. The guard compares the picks section byte for byte
 * (blocking) and the top-20 file with scores. The judge files never name an arm or a control.
 * Labels are appended; no existing row changes. A later judging round writes its own key file and
 * leaves the earlier keys as they are; the controls of the first round stay the binding agreement.
 */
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
import { fromRoot } from '../paths.ts';
import { buildProfile } from '../server/profile.ts';
import { GOLDEN_DIR, GOLDEN_SETS, LABELS_FILE, indexLabels, labelSchema, loadGolden, parseJsonl, type GoldenLabel, type GoldenSet, type LabelIndex } from './golden.ts';
import { bootstrap, mean } from './metrics.ts';
import { shuffle } from './prng.ts';
import { loadEvalCatalog, openGoldenRun, runSystems, type EvalCatalog } from './run.ts';

export const ARMS_DIR = fromRoot('eval', 'arms');
export const ARMS = ['A', 'B', 'C', 'D'] as const;
export type Arm = (typeof ARMS)[number];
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
/** The highest known rating age and the highest second-tagger age a With-kids pick of arm D may have. */
export const KIDS_MAX_RATING_AGE = 8;
export const KIDS_MAX_SECOND_AGE = 9;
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
 * top 10; and the guard file with the top 20 and scores of the same queries and moods.
 */
export async function freezeArm(db: Db, arm: Arm, catalog?: EvalCatalog): Promise<{ file: ArmFile; top20: ArmTop20 }> {
  const cat = catalog ?? (await loadEvalCatalog(db));
  const picks: ArmPicks = { engine: {}, baselines: { popular: {}, genre: {} }, kids: {} };
  const top20: ArmTop20 = { arm, catalogVersion: cat.catalogVersion, catalogChecksum: cat.catalogChecksum, engine: {}, kids: {} };
  for (const set of SETS) {
    const run = await openGoldenRun(db, set, cat);
    const rankings = await runSystems(run.prepared, cat);
    Object.assign(picks.engine, topOf(rankings.engine));
    if (set === 'main') picks.baselines = { popular: topOf(rankings.popular), genre: topOf(rankings.genre) };
    for (const p of run.prepared) {
      const result = await recommend({ ...p.input, request: { ...p.input.request, k: GUARD_TOP } }, { source: cat.source });
      top20.engine[p.query.id] = scored(result.items);
    }
  }
  const profile = buildProfile([], new Map());
  for (const moodId of MOOD_IDS) {
    const request = { moodId, company: 'kids' as const };
    const result = await recommend({ request: { ...request, k: KIDS_TOP }, profile, catalogVersion: cat.catalogVersion }, { source: cat.source });
    picks.kids[moodId] = result.items.map((i) => i.filmId);
    top20.kids[moodId] = scored((await recommend({ request: { ...request, k: GUARD_TOP }, profile, catalogVersion: cat.catalogVersion }, { source: cat.source })).items);
  }
  return { file: { arm, catalogVersion: cat.catalogVersion, catalogChecksum: cat.catalogChecksum, picks }, top20 };
}

export interface GuardResult {
  picks: boolean;
  /** Queries and moods whose picks differ. */
  differ: string[];
  top20: boolean;
  checksum: boolean;
}

/** Compares a fresh freeze with the committed files: the picks section byte for byte, then the top-20 file. */
export function guardArm(committed: ArmFile, committedTop20: string, fresh: { file: ArmFile; top20: ArmTop20 }): GuardResult {
  const a = committed.picks;
  const b = fresh.file.picks;
  const changed = (x: Record<string, string[]>, y: Record<string, string[]>, prefix = '') =>
    Object.keys({ ...x, ...y })
      .filter((q) => JSON.stringify(x[q]) !== JSON.stringify(y[q]))
      .map((q) => prefix + q);
  const differ = [...changed(a.engine, b.engine), ...changed(a.baselines.popular, b.baselines.popular, 'popular '), ...changed(a.baselines.genre, b.baselines.genre, 'genre '), ...changed(a.kids, b.kids, 'kids ')];
  return { picks: picksJson(committed) === picksJson(fresh.file), differ, top20: committedTop20 === armJson(fresh.top20), checksum: committed.catalogChecksum === fresh.file.catalogChecksum };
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

/** The With-kids picks of arm D mixed with `others` other catalogue films, in one shuffled order, with no hint of origin. */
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

/**
 * Writes `ages.txt`, or with the outputs of earlier ages files (`known`) the next file
 * `ages-<n>.txt` for the With-kids picks that have no second-tagger age yet.
 */
async function writeKidsAges(db: Db, out: string, known: readonly string[]): Promise<void> {
  const d = readArms().find((a) => a.arm === 'D');
  if (!d) throw new Error('eval/arms/D.json is missing; freeze arm D first');
  const picks = Object.values(d.picks.kids).flat();
  const all = (await db.execute<{ id: string }>(sql`select id from film`)).rows.map((r) => r.id);
  const ids = known.length ? nextAgesIds(picks, all, readAges(known)) : kidsAgesIds(picks, all);
  if (ids.length === 0) {
    console.log(`kids ages: every With-kids pick of arm D has a second-tagger age in ${known.join(', ')}; nothing written`);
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
  console.log(`kids ages: ${ids.length} films (${asked} With-kids picks of arm D, ${ids.length - asked} other films) -> ${file}`);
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

/** With-kids picks of arm D with a known rating above PG or a second-tagger age above 9. */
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

/**
 * The blocking gate lines of the plan's KTD9. Void: a coverage below 0.95 in any arm and set, or
 * the judge agreeing with fewer than 80% of the controls. Fail: a blocking threshold on arm D
 * against arm A, or a With-kids pick of arm D above the kids limits.
 */
export function gateLines({ scores, controls, kids }: GateInput): { lines: string[]; verdict: 'pass' | 'fail' | 'void' } {
  const lines: string[] = [];
  let isVoid = false;
  let failed = false;
  const line = (ok: boolean, text: string, kind: 'void' | 'fail') => {
    lines.push(`${text}: ${ok ? 'OK' : kind.toUpperCase()}`);
    if (!ok && kind === 'void') isVoid = true;
    if (!ok && kind === 'fail') failed = true;
  };
  const low = scores.flatMap((s) =>
    SETS.flatMap((set) =>
      (['engine', 'popular', 'genre'] as const).flatMap((sys) => {
        const c = s.sets[set][sys]?.coverage;
        return c != null && c < COVERAGE_MIN ? [`${s.arm} ${set} ${sys} ${f3(c)}`] : [];
      }),
    ),
  );
  line(low.length === 0, `coverage >= ${COVERAGE_MIN} in every arm and set${low.length ? ` (${low.join('; ')})` : ''}`, 'void');
  if (!controls || controls.total === 0) {
    lines.push('controls: not judged yet: VOID');
    isVoid = true;
  } else line(controls.agree / controls.total >= CONTROL_AGREEMENT_MIN, `controls ${controls.agree}/${controls.total} agree (>= ${CONTROL_AGREEMENT_MIN})`, 'void');

  const a = scores.find((s) => s.arm === 'A');
  const d = scores.find((s) => s.arm === 'D');
  if (!a || !d) {
    lines.push(`arms A and D: ${!a ? 'A' : 'D'} not frozen yet: FAIL`);
    return { lines, verdict: isVoid ? 'void' : 'fail' };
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
  line(moodGain >= MOOD_MIN_GAIN - 1e-9 && better > worse, `mood P@5 D - A ${moodGain >= 0 ? '+' : ''}${f3(moodGain)} >= +${MOOD_MIN_GAIN}, improved ${better} > worsened ${worse}`, 'fail');
  line(p(d, 'relevance') >= p(a, 'relevance') - RELEVANCE_MAX_DROP, `relevance P@5 D ${f3(p(d, 'relevance'))} >= A ${f3(p(a, 'relevance'))} - ${RELEVANCE_MAX_DROP}`, 'fail');
  if (kids == null) {
    lines.push('kids: not checked (needs --dir and --ages): FAIL');
    failed = true;
  } else line(kids.length === 0, `kids: ${kids.length} With-kids picks of arm D above the limits${kids.length ? ` (${kids.slice(0, 10).join('; ')})` : ''}`, 'fail');
  return { lines, verdict: isVoid ? 'void' : failed ? 'fail' : 'pass' };
}

export function formatScores(scores: readonly ArmScore[], title: string): string[] {
  const out = [title, 'arm  set        engine P@5  coverage  popular  genre'];
  for (const s of scores) {
    for (const set of SETS) {
      const r = s.sets[set];
      out.push(`${s.arm}    ${set.padEnd(10)} ${f3(r.engine.p5)}       ${f3(r.engine.coverage)}     ${r.popular ? f3(r.popular.p5) : '  -  '}    ${r.genre ? f3(r.genre.p5) : '  -'}`);
    }
  }
  return out;
}

async function score(opts: { judgeDir?: string; dir?: string; ages: readonly string[] }): Promise<void> {
  const arms = readArms();
  if (arms.length === 0) throw new Error('no arm file in eval/arms');
  const sets = loadSets();
  const key = readPoolKeys().flat();
  const pooled = arms.map((a) => scoreArm(a, sets));
  console.log(formatScores(pooled, key.length ? 'pooled labels' : 'labels (nothing pooled yet)').join('\n'));
  if (key.length) console.log(['', ...formatScores(arms.map((a) => scoreArm(a, withoutPooled(sets, key))), 'old labels (report only)')].join('\n'));
  const a = pooled.find((s) => s.arm === 'A');
  const d = pooled.find((s) => s.arm === 'D');
  if (a && d) {
    for (const set of SETS) {
      const b = pairedBootstrap(a.sets[set].engine.perQuery, d.sets[set].engine.perQuery);
      console.log(`bootstrap ${set}: D - A ${f3(b.mean)} [${f3(b.lo)}, ${f3(b.hi)}]`);
    }
  }
  // The outputs directly in the judge folder: a later round's controls in a subfolder never count here.
  let controls: { agree: number; total: number } | undefined;
  if (opts.judgeDir) {
    const files = readdirSync(opts.judgeDir).filter((f) => /^part-\d+\.out\.jsonl$/.test(f)).map((f) => resolve(opts.judgeDir!, f));
    controls = controlAgreement(key, readJudged(files));
  }
  let kids: string[] | undefined;
  if (d && opts.dir && opts.ages.length) {
    const armD = arms.find((x) => x.arm === 'D')!;
    const { db, close } = await openDb(`pglite:${opts.dir}`);
    try {
      const ids = [...new Set(Object.values(armD.picks.kids).flat())];
      const res = await db.execute<{ id: string; min_age: number | null }>(sql`select id, min_age from film where id = any(${`{${ids.join(',')}}`}::text[])`);
      kids = kidsViolations(armD.picks.kids, new Map(res.rows.map((r) => [r.id, r.min_age])), readAges(opts.ages));
    } finally {
      await close();
    }
  }
  const gate = gateLines({ scores: pooled, controls, kids });
  console.log(['', ...gate.lines, `gate: ${gate.verdict.toUpperCase()}`].join('\n'));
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
      ages: { type: 'string', multiple: true, default: [] },
    },
  });
  if (values.ingest) return ingest(positionals);
  if (values.score) return score({ judgeDir: values['judge-dir'], dir: values.dir, ages: values.ages });
  if (!values.dir) throw new Error('usage: arms --freeze <A|B|C|D> --dir <catalogue> | --guard <A|B|C|D> --dir <catalogue> | --pool --dir <catalogue> --out <folder> | --kids-ages --dir <catalogue> --out <folder> | --ingest <files> | --score');
  const { db, close } = await openDb(`pglite:${values.dir}`);
  try {
    if (values.freeze) {
      const arm = z.enum(ARMS).parse(values.freeze);
      const { file, top20 } = await freezeArm(db, arm);
      mkdirSync(ARMS_DIR, { recursive: true });
      writeFileSync(armPath(arm), armJson(file));
      writeFileSync(top20Path(arm), armJson(top20));
      console.log(`arm ${arm}: ${Object.keys(file.picks.engine).length} queries, catalogue ${file.catalogVersion} (${file.catalogChecksum}) -> eval/arms/${arm}.json, ${arm}.top20.json`);
    } else if (values.guard) {
      const arm = z.enum(ARMS).parse(values.guard);
      const committed = readArms().find((a) => a.arm === arm);
      if (!committed || !existsSync(top20Path(arm))) throw new Error(`eval/arms/${arm}.json or ${arm}.top20.json is missing`);
      const r = guardArm(committed, readFileSync(top20Path(arm), 'utf8'), await freezeArm(db, arm));
      console.log(`guard ${arm} picks: ${r.picks ? 'identical' : `DIFFERENT (${r.differ.join(', ')})`}`);
      console.log(`guard ${arm} top 20 with scores: ${r.top20 ? 'identical' : 'DIFFERENT'}`);
      console.log(`guard ${arm} catalogue checksum: ${r.checksum ? 'same' : 'different'}`);
      if (!r.picks || !r.top20) process.exitCode = 1;
    } else if (values.pool) {
      await writePool(db, values.out ?? fromRoot('data', 'plan-b', 'judge'), { append: values.append, rejudge: values.rejudge });
    } else if (values['kids-ages']) {
      await writeKidsAges(db, values.out ?? fromRoot('data', 'plan-b', 'judge'), values.ages);
    } else throw new Error('name one of --freeze, --guard, --pool, --kids-ages, --ingest, --score');
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(main);
