/**
 * The pre-registered evaluation of arm G, a marked fresh film in second place: its query set, its
 * judge controls, the list of everything frozen before a pick, and the baseline G0. The contract is `.docs/plans/2026-12-24-arm-g-plan.md`.
 *
 *   npm run eval:arm-g -- --check-controls --dir <catalogue>          # builds both control lists, writes nothing
 *   npm run eval:arm-g -- --draw --day <YYYY-MM-DD> --dir <catalogue> # writes eval/golden/mood-new-queries.jsonl
 *   npm run eval:arm-g -- --controls --dir <catalogue>                # writes eval/arms/g-controls.json
 *
 *   npm run eval:arm-g -- --rule --day <YYYY-MM-DD> --backup <version>:<checksum> --dir <catalogue> # writes eval/arms/g-rule.json
 *   npm run eval:arm-g -- --freeze G0 --dir <catalogue>               # writes eval/arms/G0.json, after the commit of g-rule.json
 *   npm run eval:arm-g -- --guard G0 --dir <catalogue>                # frozen inputs unchanged, ranked items identical
 *
 * Everything here is frozen before any pick of arm G, so no command writes a file that exists:
 * there is no second draw.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { isMain, runCli } from '../cli.ts';
import { getEmbedder } from '../data/embed/model.ts';
import { openDb, type Db } from '../db/client.ts';
import { compareQids, seriesCapKey, tagged } from '../engine/filters.ts';
import { isFresh } from '../engine/fresh.ts';
import { MOOD_IDS, MOODS } from '../engine/moods.ts';
import { inputHash, recommend } from '../engine/recommend.ts';
import { round6 } from '../engine/score.ts';
import type { Candidate, CandidateSource, Company, RecommendInput, RecommendItem, Viewer } from '../engine/types.ts';
import { dot } from '../engine/vector.ts';
import { fromRoot } from '../paths.ts';
import { parseText, withReleaseBound, type ParseDeps } from '../server/parse-text.ts';
import { buildProfile } from '../server/profile.ts';
import { loadTextNames } from '../server/text-names.ts';
import {
  ARMS_DIR,
  BOOTSTRAP_ITERATIONS,
  cards,
  CONTROL_DRAW,
  COVERAGE_MIN,
  dayOf,
  drawControls,
  FRESH_MIN_CONTROLS,
  FRESH_MIN_LOWER_BOUND,
  FRESH_MIN_MOODS,
  FRESH_MIN_RELEVANCE,
  JUDGE_README,
  judgeFilm,
  loadSets,
  readPoolKeys,
  SEEDS as ARM_SEEDS,
  SETS,
  type PoolKeyRow,
  type SetLabels,
} from './arms.ts';
import { GOLDEN_DIR, loadGolden, parseQueries, type GoldenQuery, type GoldenSet } from './golden.ts';
import { shuffle } from './prng.ts';
import { loadEvalCatalog, type EvalCatalog } from './run.ts';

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

// ---------- requests ----------

/** Both arms ask for the five picks a screen shows. */
export const REQUEST_K = 5;
/** The age floors of the viewers without a history in the children block. */
export const CHILD_AGES = [9, 14, 17] as const;
/** The four query sets, in file order; `new` is the set of this plan. */
export const ARM_SETS = [...SETS, 'new'] as const;
export type ArmSet = (typeof ARM_SETS)[number];

export interface ArmRequest {
  id: string;
  /** The query set, or the children block. */
  block: ArmSet | 'children';
  input: RecommendInput;
}

/** The engine input of one golden query with five picks on `day`. Only the text of a `text` query is parsed. */
async function queryInput(query: GoldenQuery, catalog: EvalCatalog, deps: ParseDeps, day: string): Promise<RecommendInput> {
  const parsed = query.kind === 'text' ? withReleaseBound(await parseText(query.text, deps), day).request : {};
  const { love, dislike = [] } = query.profile === 'none' ? { love: [] } : query.profile;
  const reactions = [...love.map((filmId) => ({ filmId, kind: 'love' as const })), ...dislike.map((filmId) => ({ filmId, kind: 'dislike' as const }))];
  const vectors = new Map(reactions.flatMap(({ filmId }) => (catalog.byId.has(filmId) ? [[filmId, catalog.byId.get(filmId)!.embedding] as const] : [])));
  return { request: { ...query.request, ...parsed, k: REQUEST_K }, profile: buildProfile(reactions, vectors), catalogVersion: catalog.catalogVersion, today: day };
}

/** The 164 requests of both arms: the 116 queries in file order, then the 48 requests of the children block. */
export async function armRequests(catalog: EvalCatalog, deps: ParseDeps, day: string, added: readonly GoldenQuery[] = loadNewQueries()): Promise<ArmRequest[]> {
  const out: ArmRequest[] = [];
  for (const block of ARM_SETS) {
    const queries = block === 'new' ? added : loadGolden(GOLDEN_DIR, block).queries;
    for (const query of queries) out.push({ id: query.id, block, input: await queryInput(query, catalog, deps, day) });
  }
  const refYear = Number(day.slice(0, 4));
  const child = (name: string, company: Company, viewer?: Viewer) => {
    for (const { id: moodId } of MOODS) {
      const profile = { ...buildProfile([], new Map()), ...(viewer && { viewer }) };
      out.push({ id: `${name}-${moodId}`, block: 'children', input: { request: { moodId, company, k: REQUEST_K }, profile, catalogVersion: catalog.catalogVersion, today: day } });
    }
  };
  child('kids', 'kids');
  for (const age of CHILD_AGES) child(`age${age}`, 'solo', { birthYear: refYear - age - 1, refYear });
  return out;
}

const requestsOn = async (db: Db, catalog: EvalCatalog, day: string) => armRequests(catalog, { embedder: await getEmbedder(), names: await loadTextNames(db) }, day);

// ---------- frozen items ----------

export const RULE_FILE = resolve(ARMS_DIR, 'g-rule.json');
export const BASELINE_FILE = resolve(ARMS_DIR, 'G0.json');
const PLAN = '.docs/plans/2026-12-24-arm-g-plan.md';
/** The judge's exact revision and settings; not in git, only its hash is. */
export const JUDGE_FILE = 'data/arm-g-record/judge.json';

/** The seeds, limits and retry rules of the plan's "Verification Contract". */
export const CONTRACT = {
  seeds: { ...SEEDS, poolOrder: ARM_SEEDS.poolOrder, bootstrap: ARM_SEEDS.bootstrap },
  bootstrap: { iterations: BOOTSTRAP_ITERATIONS, bounds: [250, 9750], tolerance: 1e-9 },
  limits: {
    identical: { queries: 116, children: 48 },
    freshMoods: { min: FRESH_MIN_MOODS, of: MOODS.length, required: 'funny' },
    judgedShareMin: COVERAGE_MIN,
    controls: { min: FRESH_MIN_CONTROLS, of: 60 },
    newSetLowerBound: FRESH_MIN_LOWER_BOUND,
    mainSetLowerBound: FRESH_MIN_LOWER_BOUND,
    relevanceSetMean: FRESH_MIN_RELEVANCE,
  },
  judging: { partSize: 75, retriesPerPart: 1, rounds: 2, replyMinutes: 30 },
} as const;

/** What the judge gets around its rows, after `JUDGE_README`. */
export const JUDGE_WRAPPER = 'The content of part-<n>.jsonl follows. Reply with the content of part-<n>.out.jsonl only.';
/** What the choice of the judge leaves open. */
export const JUDGE_LIMIT =
  'Every tag in the catalogue, for the ranked films and for the fresh card alike, comes from the first tagger; the judge belongs to the line of the second tagger, which only rated samples and ages for checks and wrote no tag that picks a film, so the judge does not share the line of the tags in either arm, but it may share the line of the models that wrote the earlier labels, so agreement with the controls does not prove that it is right.';

/** The code both arms share: no later step of the plan may change it. */
export const SHARED_CODE = [
  ...['about', 'age', 'filters', 'fresh', 'mmr', 'moods', 'reasons', 'scale', 'score', 'vector', 'weights'].map((f) => `src/engine/${f}.ts`),
  ...['parse-text', 'text-names', 'search', 'theme-ids', 'profile'].map((f) => `src/server/${f}.ts`),
  ...['arms', 'fresh', 'golden', 'metrics', 'prng', 'run'].map((f) => `src/eval/${f}.ts`),
  'src/data/axes/zero-shot.ts',
  'src/data/embed/model.ts',
] as const;

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const commitId = z.string().regex(/^[0-9a-f]{40}$/);
const count = z.number().int().nonnegative();
const catalogueId = { catalogVersion: z.string(), catalogChecksum: z.string() };
const ruleSchema = z
  .object({
    day: z.iso.date(),
    plan: sha256,
    backup: z.object(catalogueId).strict(),
    catalogue: z.object({ ...catalogueId, films: count, fresh: count, added: count, freshWithViews: z.number().min(0).max(1) }).strict(),
    cohort: z.object({ films: count, sha256 }).strict(),
    centroids: z.object({ moods: count, sha256 }).strict(),
    cards: z.object({ films: count, sha256 }).strict(),
    /** The ordered request ids, each with its `inputHash`. */
    requests: z.array(z.tuple([z.string(), sha256])),
    files: z.record(z.string(), sha256),
    contract: z.unknown(),
    judge: z.object({ settings: sha256, prompt: z.string(), wrapper: z.string(), limit: z.string() }).strict(),
    source: z.object({ parent: commitId, files: z.record(z.string(), sha256) }).strict(),
  })
  .strict();
export type Rule = z.infer<typeof ruleSchema>;
export const readRule = (file: string = RULE_FILE): Rule => ruleSchema.parse(JSON.parse(readFileSync(file, 'utf8')));

const hash = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');
const hashRows = (rows: readonly unknown[]) => hash(rows.map((r) => JSON.stringify(r)).join('\n'));
/** The hash of a file, by its path from the repo root. */
const hashFile = (path: string) => hash(readFileSync(fromRoot(path)));
const hashFiles = (paths: readonly string[]) => Object.fromEntries(paths.map((p) => [p, hashFile(p)]));
const git = (...args: string[]) => execFileSync('git', args, { cwd: fromRoot(), encoding: 'utf8' }).trim();

type CatalogueFacts = Pick<Rule, 'catalogue' | 'cohort' | 'centroids' | 'cards' | 'requests'>;

/** Everything of the frozen list that is read from the refreshed catalogue. */
async function catalogueFacts(db: Db, catalog: EvalCatalog, day: string, requests: readonly ArmRequest[]): Promise<CatalogueFacts> {
  const { catalogVersion, catalogChecksum, source } = catalog;
  checkTagged(catalog.films);
  const films = [...catalog.films].sort((a, b) => compareQids(a.id, b.id));
  const stored = await db.execute<{ id: string; views: number | null; quality: number | null; added: boolean }>(
    sql`select id, views_30d as views, quality, coalesce(lane = 'fresh' and added_at = ${`${day}T00:00:00Z`}::timestamptz, false) as added from film`,
  );
  const figures = new Map(stored.rows.map((r) => [r.id, r]));
  const fresh = films.filter((c) => isFresh(c.releaseDate, day));
  const cohort = fresh.filter(tagged).map(({ id }) => [id, figures.get(id)!.views, figures.get(id)!.quality]);
  const centroids = await Promise.all([...MOOD_IDS].sort().map(async (id) => [id, Array.from((await source.moodCentroid(id)) ?? [])] as const));
  const empty = centroids.filter(([, v]) => v.length === 0).map(([id]) => id);
  if (empty.length) throw new Error(`no centroid for ${empty.join(', ')}`);
  const card = await cards(db, films.map((c) => c.id));
  return {
    catalogue: {
      catalogVersion,
      catalogChecksum,
      films: films.length,
      fresh: fresh.length,
      added: films.filter((c) => figures.get(c.id)!.added).length,
      freshWithViews: fresh.length ? fresh.filter((c) => figures.get(c.id)!.views != null).length / fresh.length : 0,
    },
    cohort: { films: cohort.length, sha256: hashRows(cohort) },
    centroids: { moods: centroids.length, sha256: hashRows(centroids) },
    cards: { films: films.length, sha256: hashRows(films.map(({ id }) => [id, judgeFilm(card.get(id)!)])) },
    requests: requests.map((r) => [r.id, inputHash(r.input)]),
  };
}

/** The paths in `eval/arms/` and `eval/golden/` that exist before `g-rule.json`. */
const evalFiles = () =>
  [ARMS_DIR, GOLDEN_DIR]
    .flatMap((dir) => readdirSync(dir).map((f) => resolve(dir, f)))
    .filter((f) => f !== RULE_FILE)
    .map((f) => relative(fromRoot(), f))
    .sort();

/** The list "Frozen before any pick" of the plan. It holds no result. */
async function buildRule(db: Db, day: string, backup: Rule['backup']): Promise<Rule> {
  const catalog = await loadEvalCatalog(db);
  return ruleSchema.parse({
    day,
    plan: hashFile(PLAN),
    backup,
    ...(await catalogueFacts(db, catalog, day, await requestsOn(db, catalog, day))),
    files: hashFiles(evalFiles()),
    contract: CONTRACT,
    judge: { settings: hashFile(JUDGE_FILE), prompt: JUDGE_README, wrapper: JUDGE_WRAPPER, limit: JUDGE_LIMIT },
    source: { parent: git('rev-parse', 'HEAD'), files: hashFiles(SHARED_CODE) },
  });
}

/** The names of the frozen items that are not as `rule` has them. */
export function frozenDifferences(rule: Rule, facts: CatalogueFacts, sha: (path: string) => string | null): string[] {
  const files = { [PLAN]: rule.plan, [JUDGE_FILE]: rule.judge.settings, ...rule.files, ...rule.source.files };
  const settled: Array<[string, unknown, unknown]> = [
    ...(Object.keys(facts) as Array<keyof CatalogueFacts>).map((k): [string, unknown, unknown] => [k, rule[k], facts[k]]),
    ['contract', rule.contract, CONTRACT],
    ['judge prompt', [rule.judge.prompt, rule.judge.wrapper, rule.judge.limit], [JUDGE_README, JUDGE_WRAPPER, JUDGE_LIMIT]],
  ];
  return [...settled.filter(([, frozen, now]) => JSON.stringify(frozen) !== JSON.stringify(now)).map(([name]) => name), ...Object.entries(files).flatMap(([path, h]) => (sha(path) === h ? [] : [path]))];
}

// ---------- baseline ----------

const itemsById = z.record(z.string(), z.array(z.custom<RecommendItem>((v) => typeof v === 'object' && v !== null && 'filmId' in v)));
const baselineSchema = z
  .object({
    arm: z.literal('G0'),
    day: z.iso.date(),
    /** The pre-registration commit and the hash of its `g-rule.json`. */
    preRegistration: z.object({ commit: commitId, rule: sha256 }).strict(),
    ...catalogueId,
    /** The ranked items of every request, whole. */
    queries: itemsById,
    children: itemsById,
  })
  .strict();
export type Baseline = z.infer<typeof baselineSchema>;
export type ArmItems = Pick<Baseline, 'queries' | 'children'>;
export const readBaseline = (file: string = BASELINE_FILE): Baseline => baselineSchema.parse(JSON.parse(readFileSync(file, 'utf8')));

const groupOf = ({ block }: Pick<ArmRequest, 'block'>) => (block === 'children' ? 'children' : 'queries');

/** The ranked items of every request, as JSON holds them. It never computes a fresh pick, not even to throw it away. */
export async function rankedItems(requests: readonly ArmRequest[], source: CandidateSource): Promise<ArmItems> {
  const out: ArmItems = { queries: {}, children: {} };
  for (const r of requests) out[groupOf(r)][r.id] = (await recommend(r.input, { source, freshPick: false })).items;
  return JSON.parse(JSON.stringify(out)) as ArmItems;
}

/** How many requests have the same whole items as the baseline, by set, and the ids that differ. */
export function compareItems(frozen: ArmItems, now: ArmItems, requests: ReadonlyArray<Pick<ArmRequest, 'id' | 'block'>>): { lines: string[]; ok: boolean } {
  const differ = new Set(
    requests.filter((r) => frozen[groupOf(r)][r.id] === undefined || JSON.stringify(frozen[groupOf(r)][r.id]) !== JSON.stringify(now[groupOf(r)][r.id])).map((r) => r.id),
  );
  const tally = (blocks: readonly ArmRequest['block'][]) => {
    const rows = requests.filter((r) => blocks.includes(r.block));
    return `${rows.filter((r) => !differ.has(r.id)).length} of ${rows.length}`;
  };
  const extra = Object.keys(frozen.queries).length + Object.keys(frozen.children).length - requests.length;
  return {
    lines: [
      `guard G0: identical items for ${tally(ARM_SETS)} queries (${ARM_SETS.map((set) => `${set} ${tally([set])}`).join(', ')})`,
      `guard G0: identical items for ${tally(['children'])} requests of the children block`,
      ...(differ.size ? [`guard G0: different: ${[...differ].join(', ')}`] : []),
      ...(extra ? [`guard G0: the baseline holds ${extra} more requests than are frozen`] : []),
    ],
    ok: differ.size === 0 && extra === 0,
  };
}

/** The commit that holds `g-rule.json` as it stands now. */
function preRegistration(): Baseline['preRegistration'] {
  if (git('status', '--porcelain', '--', RULE_FILE)) throw new Error('g-rule.json is not committed; the baseline comes after the pre-registration commit');
  return { commit: git('log', '-1', '--format=%H', '--', RULE_FILE), rule: hash(readFileSync(RULE_FILE)) };
}

/** The items of the engine as it is now, on the frozen inputs only: a frozen item that differs stops the run. */
async function itemsOnFrozenInputs(db: Db): Promise<Omit<Baseline, 'arm'> & { requests: ArmRequest[] }> {
  const rule = readRule();
  const catalog = await loadEvalCatalog(db);
  const requests = await requestsOn(db, catalog, rule.day);
  const facts = await catalogueFacts(db, catalog, rule.day, requests);
  const differ = frozenDifferences(rule, facts, (path) => (existsSync(fromRoot(path)) ? hashFile(path) : null));
  if (differ.length) throw new Error(`not as frozen before the picks: ${differ.join(', ')}`);
  const { catalogVersion, catalogChecksum } = catalog;
  return { day: rule.day, preRegistration: preRegistration(), catalogVersion, catalogChecksum, ...(await rankedItems(requests, catalog.source)), requests };
}

// ---------- command line ----------

function writeOnce(file: string, value: unknown): void {
  if (existsSync(file)) throw new Error(`${file} exists; it is frozen and never written again`);
  writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value, null, 1) + '\n');
}

const USAGE = `usage: arm-g --dir <catalogue> with one of
  --check-controls | --controls
  --draw --day <YYYY-MM-DD>
  --rule --day <YYYY-MM-DD> --backup <version>:<checksum>
  --freeze G0 | --guard G0`;

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      dir: { type: 'string' },
      day: { type: 'string' },
      backup: { type: 'string' },
      draw: { type: 'boolean' },
      controls: { type: 'boolean' },
      'check-controls': { type: 'boolean' },
      rule: { type: 'boolean' },
      freeze: { type: 'string' },
      guard: { type: 'string' },
    },
  });
  const day = dayOf(values.day);
  const arm = values.freeze ?? values.guard;
  const steps = [values.draw, values.controls, values['check-controls'], values.rule, values.freeze, values.guard].filter(Boolean).length;
  if (!values.dir || steps !== 1 || (arm && arm !== 'G0')) throw new Error(USAGE);
  if ((values.draw || values.rule) && !day) throw new Error(`--day <YYYY-MM-DD> is the day of the refresh\n${USAGE}`);
  const { db, close } = await openDb(`pglite:${values.dir}`);
  try {
    if (values.draw) {
      writeOnce(NEW_QUERIES_FILE, queriesText(await draw(db, day!)));
      console.log(`draw: ${loadNewQueries().length} queries -> ${NEW_QUERIES_FILE}`);
    } else if (values.rule) {
      const [catalogVersion, catalogChecksum] = (values.backup ?? '').split(':');
      if (!catalogVersion || !catalogChecksum) throw new Error(USAGE);
      writeOnce(RULE_FILE, await buildRule(db, day!, { catalogVersion, catalogChecksum }));
      const { catalogue, cohort, requests } = readRule();
      console.log(`rule: ${requests.length} requests, ${cohort.films} films in the cohort, catalogue ${catalogue.catalogVersion} (${catalogue.catalogChecksum}) -> ${RULE_FILE}`);
    } else if (arm) {
      const { requests, ...now } = await itemsOnFrozenInputs(db);
      if (values.freeze) {
        writeOnce(BASELINE_FILE, { arm, ...now });
        console.log(`freeze G0: ${Object.keys(now.queries).length} queries and ${Object.keys(now.children).length} requests of the children block -> ${BASELINE_FILE}`);
        return;
      }
      const frozen = readBaseline();
      // By hash and not by commit: a rebase renames the commit.
      if (frozen.preRegistration.rule !== now.preRegistration.rule) throw new Error('the baseline belongs to another g-rule.json');
      const { lines, ok } = compareItems(frozen, now, requests);
      console.log(lines.join('\n'));
      if (!ok) process.exitCode = 1;
    } else {
      const controls = await controlsOn(db);
      if (values.controls) writeOnce(CONTROLS_FILE, controls);
      const { catalogVersion, catalogChecksum } = await loadEvalCatalog(db);
      console.log(`controls: ${controls.first.length} and ${controls.second.length} different pairs, every film has a card; catalogue ${catalogVersion} (${catalogChecksum})`);
    }
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(main);
