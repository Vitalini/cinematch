/**
 * The registered checks of the hard conditions, "less widely known", the chosen eras and the seeds
 * (`.docs/plans/2026-12-25-usability-fixes-plan.md`, KTD9). The rows in `eval/usability/` were
 * written before the behaviour, so no run changes them.
 *
 *   npm run eval:usability -- --guard --dir <catalogue>    # arm E, its top 20 and the lists of five
 *   npm run eval:usability -- --check --dir <catalogue>    # set Q: no pick breaks a condition
 *   npm run eval:usability -- --freeze --dir <catalogue>   # writes k5.json once, from the engine before the change
 *
 *   --without fame|eras|seeds   leaves out a removed part, by the table of the plan; may repeat
 *   --picks-only                the check without the requests of the form's own field; of the number of cards it asks only that a page is not empty
 *   --day <YYYY-MM-DD>          the day of the requests of the check
 *   --out <file>                where the check writes its result; default eval/reports/usability-check.json
 *
 * The guard permits a difference only for the queries of `touched.jsonl`. The check asks what the
 * app asks (`answerRequest`), and reads the stored facts with SQL of its own that is built from the registered fields and
 * never from what the core understood. Run both on a copy of a catalogue: no other process may hold
 * the folder.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { isMain, runCli } from '../cli.ts';
import { getEmbedder } from '../data/embed/model.ts';
import { GENRE_BUCKETS } from '../data/wikidata/genres.ts';
import { codesOf, LANGUAGES, PLACES, REGIONS } from '../data/wikidata/origin-table.ts';
import { kindsReady } from '../data/wikidata/kinds.ts';
import { originReady } from '../data/wikidata/origin.ts';
import { openDb, type Db } from '../db/client.ts';
import { COMPANIES } from '../engine/about.ts';
import { MODIFIERS } from '../engine/modifiers.ts';
import { MOOD_IDS } from '../engine/moods.ts';
import { DEFAULT_K, recommend } from '../engine/recommend.ts';
import type { RecommendProfile, Viewer } from '../engine/types.ts';
import { fromRoot } from '../paths.ts';
import { buildProfile } from '../server/build-profile.ts';
import { createPgSource, textArray } from '../server/candidates.ts';
import { filmEffective, moodEffective } from '../server/overrides.ts';
import type { CoreBody } from '../server/recommend-core.ts';
import { answerRequest } from '../server/recommend-service.ts';
import { requestDay } from '../server/request-day.ts';
import { createRuntime, type Runtime } from '../server/runtime.ts';
import { createScaleCache } from '../server/scale-cache.ts';
import { armPath, dayOf, freezeArm, guardArm, readArms, scored, SETS, top20Path, type ArmFile, type ArmTop20 } from './arms.ts';
import { loadGolden } from './golden.ts';
import { loadEvalCatalog, prepareGolden, writeReport } from './run.ts';

export const USABILITY_DIR = fromRoot('eval', 'usability');
const K5_FILE = resolve(USABILITY_DIR, 'k5.json');
const GUARDED_ARM = 'E';

// ---------- the registered rows ----------

/** The parts that can be removed on their own (KTD9). */
export const PARTS = ['fame', 'eras', 'seeds'] as const;
export type Part = (typeof PARTS)[number];
/** The part a row needs; null: the row stays whatever is removed. */
const needs = z.enum(PARTS).nullable();
const codes = z.array(z.string().min(2)).min(1);

const itemSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['country_in', 'country_out', 'language_in', 'language_out']), codes }).strict(),
  z.object({ kind: z.literal('genre_out'), genre: z.enum(GENRE_BUCKETS) }).strict(),
  z.object({ kind: z.literal('minutes'), max: z.number().int().positive() }).strict(),
  z.object({ kind: z.literal('less_known') }).strict(),
]);
export type Item = z.infer<typeof itemSchema>;

const expectSchema = z
  .object({
    /** Every item the request sets. One that is not named here is wrong. */
    items: z.array(itemSchema),
    /** The genres asked for: a film passes with any of them. */
    genres: z.array(z.enum(GENRE_BUCKETS)).optional(),
    released: z.literal('new').optional(),
    years: z.object({ from: z.number().int(), to: z.number().int() }).strict().optional(),
    seed: z.object({ filmId: z.string().regex(/^Q\d+$/), title: z.string(), year: z.number().int(), modifiers: z.array(z.enum(MODIFIERS)) }).strict().optional(),
    company: z.enum(COMPANIES).optional(),
    /** The pace the text ranks by. It limits nothing. */
    pace: z.literal('slow').optional(),
    /** The words the answer names as not used. */
    unused: z.array(z.string()).optional(),
    /** A film the text names inside a refusal. A viewer the age rule refuses it to never reads its title. */
    refusedFilm: z.object({ filmId: z.string().regex(/^Q\d+$/), title: z.string() }).strict().optional(),
  })
  .strict();
export type Expect = z.infer<typeof expectSchema>;

const formSchema = z.object({ company: z.enum(COMPANIES).optional(), maxRuntimeMin: z.number().int().optional() }).strict();
const parseRowSchema = z.object({ id: z.string().regex(/^c\d{2}$/), text: z.string(), form: formSchema.optional(), expect: expectSchema, needs }).strict();
const noConditionSchema = z.object({ id: z.string().regex(/^n\d{2}$/), text: z.string(), unused: z.array(z.string()), needs }).strict();
const scenarioSchema = z.object({ id: z.string().regex(/^[hfegd]\d+$/), setting: z.string(), property: z.string(), needs }).strict();
const touchedSchema = z.object({ id: z.string(), why: z.string(), needs }).strict();
export type ParseRow = z.infer<typeof parseRowSchema>;
export type TouchedRow = z.infer<typeof touchedSchema>;

const readRows = <T>(file: string, schema: z.ZodType<T>): T[] =>
  readFileSync(resolve(USABILITY_DIR, file), 'utf8')
    .trim()
    .split('\n')
    .map((line) => schema.parse(JSON.parse(line)));

/** The parse table T: how a text must be read. */
export const parseTable = () => readRows('parse-table.jsonl', parseRowSchema);
/** The set N: texts whose country or language word sets no condition. */
export const noConditionTexts = () => readRows('no-condition.jsonl', noConditionSchema);
/** The scenario rows h, f, e, g and d, in words; the tests of each part assert them. */
export const scenarios = () => readRows('scenarios.jsonl', scenarioSchema);
/** The golden queries whose picks may differ from arm E. */
export const touchedQueries = () => readRows('touched.jsonl', touchedSchema);

/** The rows that stay when the parts of `without` are removed. */
export const staying = <T extends { needs: Part | null }>(rows: readonly T[], without: ReadonlySet<Part>): T[] => rows.filter((r) => r.needs == null || !without.has(r.needs));

// ---------- the guard ----------

/** The golden queries and the 12 moods with kids at the number of picks the app asks for. */
export type ShortLists = Pick<ArmTop20, 'catalogVersion' | 'engine' | 'kids'>;

export async function freezeShortLists(db: Db): Promise<ShortLists> {
  const cat = await loadEvalCatalog(db);
  const lists: ShortLists = { catalogVersion: cat.catalogVersion, engine: {}, kids: {} };
  for (const set of SETS) {
    for (const p of await prepareGolden(db, set, cat)) {
      lists.engine[p.query.id] = scored((await recommend({ ...p.input, request: { ...p.input.request, k: DEFAULT_K } }, { source: cat.source })).items);
    }
  }
  const profile = buildProfile([], new Map());
  for (const moodId of MOOD_IDS) lists.kids[moodId] = scored((await recommend({ request: { moodId, company: 'kids', k: DEFAULT_K }, profile, catalogVersion: cat.catalogVersion }, { source: cat.source })).items);
  return lists;
}

/** One list per line, so a change shows as the queries it touches. */
export function shortListsJson({ catalogVersion, engine, kids }: ShortLists): string {
  const lines = (lists: ShortLists['engine']) => Object.entries(lists).map(([id, list]) => `  ${JSON.stringify(id)}: ${JSON.stringify(list)}`).join(',\n');
  return `{\n "catalogVersion": ${JSON.stringify(catalogVersion)},\n "engine": {\n${lines(engine)}\n },\n "kids": {\n${lines(kids)}\n }\n}\n`;
}

export interface Frozen {
  file: ArmFile;
  top20: ArmTop20;
  k5: ShortLists;
}

/** The lists that differ, by query: the ones the plan permits and the ones it does not. */
export interface GuardDifferences {
  permitted: string[];
  forbidden: string[];
}

const changedLists = (a: Record<string, unknown>, b: Record<string, unknown>, prefix: string) =>
  Object.keys({ ...a, ...b })
    .filter((q) => JSON.stringify(a[q]) !== JSON.stringify(b[q]))
    .map((q) => prefix + q);

/** Compares every list with the frozen one. A query of `touched` may differ, in its picks and in the lists of the main-set baselines. */
export function guardUsability(frozen: Frozen, fresh: Frozen, touched: ReadonlySet<string>): GuardDifferences {
  const lists = [
    ...guardArm(frozen.file, '', fresh).differ,
    ...changedLists(frozen.top20.engine, fresh.top20.engine, 'top20 '),
    ...changedLists(frozen.top20.kids, fresh.top20.kids, 'top20 kids '),
    ...changedLists(frozen.k5.engine, fresh.k5.engine, 'k5 '),
    ...changedLists(frozen.k5.kids, fresh.k5.kids, 'k5 kids '),
  ];
  const versions = [frozen.file, frozen.top20, frozen.k5].some((f) => f.catalogVersion !== fresh.file.catalogVersion) ? ['the catalogue version'] : [];
  // Only a list with kids has "kids" in its name, and none of those may differ.
  const permitted = lists.filter((name) => touched.has(name.split(' ').at(-1)!));
  return { permitted, forbidden: [...versions, ...lists.filter((name) => !permitted.includes(name))] };
}

export function guardLines({ permitted, forbidden }: GuardDifferences, touched: ReadonlySet<string>): string[] {
  return [
    `guard, arm ${GUARDED_ARM}, top 20 and k = ${DEFAULT_K}: ${forbidden.length === 0 ? '0 differences outside' : `${forbidden.length} DIFFERENT outside`} the ${touched.size} touched queries${forbidden.length ? ` (${forbidden.join(', ')})` : ''}`,
    `guard, the touched queries: ${permitted.length === 0 ? '0 differences' : `differ in ${permitted.join(', ')}`}`,
  ];
}

// ---------- the check of set Q ----------

/** The value of the request field `familiarity` for "Less widely known". */
export const LESS_KNOWN = 'less';
type Body = CoreBody & { familiarity?: typeof LESS_KNOWN };

/** One request of Q: what is asked, and the registered fields that its picks must meet. */
export interface Ask {
  id: string;
  body: Omit<Body, 'exclude' | 'k'>;
  expect: Expect;
  /** The age of the viewer; absent for an adult. */
  age?: number;
}

/** The age the plan checks beside an adult's. */
const CHILD_AGE = 12;
const article = (word: string) => (/^[AEIO]/.test(word) ? 'an' : 'a');

/**
 * Every country and every language the grammar can name, once in and once out. A word that names
 * several countries ("Congolese") stands for all of them.
 */
export function originAsks(): Ask[] {
  const asks: Ask[] = [];
  const both = (id: string, texts: [string, string], what: 'country' | 'language', list: string[]) => {
    asks.push({ id: `in ${id}`, body: { text: texts[0] }, expect: { items: [{ kind: `${what}_in`, codes: list }] } });
    asks.push({ id: `out ${id}`, body: { text: texts[1] }, expect: { items: [{ kind: `${what}_out`, codes: list }] } });
  };
  const adjectives = new Set(PLACES.flatMap((p) => p.adjectives));
  for (const word of adjectives) both(word, [`${article(word)} ${word} film`, `a film, not ${word}`], 'country', codesOf(PLACES.filter((p) => p.adjectives.includes(word))));
  for (const [word, list] of Object.entries(REGIONS)) both(word, [`${article(word)} ${word} film`, `a film, not ${word}`], 'country', [...list]);
  for (const name of new Set(LANGUAGES.flatMap((l) => l.names)))
    both(`the language ${name}`, [`a film in ${name}`, `a film, not in ${name}`], 'language', codesOf(LANGUAGES.filter((l) => l.names.includes(name))));
  return asks;
}

/** The set Q without its second pages. `picksOnly` leaves out the requests of the form's own field. */
export function askSet(without: ReadonlySet<Part> = new Set(), picksOnly = false): Ask[] {
  const bounded = (items: Item[]) => (without.has('fame') ? items.filter((i) => i.kind !== 'less_known') : items);
  const table = staying(parseTable(), without).map((r): Ask => ({ id: r.id, body: { text: r.text, ...r.form }, expect: { ...r.expect, items: bounded(r.expect.items) } }));
  const withKids = ({ id, body, expect }: Ask): Ask => ({ id: `${id} with kids`, body: { ...body, company: 'kids' }, expect: { ...expect, company: 'kids' } });
  const lessKnown: Item = { kind: 'less_known' };
  const touched = new Set(touchedQueries().map((q) => q.id));
  const seeds = SETS.flatMap((set) => loadGolden(undefined, set).queries).filter((q) => q.kind === 'seed' && touched.has(q.id));
  return [
    ...table,
    ...table.map(withKids),
    ...table.map((ask): Ask => ({ ...ask, id: `${ask.id} age ${CHILD_AGE}`, age: CHILD_AGE })),
    ...originAsks(),
    ...(picksOnly || without.has('fame')
      ? []
      : MOOD_IDS.flatMap((moodId): Ask[] => [
          { id: `${moodId}, less known`, body: { moodId, familiarity: LESS_KNOWN }, expect: { items: [lessKnown] } },
          { id: `${moodId}, less known, 100 minutes`, body: { moodId, familiarity: LESS_KNOWN, maxRuntimeMin: 100 }, expect: { items: [lessKnown, { kind: 'minutes', max: 100 }] } },
        ])),
    ...seeds.map(({ id, request }): Ask => {
      const { filmId, modifiers = [] } = request.seed!;
      return {
        id: `seed of ${id}`,
        body: { text: 'a hidden gem, not American', seed: { filmId, modifiers }, company: request.company },
        expect: { items: [...bounded([lessKnown]), { kind: 'country_out', codes: ['US'] }], seed: { filmId, title: '', year: 0, modifiers }, company: request.company },
      };
    }),
  ];
}

/** The answer to one request, as the check reads it. */
export interface Answered {
  picks: string[];
  /** The text counts as not read. */
  unclear: boolean;
  /** The whole answer as text, without the request vector. */
  whole: string;
}

const viewerAged = (age: number, today: string): Viewer => ({ refYear: Number(today.slice(0, 4)), birthYear: Number(today.slice(0, 4)) - age - 1 });

const profileOf = (viewer: Viewer | undefined): RecommendProfile => ({ ...buildProfile([], new Map()), ...(viewer && { viewer }) });

/** Asks through the app's own path (`answerRequest`), for a person who has rated nothing. The age reaches the answer only as it does in the app: with the profile. */
export function appAnswers(rt: Runtime, today: string, profile = profileOf) {
  return async ({ body, age }: Ask, exclude: readonly string[]): Promise<Answered> => {
    const viewer = age == null ? undefined : viewerAged(age, today);
    const asked: Body = { ...body, k: DEFAULT_K, ...(exclude.length && { exclude: [...exclude] }) };
    const answer = await answerRequest(rt, asked, async () => profile(viewer), today);
    return { picks: answer.picks.map((p) => p.film.id), unclear: answer.understood.unclear === true, whole: JSON.stringify(answer, (key, value: unknown) => (key === 'queryVector' ? undefined : value)) };
  };
}

/** The test of one item over `f`. A film without the stated fact fails it, in and out; a genre left out needs none. */
function itemSql(item: Item): SQL {
  switch (item.kind) {
    case 'country_in':
      return sql`f.country_codes && ${textArray(item.codes)}`;
    case 'country_out':
      return sql`cardinality(f.country_codes) > 0 and not (f.country_codes && ${textArray(item.codes)})`;
    case 'language_in':
      return sql`f.language_codes && ${textArray(item.codes)}`;
    case 'language_out':
      return sql`cardinality(f.language_codes) > 0 and not (f.language_codes && ${textArray(item.codes)})`;
    case 'genre_out':
      return sql`not (${item.genre} = any(f.genre_buckets || coalesce(f.kind_buckets, '{}') || coalesce(f.lead_kinds, '{}')))`;
    case 'minutes':
      return sql`f.runtime_min <= ${item.max}`;
    case 'less_known':
      return sql`f.pop_pct <= 0.75 and f.lane is distinct from 'fresh'`;
  }
}

const itemName = (item: Item) => ('codes' in item ? `${item.kind} ${item.codes.join('/')}` : item.kind === 'genre_out' ? `genre_out ${item.genre}` : item.kind === 'minutes' ? `at most ${item.max} minutes` : 'less widely known');

/** What a modifier asks of a film `f` with the mood row `m`, against the seed `s`: one step on an axis, ten minutes, a later year. */
const MODIFIER_SQL: Record<(typeof MODIFIERS)[number], SQL> = {
  lighter: sql`s.tone is null or m.tone <= s.tone - 1`,
  darker: sql`s.tone is null or m.tone >= s.tone + 1`,
  faster: sql`s.pace is null or m.pace >= s.pace + 1`,
  shorter: sql`s.runtime_min is null or f.runtime_min <= s.runtime_min - 10`,
  newer: sql`s.year is null or f.year > s.year`,
};

/** What the age expectation reads of a film, as stored: the axes from 1 to 5. */
export interface AgeFacts {
  genres: string[];
  minAge: number | null;
  tagAge: number | null;
  family: boolean | null;
  known: boolean | null;
  tone: number | null;
  intensity: number | null;
  fresh: boolean;
}

/**
 * The registered expectation of the age rule, written out for the two audiences of Q: a viewer of 12,
 * and an evening with kids. It calls nothing of the rule that picks the films, so a change of that
 * rule shows here.
 */
export function fitsAudience(f: AgeFacts, audience: { aged12: boolean; kids: boolean }): boolean {
  if (!audience.aged12 && !audience.kids) return true;
  const has = (genre: string) => f.genres.includes(genre);
  if (has('horror') || has('war')) return false;
  const tagged = f.family != null && f.tagAge != null;
  if (!tagged) {
    if (f.fresh) return false;
    const madeForFamilies = has('family') || f.minAge === 0 || (has('animation') && f.minAge === 8);
    const forFamilies = madeForFamilies && (f.minAge == null || f.minAge <= 8) && f.tone != null && f.tone < 4 && f.intensity != null && f.intensity < 4;
    const ratedFor12 = f.minAge != null && f.minAge <= 12 && (f.tagAge == null || f.tagAge <= 12);
    return forFamilies || (!audience.kids && ratedFor12);
  }
  if (f.intensity == null || f.intensity >= 5) return false;
  if (audience.aged12 && (f.tagAge! > 12 || (f.minAge != null && f.minAge > 12))) return false;
  const sure = f.known === true || has('family') || f.minAge === 0 || f.minAge === 8;
  return !audience.kids || (f.family === true && f.tagAge! <= 7 && sure && (f.minAge == null || f.minAge <= 8));
}

/** The stored facts of the catalogue, read without the code that filters the picks. */
export interface Facts {
  /** Per film the names of the tests it fails; a film that passes every one has no entry. */
  failures(expect: Expect): Promise<{ films: Set<string>; failed: Map<string, string[]> }>;
  /** Every film of the catalogue that the audience may not get; empty for adults without kids. */
  refused(age: number | undefined, kids: boolean): Promise<ReadonlySet<string>>;
  title(filmId: string): Promise<string | null>;
}

export function storedFacts(db: Db, today: string): Facts {
  let stored: Promise<Array<AgeFacts & { id: string }>> | undefined;
  const ageFacts = async () =>
    (
      await db.execute<Record<keyof AgeFacts | 'id', unknown>>(sql`
        select f.id, f.genre_buckets as genres, f.min_age::int as "minAge", m.tag_min_age::int as "tagAge", m.family, m.known, m.tone::float8 as tone, m.intensity::float8 as intensity, coalesce(f.lane = 'fresh', false) as fresh
        from ${filmEffective} f left join ${moodEffective} m on m.film_id = f.id`)
    ).rows as unknown as Array<AgeFacts & { id: string }>;
  return {
    async failures({ items, genres, released, years, seed }) {
      const tests: Array<[string, SQL]> = items.map((i) => [itemName(i), itemSql(i)]);
      tests.push(['hidden', sql`not f.hidden`]);
      if (genres?.length) tests.push([`genre ${genres.join(' or ')}`, sql`f.genre_buckets && ${textArray(genres)}`]);
      if (released) tests.push(['released in the last two years', sql`f.release_date between (${today}::date - interval '2 years')::date and ${today}::date and to_char(f.release_date, 'MM-DD') <> '01-01'`]);
      if (years) tests.push([`released ${years.from} to ${years.to}`, sql`f.year between ${years.from} and ${years.to}`]);
      tests.push(['no documentary', seed ? sql`not ('documentary' = any(f.genre_buckets)) or 'documentary' = any(s.genre_buckets)` : sql`not ('documentary' = any(f.genre_buckets))`]);
      if (seed) tests.push(['not the named film', sql`f.id <> ${seed.filmId}`], ...seed.modifiers.map((m): [string, SQL] => [m, MODIFIER_SQL[m]]));
      const from = seed ? sql`cross join (select x.genre_buckets, x.runtime_min, x.year, y.tone, y.pace from ${filmEffective} x left join ${moodEffective} y on y.film_id = x.id where x.id = ${seed.filmId}) s` : sql``;
      const { rows } = await db.execute<{ id: string; bad: number[] }>(sql`
        select f.id, array_remove(array[${sql.join(tests.map(([, test], i) => sql`case when coalesce((${test}), false) then null else ${i}::int end`), sql`, `)}], null) as bad
        from ${filmEffective} f join film_embedding e on e.film_id = f.id join ${moodEffective} m on m.film_id = f.id ${from}`);
      return { films: new Set(rows.map((r) => r.id)), failed: new Map(rows.filter((r) => r.bad.length).map((r) => [r.id, r.bad.map((i) => tests[i]![0])])) };
    },
    async refused(age, kids) {
      if (age != null && age !== CHILD_AGE) throw new Error(`the check has no expectation for a viewer of ${age}`);
      if (age == null && !kids) return new Set();
      const films = await (stored ??= ageFacts());
      return new Set(films.filter((f) => !fitsAudience(f, { aged12: age != null, kids })).map((f) => f.id));
    },
    async title(filmId) {
      return (await db.execute<{ title: string }>(sql`select title from film where id = ${filmId}`)).rows[0]?.title ?? null;
    },
  };
}

export interface CheckResult {
  asks: number;
  requests: number;
  picks: number;
  /** A pick that fails a test, with the tests. */
  broken: Array<{ ask: string; page: number; filmId: string; tests: string[] }>;
  /** A pick that the age rule refuses. */
  refused: Array<{ ask: string; page: number; filmId: string }>;
  /** A page whose number of cards is not the smaller of five and the films that pass; without the count, a page with no card though a film passes. */
  cards: Array<{ ask: string; page: number; cards: number; expected: number }>;
  /** Pages with fewer than five films left that pass. */
  shortLists: number;
  /** Requests of a viewer under 18 that name a film the age rule refuses. */
  refusedSeeds: number;
  /** Such a request whose answer has cards, counts as read, or names the film; any answer with the id of another refused film; and any that names the refused film its text rules out. */
  leaks: Array<{ ask: string; what: string }>;
}

/** Runs the first and the second five of every request and tests each pick against the stored facts. */
export async function runCheck(asks: readonly Ask[], answer: (ask: Ask, exclude: readonly string[]) => Promise<Answered>, facts: Facts, countCards = true): Promise<CheckResult> {
  const result: CheckResult = { asks: asks.length, requests: 0, picks: 0, broken: [], refused: [], cards: [], shortLists: 0, refusedSeeds: 0, leaks: [] };
  for (const ask of asks) {
    const { seed, company, refusedFilm } = ask.expect;
    const refused = await facts.refused(ask.age, company === 'kids');
    // An adult with kids may read the name of the film the request itself names (the one age rule).
    const named = ask.age == null ? seed?.filmId : undefined;
    const leaked = (whole: string) => [...new Set(whole.match(/\bQ\d+\b/g))].filter((id) => refused.has(id) && id !== named);
    if (seed && ask.age != null && refused.has(seed.filmId)) {
      const { picks, unclear, whole } = await answer(ask, []);
      result.requests++;
      result.refusedSeeds++;
      const title = await facts.title(seed.filmId);
      const leaks = [picks.length > 0 && 'it has cards', !unclear && 'the text counts as read', leaked(whole).length > 0 && `it holds the id ${leaked(whole).join(', ')}`, title != null && whole.toLowerCase().includes(title.toLowerCase()) && 'it holds the title'];
      result.leaks.push(...leaks.flatMap((what) => (what ? [{ ask: ask.id, what }] : [])));
      continue;
    }
    // The film the text rules out by its title: under 18 the answer names it neither as stored nor as typed.
    const ruledOut = refusedFilm && ask.age != null && refused.has(refusedFilm.filmId) ? [refusedFilm.title, await facts.title(refusedFilm.filmId)].filter((t) => t != null) : [];
    const { films, failed } = await facts.failures(ask.expect);
    const passes = (id: string) => films.has(id) && !failed.has(id) && !refused.has(id);
    const passing = [...films].filter(passes);
    const shown = new Set<string>();
    for (const page of [1, 2]) {
      const { picks, whole } = await answer(ask, [...shown]);
      result.requests++;
      result.picks += picks.length;
      const expected = Math.min(DEFAULT_K, passing.filter((id) => !shown.has(id)).length);
      if (expected < DEFAULT_K) result.shortLists++;
      if (countCards ? picks.length !== expected : picks.length === 0 && expected > 0) result.cards.push({ ask: ask.id, page, cards: picks.length, expected });
      for (const filmId of picks) {
        const tests = [...(films.has(filmId) ? (failed.get(filmId) ?? []) : ['a film with a vector and a mood row']), ...(shown.has(filmId) ? ['not shown before'] : [])];
        if (tests.length) result.broken.push({ ask: ask.id, page, filmId, tests });
        if (refused.has(filmId)) result.refused.push({ ask: ask.id, page, filmId });
        shown.add(filmId);
      }
      // A refused film among the cards is counted above.
      result.leaks.push(...leaked(whole).filter((id) => !picks.includes(id)).map((id) => ({ ask: ask.id, what: `page ${page} holds the id ${id}` })));
      if (ruledOut.some((title) => whole.toLowerCase().includes(title.toLowerCase()))) result.leaks.push({ ask: ask.id, what: `page ${page} holds the title` });
    }
  }
  return result;
}

export const checkPasses = (r: CheckResult) => r.broken.length + r.refused.length + r.cards.length + r.leaks.length === 0;

export function checkLines(r: CheckResult, countCards = true): string[] {
  const first = <T>(rows: readonly T[], line: (row: T) => string) => (rows.length ? `: ${rows.slice(0, 5).map(line).join('; ')}${rows.length > 5 ? '; ...' : ''}` : '');
  return [
    `set Q: ${r.asks} asks, ${r.requests} requests, ${r.picks} picks, ${r.shortLists} short lists`,
    `broken conditions: ${r.broken.length}${first(r.broken, (b) => `${b.ask} page ${b.page} ${b.filmId} (${b.tests.join(', ')})`)}`,
    `picks the age rule refuses: ${r.refused.length}${first(r.refused, (b) => `${b.ask} page ${b.page} ${b.filmId}`)}`,
    `${countCards ? 'wrong number of cards' : 'pages without a card'}: ${r.cards.length}${first(r.cards, (c) => `${c.ask} page ${c.page} has ${c.cards}, not ${c.expected}`)}`,
    `requests under 18 that name a refused film: ${r.refusedSeeds}, answers that show a refused film: ${r.leaks.length}${first(r.leaks, (l) => `${l.ask} (${l.what})`)}`,
    checkPasses(r) ? 'PASS' : 'FAIL',
  ];
}

// ---------- the command ----------

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      guard: { type: 'boolean', default: false },
      check: { type: 'boolean', default: false },
      freeze: { type: 'boolean', default: false },
      without: { type: 'string', multiple: true, default: [] },
      'picks-only': { type: 'boolean', default: false },
      day: { type: 'string' },
      dir: { type: 'string' },
      out: { type: 'string' },
    },
  });
  if (!values.dir || [values.guard, values.check, values.freeze].filter(Boolean).length !== 1) throw new Error('usage: usability --guard | --check [--picks-only] [--day <YYYY-MM-DD>] [--out <file>] | --freeze, with --dir <catalogue> and [--without fame|eras|seeds]');
  const without = new Set(z.array(z.enum(PARTS)).parse(values.without));
  if (values.freeze && existsSync(K5_FILE)) throw new Error('k5.json is frozen: it is written once, before the engine changes');
  const { db, close } = await openDb(`pglite:${values.dir}`);
  try {
    if (values.freeze) {
      writeFileSync(K5_FILE, shortListsJson(await freezeShortLists(db)));
      console.log(`wrote ${K5_FILE}`);
    } else if (values.guard) {
      const touched = new Set(staying(touchedQueries(), without).map((q) => q.id));
      const file = readArms().find((a) => a.arm === GUARDED_ARM);
      if (!file) throw new Error(`${armPath(GUARDED_ARM)} is missing`);
      const frozen: Frozen = { file, top20: JSON.parse(readFileSync(top20Path(GUARDED_ARM), 'utf8')) as ArmTop20, k5: JSON.parse(readFileSync(K5_FILE, 'utf8')) as ShortLists };
      const differences = guardUsability(frozen, { ...(await freezeArm(db, GUARDED_ARM)), k5: await freezeShortLists(db) }, touched);
      console.log(guardLines(differences, touched).join('\n'));
      if (differences.forbidden.length) throw new Error('the guard differs outside the touched queries');
    } else {
      if (!(await originReady(db))) throw new Error('the countries and languages are not there yet: run `npm run setup -- --only origin`');
      if (!(await kindsReady(db))) throw new Error('the kinds of the films are not there yet: run `npm run setup -- --only kinds`');
      const today = dayOf(values.day) ?? requestDay();
      const rt = await createRuntime({ db, source: createPgSource(db, createScaleCache()), cookieSecret: randomBytes(32).toString('hex'), loadEmbedder: getEmbedder });
      const countCards = !values['picks-only'];
      const result = await runCheck(askSet(without, !countCards), appAnswers(rt, today), storedFacts(db, today), countCards);
      const body = { day: today, catalogVersion: rt.catalogVersion, without: [...without], countCards, pass: checkPasses(result), ...result };
      if (values.out) writeFileSync(values.out, `${JSON.stringify(body, null, 2)}\n`);
      const written = values.out ?? writeReport('usability-check', body);
      console.log([...checkLines(result, countCards), `wrote ${written}`].join('\n'));
      if (!body.pass) throw new Error('the check failed');
    }
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(main);
