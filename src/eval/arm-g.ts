/**
 * The pre-registered evaluation of arm G, a marked fresh film in second place: its query set, its
 * judge controls, the list of everything frozen before a pick, the baseline G0, and the score of the
 * frozen picks. The contract is `.docs/plans/2026-12-24-arm-g-plan.md`.
 *
 * Arm G failed and its rule is not in the engine. Its picks, pool key, labels and result are a
 * record: they can be scored again, and no run can write them again. The code that wrote them is in
 * the history of this file, at the commit that added `eval/arms/g-lock.json`.
 *
 *   npm run eval:arm-g -- --check-controls --dir <catalogue>          # builds both control lists, writes nothing
 *   npm run eval:arm-g -- --draw --day <YYYY-MM-DD> --dir <catalogue> # writes eval/golden/mood-new-queries.jsonl
 *   npm run eval:arm-g -- --controls --dir <catalogue>                # writes eval/arms/g-controls.json
 *
 *   npm run eval:arm-g -- --rule --day <YYYY-MM-DD> --backup <version>:<checksum> --dir <catalogue> # writes eval/arms/g-rule.json
 *   npm run eval:arm-g -- --freeze G0 --dir <catalogue>               # writes eval/arms/G0.json, after the commit of g-rule.json
 *   npm run eval:arm-g -- --guard G0 --dir <catalogue>                # frozen inputs unchanged, ranked items identical
 *
 *   npm run eval:arm-g -- --score                                     # scores the record again and compares it with eval/arms/g-result.json
 *
 * No command writes a frozen file that exists: there is no second draw or freeze.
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
import { buildProfile } from '../server/build-profile.ts';
import { parseText, withReleaseBound, type ParseDeps } from '../server/parse-text.ts';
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
  judgedSchema,
  judgeFilm,
  loadSets,
  pairedBootstrap,
  readPoolKeys,
  SEEDS as ARM_SEEDS,
  SETS,
  type PoolKeyRow,
  type SetLabels,
} from './arms.ts';
import { GOLDEN_DIR, loadGolden, parseJsonl, parseQueries, type GoldenQuery, type GoldenSet } from './golden.ts';
import { mean } from './metrics.ts';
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

const rankedList = z.array(z.custom<RecommendItem>((v) => typeof v === 'object' && v !== null && 'filmId' in v));
const itemsById = z.record(z.string(), rankedList);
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

/** The ranked items of every request, as JSON holds them. */
export async function rankedItems(requests: readonly ArmRequest[], source: CandidateSource): Promise<ArmItems> {
  const out: ArmItems = { queries: {}, children: {} };
  for (const r of requests) out[groupOf(r)][r.id] = (await recommend(r.input, { source })).items;
  return JSON.parse(JSON.stringify(out)) as ArmItems;
}

type ByRequest = Record<'queries' | 'children', Record<string, unknown>>;

/** How many requests have the same whole items (or entries) as the frozen file, by set, and the ids that differ. `what` starts each line. */
export function compareItems(frozen: ByRequest, now: ByRequest, requests: ReadonlyArray<Pick<ArmRequest, 'id' | 'block'>>, what = 'guard G0: identical items'): { lines: string[]; ok: boolean } {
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
      `${what} for ${tally(ARM_SETS)} queries (${ARM_SETS.map((set) => `${set} ${tally([set])}`).join(', ')})`,
      `${what} for ${tally(['children'])} requests of the children block`,
      ...(differ.size ? [`different: ${[...differ].join(', ')}`] : []),
      ...(extra ? [`the frozen file holds ${extra} more requests than are frozen`] : []),
    ],
    ok: differ.size === 0 && extra === 0,
  };
}

/** The commit that holds a file as it stands now. */
function committed(file: string): string {
  const path = relative(fromRoot(), file);
  if (!existsSync(file)) throw new Error(`${path} does not exist yet`);
  if (git('status', '--porcelain', '--', file)) throw new Error(`${path} is not committed as it stands`);
  return git('log', '-1', '--format=%H', '--', file);
}

const preRegistration = (): Baseline['preRegistration'] => ({ commit: committed(RULE_FILE), rule: hash(readFileSync(RULE_FILE)) });

/** The frozen facts and requests, read again from the catalogue. */
async function frozenInputs(db: Db) {
  const rule = readRule();
  const catalog = await loadEvalCatalog(db);
  const requests = await requestsOn(db, catalog, rule.day);
  return { rule, catalog, requests, facts: await catalogueFacts(db, catalog, rule.day, requests) };
}

const workingSha = (path: string) => (existsSync(fromRoot(path)) ? hashFile(path) : null);
function stopOnDifference(rule: Rule, facts: CatalogueFacts): void {
  const differ = frozenDifferences(rule, facts, workingSha);
  if (differ.length) throw new Error(`not as frozen before the picks: ${differ.join(', ')}`);
}

/** The items of the engine as it is now, on the frozen inputs only: a frozen item that differs stops the run. */
async function itemsOnFrozenInputs(db: Db): Promise<Omit<Baseline, 'arm'> & { requests: ArmRequest[] }> {
  const { rule, catalog, requests, facts } = await frozenInputs(db);
  stopOnDifference(rule, facts);
  const { catalogVersion, catalogChecksum } = catalog;
  return { day: rule.day, preRegistration: preRegistration(), catalogVersion, catalogChecksum, ...(await rankedItems(requests, catalog.source)), requests };
}

// ---------- arm G: its picks ----------

export const ARM_FILE = resolve(ARMS_DIR, 'G.json');
export const JUDGED_LABELS_FILE = resolve(ARMS_DIR, 'g-labels.jsonl');
export const RESULT_FILE = resolve(ARMS_DIR, 'g-result.json');
export const poolKeyFile = (round: number) => resolve(ARMS_DIR, `g-pool-key-${round}.json`);

const REASONS = ['no-date', 'no-mood', 'seed', 'person', 'topic', 'years', 'kids', 'minor', 'eras', 'short-list', 'covered', 'no-film'] as const;
/** The three terms of a score that a fresh pick is explained by, each with its weight. */
const scoreParts = z.object({ filmId: z.string(), score: z.number(), mood: z.number(), quality: z.number(), popularity: z.number() }).strict();
/** Fresh films left at the floor of the best 30 and of the best 90. */
const left = z.tuple([count, count]);
const entryBase = { id: z.string(), items: rankedList };
const entrySchema = z.union([
  z.object({ ...entryBase, freshPick: z.object({ filmId: z.string(), setSize: z.union([z.literal(30), z.literal(90)]) }).strict(), left, winner: scoreParts, runnerUp: scoreParts.nullable() }).strict(),
  z.object({ ...entryBase, reason: z.enum(REASONS), left: left.optional() }).strict(),
]);
/** One request of arm G. */
export type ArmEntry = z.infer<typeof entrySchema>;
const armSchema = z
  .object({
    arm: z.literal('G'),
    day: z.iso.date(),
    lockCommit: commitId,
    ...catalogueId,
    /** Lists and not maps, so a doubled id shows. */
    queries: z.array(entrySchema),
    children: z.array(entrySchema),
    /** The stored release date and the tag state of every displayed film. */
    films: z.record(z.string(), z.object({ releaseDate: z.iso.date().nullable(), tagged: z.boolean() }).strict()),
  })
  .strict();
export type Arm = z.infer<typeof armSchema>;
export const readArm = (file: string = ARM_FILE): Arm => armSchema.parse(JSON.parse(readFileSync(file, 'utf8')));

const cardOf = (entry: ArmEntry) => ('freshPick' in entry ? entry.freshPick : null);
const rankedIds = (items: readonly RecommendItem[]) => items.map((i) => i.filmId);
/** The cards of arm G in the order of the screen: the fresh card at place two, then the other ranked picks. */
export function displayed(entry: ArmEntry): string[] {
  const card = cardOf(entry);
  const [first, ...rest] = rankedIds(entry.items);
  return card && first ? [first, card.filmId, ...rest] : rankedIds(entry.items);
}

/** Stops on a missing, unknown or doubled id, before a map hides it. */
export function checkIds(what: string, expected: readonly string[], got: readonly string[]): void {
  const doubled = got.filter((id, i) => got.indexOf(id) !== i);
  const problems = [
    ['missing', expected.filter((id) => !got.includes(id))],
    ['unknown', got.filter((id) => !expected.includes(id))],
    ['doubled', doubled],
  ] as const;
  const bad = problems.filter(([, ids]) => ids.length).map(([name, ids]) => `${name} ${ids.join(', ')}`);
  if (bad.length) throw new Error(`${what}: ${bad.join('; ')}`);
}

// ---------- gates and the record ----------

const GATES = ['6', '7', '8a', '9', '1', '2', '3', '4', '5', '8b'] as const;
export type GateId = (typeof GATES)[number];
const gateSchema = z.object({ met: z.boolean(), value: z.unknown() }).strict();
export type Gate = z.infer<typeof gateSchema>;
const gateState = z.union([z.literal('not run'), gateSchema]);
type GateState = z.infer<typeof gateState>;
const allGates = z.record(z.enum(GATES), gateState);
const { limits: LIMITS, bootstrap: BOOTSTRAP } = CONTRACT;
/** The limits are inclusive, before any rounding. */
const reaches = (value: number, limit: number) => value >= limit - BOOTSTRAP.tolerance;
const withGates = (known: Partial<Record<GateId, GateState>>) => Object.fromEntries(GATES.map((g) => [g, known[g] ?? 'not run'])) as Record<GateId, GateState>;

const attemptSchema = z
  .object({ round: count, part: count, attempt: count, input: sha256, reply: z.union([sha256, z.literal('no reply')]), status: z.enum(['valid', 'invalid']) })
  .strict();
/** Gates 1 and 2 of a round that ended. */
const roundSchema = z.object({ round: count, gates: z.object({ '1': gateState, '2': gateState }).strict() }).strict();
const judgedSoFar = { attempts: z.array(attemptSchema), rounds: z.array(roundSchema) };
/** The verdict form of the record: the round was complete, and arm G has no other one. */
const resultSchema = z
  .object({ stage: z.literal('verdict'), verdict: z.enum(['pass', 'fail']), gates: allGates, ...judgedSoFar, reported: z.record(z.string(), z.unknown()), notMeasured: z.array(z.string()) })
  .strict();
export type Result = z.infer<typeof resultSchema>;
export const readResult = (): Result => resultSchema.parse(JSON.parse(readFileSync(RESULT_FILE, 'utf8')));

const gateLines = (gates: Record<GateId, GateState>) =>
  GATES.map((g) => {
    const state = gates[g];
    return `gate ${g}: ${state === 'not run' ? state : `${state.met ? 'met' : 'missed'} ${JSON.stringify(state.value)}`}`;
  });

type BareMood = { id: string; moodId: string };
const bareMoods = (queries: readonly GoldenQuery[]): BareMood[] => queries.filter((q) => q.profile === 'none').map((q) => ({ id: q.id, moodId: q.request.moodId! }));

/** The films of `ids` that are fresh by the dates frozen in arm G. A film without an entry there stops the run. */
function freshAmong(ids: readonly string[], { films, day }: Pick<Arm, 'films' | 'day'>): string[] {
  return ids.filter((id) => {
    const film = films[id];
    if (!film) throw new Error(`G.json holds no release date for the displayed film ${id}`);
    return isFresh(film.releaseDate, day);
  });
}

/** The bare moods with a fresh film among the first two cards that `counts`, against the limit of 10 of 12 with "funny". */
export function freshMoodsGate(arm: Pick<Arm, 'queries' | 'films' | 'day'>, queries: readonly GoldenQuery[], counts: (query: GoldenQuery, film: string) => boolean = () => true): Gate {
  const bare = bareMoods(queries);
  const met = queries.filter((q) => {
    if (q.profile !== 'none') return false;
    const entry = arm.queries.find((e) => e.id === q.id);
    if (!entry) throw new Error(`G.json has no query ${q.id}`);
    return freshAmong(displayed(entry).slice(0, 2), arm).some((film) => counts(q, film));
  });
  const { min, of, required } = LIMITS.freshMoods;
  if (bare.length !== of) throw new Error(`expected ${of} bare moods, found ${bare.length}`);
  return { met: met.length >= min && met.some((q) => q.request.moodId === required), value: { moods: met.length, of, [required]: met.some((q) => q.request.moodId === required), missed: bare.filter((b) => !met.some((q) => q.id === b.id)).map((b) => b.id) } };
}

// ---------- the pool ----------

export type QuerySets = Record<ArmSet, readonly GoldenQuery[]>;
export const loadQuerySets = (): QuerySets => ({ ...(Object.fromEntries(SETS.map((set) => [set, loadGolden(GOLDEN_DIR, set).queries])) as Record<GoldenSet, GoldenQuery[]>), new: loadNewQueries() });
/** The sets the judge labels. The old mood set is a development set: only its number of cards is reported. */
export const JUDGED_SETS = ['main', 'relevance', 'new'] as const;
type JudgedSet = (typeof JUDGED_SETS)[number];
const ARM_NAMES = ['G0', 'G'] as const;

/** One query with the cards of both arms. */
interface Shown {
  set: JudgedSet;
  query: GoldenQuery;
  cards: Record<(typeof ARM_NAMES)[number], string[]>;
  entry: ArmEntry;
}

/** Every query of the judged sets, in file order, after the check of the ids of both arms. */
function shownQueries(sets: QuerySets, g0: ArmItems['queries'], g: Pick<Arm, 'queries'>): Shown[] {
  const ids = ARM_SETS.flatMap((set) => sets[set].map((q) => q.id));
  checkIds('the queries of G0', ids, Object.keys(g0));
  checkIds('the queries of G', ids, g.queries.map((e) => e.id));
  const entries = new Map(g.queries.map((e) => [e.id, e]));
  return JUDGED_SETS.flatMap((set) => sets[set].map((query) => ({ set, query, entry: entries.get(query.id)!, cards: { G0: rankedIds(g0[query.id]!), G: displayed(entries.get(query.id)!) } })));
}
/** The new queries, and the older ones that get a card: without one both arms show the same films. */
const isPooled = ({ set, entry }: Shown) => set === 'new' || cardOf(entry) != null;

const placeSchema = z.object({ arm: z.enum(ARM_NAMES), set: z.enum(JUDGED_SETS), query_id: z.string(), place: count }).strict();
const poolRowSchema = z
  .object({
    k: z.string(),
    request: z.string(),
    film_id: z.string(),
    /** Every place where the pair is displayed; none for a control that no arm shows. */
    places: z.array(placeSchema),
    control: z.object({ set: z.enum(SETS), query_id: z.string(), expected: z.enum(['fit', 'miss']) }).strict().optional(),
  })
  .strict();
export type PoolRow = z.infer<typeof poolRowSchema>;

/** The displayed pairs of both arms merged with the controls of the round, one row per pair, in the seeded order and with its keys. */
export function poolRows(sets: QuerySets, g0: ArmItems['queries'], g: Pick<Arm, 'queries'>, controls: readonly Control[]): PoolRow[] {
  const rows = new Map<string, Omit<PoolRow, 'k'>>();
  const row = (request: string, film_id: string) => {
    const pair = textPair(request, film_id);
    if (!rows.has(pair)) rows.set(pair, { request, film_id, places: [] });
    return rows.get(pair)!;
  };
  for (const { set, query, cards: shown } of shownQueries(sets, g0, g).filter(isPooled)) {
    for (const arm of ARM_NAMES) shown[arm].forEach((film, i) => row(query.text, film).places.push({ arm, set, query_id: query.id, place: i + 1 }));
  }
  for (const { set, query_id, request, film_id, expected } of controls) {
    const pair = row(request, film_id);
    if (pair.control) throw new Error(`two controls hold one pair: ${request}, ${film_id} (${pair.control.expected} and ${expected})`);
    pair.control = { set, query_id, expected };
  }
  const sorted = [...rows.values()].sort((a, b) => (a.request < b.request ? -1 : a.request > b.request ? 1 : compareQids(a.film_id, b.film_id)));
  return shuffle(sorted, ARM_SEEDS.poolOrder).map((r, i) => ({ k: `j${String(i + 1).padStart(4, '0')}`, ...r }));
}

const poolKeySchema = z
  .object({
    round: z.union([z.literal(1), z.literal(2)]),
    lockCommit: commitId,
    /** Gates 6, 7, 8a and 9 as they stood right before this round. */
    gates: z.partialRecord(z.enum(GATES), gateSchema),
    /** What the report names of a film; the judge gets its whole card. */
    rows: z.array(poolRowSchema.extend({ card: z.object({ title: z.string(), year: z.number().int().nullable(), about: z.boolean() }).strict() }).strict()),
    /** The rows of each part and the hash of the exact bytes the judge gets for it. */
    parts: z.array(z.object({ part: count, rows: count, sha256 }).strict()),
  })
  .strict();
export type PoolKey = z.infer<typeof poolKeySchema>;
export const readPoolKeyOf = (round: number): PoolKey => poolKeySchema.parse(JSON.parse(readFileSync(poolKeyFile(round), 'utf8')));

// ---------- the score ----------

type Label = 'fit' | 'miss';

const labelRowSchema = z.object({ round: count, ...judgedSchema.shape }).strict();
export type LabelRow = z.infer<typeof labelRowSchema>;

export interface ScoreInput {
  sets: QuerySets;
  g0: ArmItems['queries'];
  g: Pick<Arm, 'queries' | 'films' | 'day'>;
  key: Pick<PoolKey, 'round' | 'rows'>;
  labels: readonly LabelRow[];
}

type LabelOf = (request: string, film: string) => Label | undefined;
/** Finds the label of a pair. A pair without one stays a hole: the coverage counts it, and the metric reads a miss. */
function labelsByPair({ key, labels }: ScoreInput): LabelOf {
  const foreign = labels.filter((l) => l.round !== key.round);
  if (foreign.length) throw new Error(`${foreign.length} labels belong to another round than ${key.round}`);
  const byK = new Map(labels.map((l) => [l.k, l.label]));
  checkIds('the labels', key.rows.map((r) => r.k).filter((k) => byK.has(k)), labels.map((l) => l.k));
  const byPair = new Map(key.rows.map((r) => [textPair(r.request, r.film_id), byK.get(r.k)]));
  return (request, film) => byPair.get(textPair(request, film));
}

const NONE = 'N/A';
/** The labelled share of the displayed cards of the pooled queries, by places, for each arm and set; "N/A" without one. */
export function coverageGate(shown: readonly Shown[], labelOf: LabelOf): Gate {
  const pooled = shown.filter(isPooled);
  const shares = Object.fromEntries(
    ARM_NAMES.map((arm) => [
      arm,
      Object.fromEntries(
        JUDGED_SETS.map((set) => {
          const places = pooled.filter((s) => s.set === set).flatMap((s) => s.cards[arm].map((film) => labelOf(s.query.text, film)));
          if (!places.length && set === 'new') throw new Error(`arm ${arm} shows no card for the new set`);
          return [set, places.length ? places.filter(Boolean).length / places.length : NONE];
        }),
      ),
    ]),
  );
  return { met: Object.values(shares).every((bySet) => Object.values(bySet).every((s) => s === NONE || reaches(s as number, LIMITS.judgedShareMin))), value: shares };
}

/** The agreement with the hidden controls, and its errors by set and direction. */
function controlResults({ rows }: ScoreInput['key'], labelOf: LabelOf) {
  const controls = rows.flatMap((r) => (r.control ? [{ ...r.control, label: labelOf(r.request, r.film_id) }] : []));
  const wrong = controls.filter((c) => c.label !== c.expected);
  const errors = Object.fromEntries(
    SETS.map((set) => {
      const of = controls.filter((c) => c.set === set).length;
      const stricter = wrong.filter((c) => c.set === set && c.expected === 'fit').length;
      return [set, { stricter, moreLenient: wrong.filter((c) => c.set === set).length - stricter, of }];
    }),
  );
  return { agree: controls.length - wrong.length, of: controls.length, errors };
}

/** Gates 1 and 2 of a complete round. */
export function judgeGates(input: ScoreInput): { '1': Gate; '2': Gate } {
  const labelOf = labelsByPair(input);
  const { agree, of } = controlResults(input.key, labelOf);
  if (of !== LIMITS.controls.of) throw new Error(`the round holds ${of} controls; it needs ${LIMITS.controls.of}`);
  return { '1': coverageGate(shownQueries(input.sets, input.g0, input.g), labelOf), '2': { met: agree >= LIMITS.controls.min, value: { agree, of } } };
}

const NOT_MEASURED = [
  'The 12 moods are not new intents.',
  'The new set is solo and without a limit.',
  'The judge sees no profile.',
  'No control is a film from 2025 or 2026.',
  'The second age ratings of the picks for children were not checked again.',
  'The year in a row can show the judge that a film is new.',
  'A pass says that the text fit of the displayed five did not fall below the line on this catalogue. It does not say that people like the picks more.',
];

/** The quality gates and every reported number of a complete round that is not void. */
export function scoreArmG(input: ScoreInput): { gates: Record<'3' | '4' | '5' | '8b', Gate>; reported: Record<string, unknown> } {
  const { sets, g0, g, key } = input;
  const labelOf = labelsByPair(input);
  const shown = shownQueries(sets, g0, g);
  /** Fitting cards of `films`; a card without a label is a miss. */
  const fits = ({ query }: Shown, films: readonly string[]) => films.filter((film) => labelOf(query.text, film) === 'fit').length;
  const effectOf = (s: Shown) => (cardOf(s.entry) ? (fits(s, s.cards.G.slice(0, REQUEST_K)) - fits(s, s.cards.G0.slice(0, REQUEST_K))) / REQUEST_K : 0);
  const ofSet = (set: JudgedSet) => shown.filter((s) => s.set === set);
  /** The effect of every query of the set, in file order. The baseline is 0, so the paired difference is the effect. */
  const interval = (effects: ReadonlyArray<readonly [string, number]>) => pairedBootstrap(new Map(effects.map(([id]) => [id, 0])), new Map(effects));
  const effects = Object.fromEntries(JUDGED_SETS.map((set) => [set, interval(ofSet(set).map((s) => [s.query.id, effectOf(s)] as const))])) as Record<JudgedSet, ReturnType<typeof interval>>;
  const gates = {
    '3': { met: reaches(effects.new.lo, LIMITS.newSetLowerBound), value: effects.new },
    '4': { met: reaches(effects.main.lo, LIMITS.mainSetLowerBound), value: effects.main },
    '5': { met: reaches(effects.relevance.mean, LIMITS.relevanceSetMean), value: effects.relevance },
    '8b': freshMoodsGate(g, sets.new, (query, film) => labelOf(query.text, film) === 'fit'),
  };

  const pooled = shown.filter(isPooled);
  const newSet = ofSet('new');
  const bare = newSet.filter((s) => s.query.profile === 'none');
  const cardRow = new Map(key.rows.map((r) => [r.film_id, r.card]));
  /** The precision of the first `n` cards over the pooled queries, by arm and set. */
  const precision = (n: number) =>
    Object.fromEntries(ARM_NAMES.map((arm) => [arm, Object.fromEntries(JUDGED_SETS.map((set) => {
      const queries = pooled.filter((s) => s.set === set);
      const places = queries.flatMap((s) => s.cards[arm].slice(0, n).map((film) => fits(s, [film])));
      return [set, places.length ? mean(places) : NONE];
    }))]));
  /** The fitting cards of the cards of `size`, and of all requests of `queries`. */
  const freshCards = (queries: readonly Shown[], size?: number) => {
    const withCard = queries.filter((s) => cardOf(s.entry) && (size == null || cardOf(s.entry)!.setSize === size));
    return withCard.length ? { fit: withCard.reduce((n, s) => n + fits(s, [cardOf(s.entry)!.filmId]), 0), cards: withCard.length, requests: queries.length } : { fit: NONE, cards: 0, requests: queries.length };
  };
  const winners = bare.flatMap(({ entry }) => ('winner' in entry ? [entry] : []));
  const wins = winners.map((w) => winners.filter((x) => x.winner.filmId === w.winner.filmId).length);
  const aboutless = (films: readonly string[]) => (films.length ? films.filter((id) => !cardRow.get(id)!.about).length / films.length : NONE);
  const named = (id: string) => ({ filmId: id, title: cardRow.get(id)!.title, year: cardRow.get(id)!.year });
  const reported = {
    effects,
    sixCards: precision(REQUEST_K + 1),
    firstFive: precision(REQUEST_K),
    firstTwo: precision(2),
    freshCards: {
      bySet: Object.fromEntries(JUDGED_SETS.map((set) => [set, freshCards(ofSet(set))])),
      byHalf: { bare: freshCards(bare), profile: freshCards(newSet.filter((s) => s.query.profile !== 'none')) },
      bySetSize: { '30': freshCards(shown, 30), '90': freshCards(shown, 90) },
    },
    newSetByMood: interval(bare.map((s) => {
      const both = newSet.filter((x) => x.query.request.moodId === s.query.request.moodId);
      return [s.query.request.moodId!, mean(both.map(effectOf))] as const;
    })),
    controlErrors: controlResults(key, labelOf).errors,
    bareMoods: bare.map((s) => {
      const card = cardOf(s.entry);
      return {
        id: s.query.id,
        moodId: s.query.request.moodId,
        ...(card ? { ...named(card.filmId), label: labelOf(s.query.text, card.filmId) ?? 'no label' } : { reason: 'reason' in s.entry ? s.entry.reason : undefined }),
        ...(s.query.request.moodId === LIMITS.freshMoods.required && { firstCard: named(s.cards.G[0]!) }),
      };
    }),
    filmsLeft: Object.fromEntries(shown.flatMap(({ query, entry }) => (entry.left ? [[query.id, entry.left]] : []))),
    bareWinners: {
      films: new Set(winners.map((w) => w.winner.filmId)).size,
      mostMoodsOfOneFilm: Math.max(0, ...wins),
      leadBelowPopularityLead: winners.filter(({ winner, runnerUp }) => runnerUp && round6(winner.score - runnerUp.score) < round6(winner.popularity - runnerUp.popularity)).length,
      withRunnerUp: winners.filter((w) => w.runnerUp).length,
    },
    withoutAboutText: {
      fresh: aboutless(pooled.flatMap((s) => (cardOf(s.entry) ? [cardOf(s.entry)!.filmId] : []))),
      ranked: aboutless(pooled.flatMap((s) => s.cards.G0)),
    },
    rankedFreshWithoutTag: shown.flatMap(({ query, cards }) => freshAmong(cards.G0, g).filter((id) => !g.films[id]!.tagged).map((film) => ({ query: query.id, film }))),
    oldMoodQueriesWithCard: g.queries.filter((e) => sets.mood.some((q) => q.id === e.id) && cardOf(e)).length,
  };
  return { gates, reported };
}

/** The verdict of a complete round: every gate, every reported number and the lines of all attempts. The labels must give gates 1 and 2 as the round recorded them, both met. */
export function verdictRecord(input: ScoreInput, before: Partial<Record<GateId, Gate>>, { attempts, rounds }: Pick<Result, 'attempts' | 'rounds'>): Result {
  const judged = judgeGates(input);
  if (!judged['1'].met || !judged['2'].met || JSON.stringify(judged) !== JSON.stringify(rounds.at(-1)?.gates)) throw new Error('the labels, the key or the picks are not those of the recorded round');
  const { gates, reported } = scoreArmG(input);
  return {
    stage: 'verdict',
    verdict: Object.values(gates).every((g) => g.met) ? 'pass' : 'fail',
    gates: withGates({ ...before, ...judged, ...gates }),
    attempts,
    rounds,
    reported,
    notMeasured: NOT_MEASURED,
  };
}

/** The verdict of the committed picks, key and labels, computed again. */
export function rescore(old: Result): Result {
  const key = readPoolKeyOf(old.rounds.at(-1)!.round);
  const labels = parseJsonl(readFileSync(JUDGED_LABELS_FILE, 'utf8'), labelRowSchema, 'g-labels.jsonl');
  const next = verdictRecord({ sets: loadQuerySets(), g0: readBaseline().queries, g: readArm(), key, labels }, key.gates, old);
  return resultSchema.parse(JSON.parse(JSON.stringify(next)));
}

/** Scores the committed record again and prints it. It writes nothing. */
function scoreStep(): void {
  const old = readResult();
  [JUDGED_LABELS_FILE, ARM_FILE, poolKeyFile(old.rounds.at(-1)!.round)].forEach(committed);
  const next = rescore(old);
  if (JSON.stringify(old) !== JSON.stringify(next)) throw new Error('the score differs from the frozen record');
  console.log([...gateLines(next.gates), JSON.stringify(next.reported, null, 1), ...next.notMeasured, `verdict: ${next.verdict}, as in ${RESULT_FILE}`].join('\n'));
}

// ---------- command line ----------

function writeOnce(file: string, value: unknown): void {
  if (existsSync(file)) throw new Error(`${file} exists; it is frozen and never written again`);
  writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value, null, 1) + '\n');
}

const USAGE = `usage: arm-g with one of
  --check-controls | --controls                                        --dir <catalogue>
  --draw --day <YYYY-MM-DD>                                            --dir <catalogue>
  --rule --day <YYYY-MM-DD> --backup <version>:<checksum>              --dir <catalogue>
  --freeze G0 | --guard G0                                             --dir <catalogue>
  --score`;

const STEPS = ['draw', 'controls', 'check-controls', 'rule', 'freeze', 'guard', 'score'] as const;
/** The steps that made the record of arm G. They need its rule. */
const REMOVED_STEPS = ['lock', 'pool', 'save'] as const;

function usage(problem?: string): never {
  throw new Error([...(problem ? [problem] : []), USAGE].join('\n'));
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      dir: { type: 'string' },
      day: { type: 'string' },
      backup: { type: 'string' },
      round: { type: 'string' },
      reply: { type: 'string' },
      draw: { type: 'boolean' },
      controls: { type: 'boolean' },
      'check-controls': { type: 'boolean' },
      rule: { type: 'boolean' },
      freeze: { type: 'string' },
      guard: { type: 'string' },
      lock: { type: 'boolean' },
      pool: { type: 'string' },
      save: { type: 'string' },
      score: { type: 'boolean' },
    },
  });
  const day = dayOf(values.day);
  const arm = values.freeze ?? values.guard;
  if (arm === 'G' || REMOVED_STEPS.some((s) => values[s])) throw new Error('arm G is a record of a rule that is not in the engine; it cannot be locked, frozen, guarded, pooled or judged again (--score scores the record)');
  const [step, ...others] = STEPS.filter((s) => values[s]);
  if (!step || others.length || (!values.dir && step !== 'score') || (arm && arm !== 'G0')) usage();
  if ((step === 'draw' || step === 'rule') && !day) usage('--day <YYYY-MM-DD> is the day of the refresh');
  if (step === 'score') return scoreStep();
  const { db, close } = await openDb(`pglite:${values.dir}`);
  try {
    await catalogueStep(db, step, { ...values, day, arm });
  } finally {
    await close();
  }
}

async function catalogueStep(db: Db, step: (typeof STEPS)[number], { day, arm, backup }: { day?: string; arm?: string; backup?: string }): Promise<void> {
  if (step === 'draw') {
    writeOnce(NEW_QUERIES_FILE, queriesText(await draw(db, day!)));
    console.log(`draw: ${loadNewQueries().length} queries -> ${NEW_QUERIES_FILE}`);
  } else if (step === 'rule') {
    const [catalogVersion, catalogChecksum] = (backup ?? '').split(':');
    if (!catalogVersion || !catalogChecksum) usage();
    writeOnce(RULE_FILE, await buildRule(db, day!, { catalogVersion, catalogChecksum }));
    const { catalogue, cohort, requests } = readRule();
    console.log(`rule: ${requests.length} requests, ${cohort.films} films in the cohort, catalogue ${catalogue.catalogVersion} (${catalogue.catalogChecksum}) -> ${RULE_FILE}`);
  } else if (step === 'freeze') {
    const { requests, ...now } = await itemsOnFrozenInputs(db);
    writeOnce(BASELINE_FILE, { arm, ...now });
    console.log(`freeze G0: ${requests.length} requests -> ${BASELINE_FILE}`);
  } else if (step === 'guard') {
    if (!(await guardBaseline(db))) process.exitCode = 1;
  } else {
    const controls = await controlsOn(db);
    if (step === 'controls') writeOnce(CONTROLS_FILE, controls);
    const { catalogVersion, catalogChecksum } = await loadEvalCatalog(db);
    console.log(`controls: ${controls.first.length} and ${controls.second.length} different pairs, every film has a card; catalogue ${catalogVersion} (${catalogChecksum})`);
  }
}

async function guardBaseline(db: Db): Promise<boolean> {
  const { requests, ...now } = await itemsOnFrozenInputs(db);
  const frozen = readBaseline();
  // By hash and not by commit: a rebase renames the commit.
  if (frozen.preRegistration.rule !== now.preRegistration.rule) throw new Error('the baseline belongs to another g-rule.json');
  const { lines, ok } = compareItems(frozen, now, requests);
  console.log(lines.join('\n'));
  return ok;
}

if (isMain(import.meta.url)) runCli(main);
