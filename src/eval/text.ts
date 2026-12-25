/**
 * The typed-request evaluation: how the rules read people, titles, moods and the word list, on
 * labels fixed before the parser changed (`eval/text/*.jsonl`), and whether the golden, about and
 * age texts still parse as frozen (`eval/text/golden-parse.json`).
 *
 *   npm run eval:text                                 # the configured database
 *   npm run eval:text -- --dir data/pglite-full
 *   npm run eval:text -- --dir data/pglite-full --freeze   # rewrites golden-parse.json from the current parser
 *
 * X1 (blocking) people: every labelled surname and full name resolves to its person, and no other text to anyone.
 * X2 (blocking) titles, read as "like <phrase>": no wrong film, no series read as a film, at most
 *   one false seed among the phrases that are no title, at most three misses among the titles. A
 *   film label that names the film id (and its year, for the reader) counts only that film as right.
 *   The run also prints X2 with the films' alternate titles left out, for comparison. Texts typed
 *   alone (`whole-titles.jsonl`): no wrong film and no text that is no title read as one; misses are reported.
 * X3 (blocking) moods: no text keeps a mood outside its labels, and at least 18 of 42 keep a right one.
 * X4 (blocking) phrases: every phrase case parses to its expected applied and dropped words, era,
 *   release window, bounds, axis target, runtime and genres. Words such as "new" and "this year"
 *   are read on the day `REQUEST_DAY`.
 * X5 (blocking) bounds: on the catalog, every pick of every phrase case with a bound keeps it.
 * X6 (blocking) unread: "asdfgh" and "Norstein" read as nothing; no golden text and no text with a
 *   labelled mood does.
 * X7 (blocking) frozen parses: every golden, about and age text parses as frozen, except the
 *   changes `X7_ALLOWED` names.
 * X8 (reported) the cinephile requests: what was read and the top 5, or why there are no picks
 *   (a series, a "Did you mean" or unread text, as the API answers).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { isMain, runCli } from '../cli.ts';
import { getEmbedder } from '../data/embed/model.ts';
import { openDb, type Db } from '../db/client.ts';
import { releasedIn } from '../engine/fresh.ts';
import { AXES, MOOD_IDS } from '../engine/moods.ts';
import { recommend } from '../engine/recommend.ts';
import type { Axes, Candidate, MoodId, RecommendRequest } from '../engine/types.ts';
import { fromRoot } from '../paths.ts';
import { APPLIED_WORDS, catalogKnowsAWord, DROP_REASONS, parseText, unreadText, withReleaseBound, type AppliedWord, type DroppedPhrase, type ParseDeps, type ParsedText } from '../server/parse-text.ts';
import { textNames } from '../server/text-names.ts';
import { loadIndex, normalizeTitle, type SearchIndex } from '../server/search.ts';
import { buildProfile } from '../server/build-profile.ts';
import { loadAboutQueries } from './about.ts';
import { loadAgeQueries } from './age.ts';
import { GOLDEN_DIR, GOLDEN_SETS, loadGolden, parseJsonl, type GoldenSet } from './golden.ts';
import { loadEvalCatalog, REPORTS_DIR, writeReport, type EvalCatalog } from './run.ts';

export const TEXT_DIR = fromRoot('eval', 'text');
export const FROZEN_FILE = resolve(TEXT_DIR, 'golden-parse.json');
const K = 5;
/** The request day of the phrase cases, fixed so that "new" and "this year" keep one meaning. */
export const REQUEST_DAY = '2026-12-23';

const axis = z.enum(AXES as unknown as [keyof Axes, ...Array<keyof Axes>]);
const LABEL_SCHEMAS = {
  people: z.object({ text: z.string().min(1), expect: z.object({ name: z.string().min(1), role: z.enum(['director', 'actor']) }).strict().nullable() }).strict(),
  titles: z
    .object({
      phrase: z.string().min(1),
      expect: z.union([
        z.object({ film: z.string().min(1), id: z.string().regex(/^Q\d+$/).optional(), year: z.number().int().optional() }).strict(),
        z.object({ series: z.literal(true) }).strict(),
        z.object({ none: z.literal(true) }).strict(),
      ]),
    })
    .strict(),
  moods: z.object({ text: z.string().min(1), ok: z.array(z.enum(MOOD_IDS)) }).strict(),
  'whole-titles': z
    .object({
      text: z.string().min(1),
      expect: z.union([z.object({ film: z.string().min(1), id: z.string().regex(/^Q\d+$/), year: z.number().int() }).strict(), z.object({ none: z.literal(true) }).strict()]),
    })
    .strict(),
  phrases: z
    .object({
      text: z.string().min(1),
      expect: z
        .object({
          applied: z.array(z.enum(APPLIED_WORDS)).optional(),
          dropped: z.array(z.object({ phrase: z.string().optional(), reason: z.enum(DROP_REASONS), with: z.string().optional() }).strict()).optional(),
          /** The years the request is bound to; null for none. */
          era: z.object({ from: z.number().int(), to: z.number().int() }).strict().nullable().optional(),
          /** The release window the request is bound to on `REQUEST_DAY`; null for none. */
          release: z.object({ from: z.iso.date(), to: z.iso.date() }).strict().nullable().optional(),
          axisBounds: z.partialRecord(axis, z.object({ min: z.number().optional(), max: z.number().optional() }).strict()).optional(),
          axes: z.partialRecord(axis, z.number()).optional(),
          maxRuntimeMin: z.number().int().optional(),
          genres: z.array(z.string()).optional(),
          /** The genre buckets the request leaves out ("not a western"), in any order. */
          without: z.array(z.string()).optional(),
        })
        .strict(),
    })
    .strict(),
};
type LabelFile = keyof typeof LABEL_SCHEMAS;
export type TextLabels = { [F in LabelFile]: Array<z.infer<(typeof LABEL_SCHEMAS)[F]>> };
type PhraseExpect = TextLabels['phrases'][number]['expect'];

/** Parses one label file; a malformed line throws with the file and line. */
export function parseTextLabels<F extends LabelFile>(file: F, text: string): TextLabels[F] {
  return parseJsonl(text, LABEL_SCHEMAS[file] as z.ZodType, `eval/text/${file}.jsonl`) as TextLabels[F];
}

export function loadTextLabels(dir = TEXT_DIR): TextLabels {
  const read = <F extends LabelFile>(file: F) => parseTextLabels(file, readFileSync(resolve(dir, `${file}.jsonl`), 'utf8'));
  return { people: read('people'), titles: read('titles'), 'whole-titles': read('whole-titles'), moods: read('moods'), phrases: read('phrases') };
}

/** What the rules read from one text, as eval:text compares it with the labels. */
export interface Reading {
  moodId?: MoodId;
  person?: { name: string; role: 'director' | 'actor' };
  seedFilmId?: string;
  series?: { id: string; title: string };
  didYouMean?: { filmId: string; title: string };
  altTitle?: { filmId: string; title: string };
  applied: AppliedWord[];
  dropped: DroppedPhrase[];
  era?: { from: number; to: number };
  release?: { from: string; to: string };
  axisBounds?: Partial<Record<keyof Axes, { min?: number; max?: number }>>;
  axes?: Partial<Axes>;
  maxRuntimeMin?: number;
  genres: string[];
  /** The genre buckets the request leaves out (`withoutGenres`). */
  without: string[];
}

export function readingOf(parsed: ParsedText): Reading {
  const r = parsed.request;
  return {
    ...(r.moodId && { moodId: r.moodId }),
    ...(r.seed && { seedFilmId: r.seed.filmId }),
    ...(parsed.person && { person: { name: parsed.person.name, role: parsed.person.role } }),
    ...(parsed.series && { series: parsed.series }),
    ...(parsed.didYouMean && { didYouMean: { filmId: parsed.didYouMean.filmId, title: parsed.didYouMean.title } }),
    ...(parsed.altTitle && { altTitle: parsed.altTitle }),
    applied: parsed.applied ?? [],
    dropped: parsed.dropped ?? [],
    ...(r.years && { era: r.years }),
    ...(r.released && { release: r.released }),
    ...(r.axisBounds && { axisBounds: r.axisBounds }),
    ...(r.axisTarget && { axes: r.axisTarget }),
    ...(r.maxRuntimeMin != null && { maxRuntimeMin: r.maxRuntimeMin }),
    genres: r.genres ?? [],
    without: r.withoutGenres ?? [],
  };
}

/** JSON with object keys sorted, so that two readings compare by content, not by key order. */
export const canonical = (value: unknown): string =>
  JSON.stringify(value, (_k, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));

/** A frozen parse: every request field but the query vector, the recency word, and the text that was embedded. */
export type ParseSummary = Record<string, unknown>;

export function parseSummary(parsed: ParsedText): ParseSummary {
  return JSON.parse(JSON.stringify({ ...parsed.request, queryVector: undefined, recency: parsed.recency, rest: parsed.rest })) as ParseSummary;
}

/**
 * The changes to a frozen parse that the word list makes on purpose: a pace bound on the texts
 * with "slow" or "slow-burn"; "under 100 minutes" is 99 in q28; "noir" sets no tone target and, being no mood cue, keeps no mood.
 */
export const X7_ALLOWED: ReadonlyArray<{ id: string; field: string }> = [
  ...['main/q25', 'main/q26', 'main/q33', 'relevance/r02', 'about/paranoia'].map((id) => ({ id, field: 'axisBounds' })),
  { id: 'main/q28', field: 'maxRuntimeMin' },
  ...['about/noir', 'age/noir'].flatMap((id) => [
    { id, field: 'axisTarget.tone' },
    { id, field: 'moodId' },
  ]),
];

/** A summary without the allowed fields of one text; a dotted field drops one key of an object field. */
function withoutAllowed(summary: ParseSummary | undefined, fields: readonly string[]): ParseSummary | undefined {
  if (!summary) return undefined;
  const out = structuredClone(summary);
  for (const f of fields) {
    const [field, key] = f.split('.') as [string, string | undefined];
    if (!key) delete out[field];
    else if (out[field] && typeof out[field] === 'object') {
      delete (out[field] as Record<string, unknown>)[key];
      if (Object.keys(out[field] as object).length === 0) delete out[field];
    }
  }
  return out;
}

/** The fields whose parse differs from the frozen one, by text id; a text missing on either side is one difference. */
export function compareParses(frozen: Record<string, ParseSummary>, current: Record<string, ParseSummary>, allowed = X7_ALLOWED): Array<{ id: string; field: string }> {
  const out: Array<{ id: string; field: string }> = [];
  for (const id of [...new Set([...Object.keys(frozen), ...Object.keys(current)])].sort()) {
    const fields = allowed.filter((a) => a.id === id).map((a) => a.field);
    const [a, b] = [withoutAllowed(frozen[id], fields), withoutAllowed(current[id], fields)];
    if (!a || !b) {
      out.push({ id, field: a ? 'missing' : 'new' });
      continue;
    }
    for (const field of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      if (canonical(a[field]) !== canonical(b[field])) out.push({ id, field });
    }
  }
  return out;
}

/** The typed texts of the golden sets and of the about and age queries, by `<set>/<id>`. */
export function frozenTexts(): Array<{ id: string; text: string }> {
  const golden = (Object.keys(GOLDEN_SETS) as GoldenSet[]).flatMap((set) =>
    loadGolden(GOLDEN_DIR, set).queries.flatMap((q) => (q.kind === 'text' && q.text ? [{ id: `${set}/${q.id}`, text: q.text }] : [])),
  );
  const explicit = (name: string, qs: ReturnType<typeof loadAgeQueries>) => qs.flatMap((q) => (q.kind === 'explicit' ? [{ id: `${name}/${q.id}`, text: q.text }] : []));
  return [...golden, ...explicit('about', loadAboutQueries()), ...explicit('age', loadAgeQueries())];
}

/** The requests the cinephile critic typed (reported only). */
export const CINEPHILE = [
  'slow-burn 1970s paranoia thriller',
  'like Arrival but lighter and shorter',
  'Kubrick',
  'Iranian new wave',
  'French heist film',
  'rainy Sunday, melancholic, not depressing',
  'sci fi movei about time travle',
  'quiet slow explosive action film under 80 min',
  'noir',
  'Le Salaire de la peur',
  'horror',
  'like Stalker but under 100 min',
  'films by Andrei Tarkovsky',
  'Wong Kar-wai romance',
  'Ozu',
  'a slow crime series like The Wire',
];

/** The index with no film's alternate titles: what the title rule read before it knew them. */
export const withoutAltKeys = (index: SearchIndex): SearchIndex => ({ ...index, titles: index.titles.map((e) => ({ ...e, alts: [] })) });

const fold = (s: string) => normalizeTitle(s);
type Count = { checked: number; passed: number };

/** The bounds a phrase case asks for, from its label: its axis bounds, era, release window and left-out genres, and those its applied words imply. */
export function labelBounds(e: PhraseExpect): { axisBounds: NonNullable<PhraseExpect['axisBounds']>; era?: { from: number; to: number }; release?: { from: string; to: string }; without: string[] } | null {
  const axisBounds = structuredClone(e.axisBounds ?? {});
  const bound = (a: keyof Axes, side: 'min' | 'max') => ((axisBounds[a] ??= {})[side] = 0.5);
  for (const word of e.applied ?? []) {
    if (word === 'slow') bound('pace', 'max');
    if (word === 'fast') bound('pace', 'min');
    if (word === 'not_dark') bound('tone', 'max');
  }
  const without = [...new Set([...(e.applied?.includes('not_scary') ? ['horror'] : []), ...(e.without ?? [])])];
  return Object.keys(axisBounds).length || e.era || e.release || without.length ? { axisBounds, ...(e.era && { era: e.era }), ...(e.release && { release: e.release }), without } : null;
}

export function keepsBounds(c: Candidate, b: NonNullable<ReturnType<typeof labelBounds>>): boolean {
  if (c.genres.some((g) => b.without.includes(g))) return false;
  if (b.era && (c.year == null || c.year < b.era.from || c.year > b.era.to)) return false;
  if (b.release && !releasedIn(c.releaseDate, b.release)) return false;
  for (const [a, { min, max } = {}] of Object.entries(b.axisBounds) as Array<[keyof Axes, { min?: number; max?: number } | undefined]>) {
    const v = c.mood?.axes[a];
    if (v == null || (min != null && v < min) || (max != null && v > max)) return false;
  }
  return true;
}

/** True when a phrase reading has every field its label expects. */
export function phraseHolds(r: Reading, e: PhraseExpect): boolean {
  const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
  if (e.applied && !same([...r.applied].sort(), [...e.applied].sort())) return false;
  if (e.dropped && (r.dropped.length !== e.dropped.length || e.dropped.some((d, i) => Object.entries(d).some(([k, v]) => r.dropped[i]![k as keyof Reading['dropped'][number]] !== v)))) return false;
  if (e.era !== undefined && !same(r.era ?? null, e.era)) return false;
  if (e.release !== undefined && !same(r.release ?? null, e.release)) return false;
  if (e.axisBounds && !same(r.axisBounds ?? {}, e.axisBounds)) return false;
  if (e.axes && !same(r.axes ?? {}, e.axes)) return false;
  if (e.maxRuntimeMin != null && r.maxRuntimeMin !== e.maxRuntimeMin) return false;
  if (e.genres && !same(r.genres, e.genres)) return false;
  if (e.without && !same([...r.without].sort(), [...e.without].sort())) return false;
  return true;
}

type TitleCounts = { right: number; titled: number; untitled: number; wrong: string[]; seriesAsFilm: string[]; falseSeeds: string[]; misses: string[]; didYouMean: Count; didYouMeanOnNone: string[] };
/** The texts typed alone: the film each reads as, against its label. */
type WholeTitleCounts = { right: number; titled: number; untitled: number; wrong: string[]; falseTitles: string[]; misses: string[] };

export interface TextReport {
  catalogVersion: string;
  people: { surnames: Count; fullNames: Count; falsePeople: Count; misses: string[] };
  titles: TitleCounts;
  /** X2 with the alternate titles left out (report only); absent when the caller gives no such deps. */
  titlesWithoutAlt?: TitleCounts;
  wholeTitles: WholeTitleCounts;
  moods: { right: number; wrong: string[]; droppedAcceptable: string[]; rightlyNone: number; total: number };
  phrases: { passed: number; total: number; failed: string[] };
  bounds: { picks: Count; cases: number; failed: string[] };
  unread: { labelled: Array<{ text: string; unread: boolean }>; golden: Count; moods: Count; read: string[] };
  frozen: { texts: number; changed: Array<{ id: string; field: string }> };
  cinephile: Array<{ text: string; reading: Reading & { semantic?: true; unclear?: true }; top: string[] }>;
  x: Record<'x1' | 'x2' | 'x3' | 'x4' | 'x5' | 'x6' | 'x7', boolean>;
}

/** Runs every label case through the parser and the engine and computes X1-X8. */
export async function runTextEval(catalog: EvalCatalog, db: Db, deps: ParseDeps, frozen: Record<string, ParseSummary>, noAltDeps?: ParseDeps): Promise<TextReport> {
  const parse = (text: string) => parseText(text, deps);
  const title = (id: string) => catalog.info.get(id)?.title ?? id;
  const profile = buildProfile([], new Map());
  const picks = async (request: Partial<RecommendRequest>) =>
    (await recommend({ request: { ...request, k: K }, profile, catalogVersion: catalog.catalogVersion }, { source: catalog.source })).items.map((i) => catalog.byId.get(i.filmId)!);
  const labels = loadTextLabels();

  const people = { surnames: { checked: 0, passed: 0 }, fullNames: { checked: 0, passed: 0 }, falsePeople: { checked: 0, passed: 0 }, misses: [] as string[] };
  for (const l of labels.people) {
    const { person } = readingOf(await parse(l.text));
    const count = l.expect == null ? people.falsePeople : l.text.trim().includes(' ') || l.text !== l.text.trim() ? people.fullNames : people.surnames;
    const ok = l.expect == null ? person == null : person != null && fold(person.name) === fold(l.expect.name) && person.role === l.expect.role;
    count.checked++;
    if (ok) count.passed++;
    else people.misses.push(`${l.text} -> ${person ? `${person.name} (${person.role})` : 'none'}`);
  }

  const countTitles = async (read: (text: string) => Promise<ParsedText>): Promise<TitleCounts> => {
    const titles: TitleCounts = { right: 0, titled: 0, untitled: 0, wrong: [], seriesAsFilm: [], falseSeeds: [], misses: [], didYouMean: { checked: 0, passed: 0 }, didYouMeanOnNone: [] };
    for (const l of labels.titles) {
      const r = readingOf(await read(`like ${l.phrase}`));
      const seed = r.seedFilmId ? title(r.seedFilmId) : null;
      if ('none' in l.expect) {
        titles.untitled++;
        if (seed || r.series) titles.falseSeeds.push(`${l.phrase} -> ${seed ?? r.series!.title}`);
        if (r.didYouMean) titles.didYouMeanOnNone.push(`${l.phrase} -> ${r.didYouMean.title}`);
        continue;
      }
      titles.titled++;
      if ('series' in l.expect) {
        if (r.series) titles.right++;
        else if (seed) titles.seriesAsFilm.push(`${l.phrase} -> ${seed}`);
        else titles.misses.push(l.phrase);
        continue;
      }
      const want = l.expect.film;
      const wantId = l.expect.id;
      if (seed && (wantId ? r.seedFilmId === wantId : fold(seed) === fold(want))) titles.right++;
      else if (seed || r.series) titles.wrong.push(`${l.phrase} -> ${seed ? `${seed}${wantId ? ` (${catalog.info.get(r.seedFilmId!)?.year ?? '?'}, ${r.seedFilmId})` : ''}` : r.series!.title}`);
      else {
        titles.misses.push(l.phrase);
        titles.didYouMean.checked++;
        if (r.didYouMean && fold(r.didYouMean.title) === fold(want)) titles.didYouMean.passed++;
      }
    }
    return titles;
  };
  const titles = await countTitles(parse);
  const titlesWithoutAlt = noAltDeps ? await countTitles((text) => parseText(text, noAltDeps)) : undefined;

  const wholeTitles: WholeTitleCounts = { right: 0, titled: 0, untitled: 0, wrong: [], falseTitles: [], misses: [] };
  for (const l of labels['whole-titles']) {
    const read = (await parse(l.text)).altTitle;
    if ('none' in l.expect) {
      wholeTitles.untitled++;
      if (read) wholeTitles.falseTitles.push(`${l.text} -> ${read.title}`);
      continue;
    }
    wholeTitles.titled++;
    if (read?.filmId === l.expect.id) wholeTitles.right++;
    else if (read) wholeTitles.wrong.push(`${l.text} -> ${read.title} (${read.filmId})`);
    else wholeTitles.misses.push(l.text);
  }

  const moods = { right: 0, wrong: [] as string[], droppedAcceptable: [] as string[], rightlyNone: 0, total: labels.moods.length };
  for (const l of labels.moods) {
    const { moodId } = readingOf(await parse(l.text));
    if (moodId && l.ok.includes(moodId)) moods.right++;
    else if (moodId) moods.wrong.push(`${l.text} -> ${moodId}`);
    else if (l.ok.length) moods.droppedAcceptable.push(l.text);
    else moods.rightlyNone++;
  }

  const phrases = { passed: 0, total: labels.phrases.length, failed: [] as string[] };
  const bounds = { picks: { checked: 0, passed: 0 }, cases: 0, failed: [] as string[] };
  for (const l of labels.phrases) {
    const parsed = withReleaseBound(await parse(l.text), REQUEST_DAY);
    const r = readingOf(parsed);
    if (phraseHolds(r, l.expect)) phrases.passed++;
    else phrases.failed.push(`${l.text}: ${JSON.stringify({ applied: r.applied, dropped: r.dropped, era: r.era, release: r.release, axisBounds: r.axisBounds, axes: r.axes, maxRuntimeMin: r.maxRuntimeMin, genres: r.genres })}`);
    const b = labelBounds(l.expect);
    if (!b) continue;
    bounds.cases++;
    for (const c of await picks(parsed.request)) {
      bounds.picks.checked++;
      if (keepsBounds(c, b)) bounds.picks.passed++;
      else bounds.failed.push(`${l.text}: ${title(c.id)} (${c.year ?? '?'})`);
    }
  }

  const unread = async (text: string) => unreadText({ source: catalog.source, knowsWord: (words) => catalogKnowsAWord(db, words) }, text, (await parse(text)).request);
  const texts = frozenTexts();
  const goldenTexts = [...new Set(texts.filter((t) => !t.id.startsWith('about/') && !t.id.startsWith('age/')).map((t) => t.text))];
  const cueTexts = labels.moods.filter((l) => l.ok.length > 0).map((l) => l.text);
  const unreadCase = { labelled: [] as Array<{ text: string; unread: boolean }>, golden: { checked: 0, passed: 0 }, moods: { checked: 0, passed: 0 }, read: [] as string[] };
  for (const text of ['asdfgh', 'Norstein']) unreadCase.labelled.push({ text, unread: await unread(text) });
  for (const [list, count] of [[goldenTexts, unreadCase.golden], [cueTexts, unreadCase.moods]] as const) {
    for (const text of list) {
      count.checked++;
      if (await unread(text)) unreadCase.read.push(text);
      else count.passed++;
    }
  }

  const current: Record<string, ParseSummary> = {};
  for (const t of texts) current[t.id] = parseSummary(await parse(t.text));
  const changed = compareParses(frozen, current);

  const cinephile = [];
  for (const text of CINEPHILE) {
    const parsed = await parse(text);
    const unclear = !parsed.series && !parsed.didYouMean && (await unread(text));
    const answered = !parsed.series && !parsed.didYouMean && !unclear;
    const top = answered ? (await picks(parsed.request)).map((c) => `${title(c.id)} (${c.year ?? '?'})`) : [];
    cinephile.push({ text, reading: { ...readingOf(parsed), ...(parsed.semantic && { semantic: true as const }), ...(unclear && { unclear: true as const }) }, top });
  }

  // A count with nothing checked holds nothing: an empty answer fails the property.
  const all = (c: Count) => c.checked > 0 && c.passed === c.checked;
  return {
    catalogVersion: catalog.catalogVersion,
    people,
    titles,
    ...(titlesWithoutAlt && { titlesWithoutAlt }),
    wholeTitles,
    moods,
    phrases,
    bounds,
    unread: unreadCase,
    frozen: { texts: texts.length, changed },
    cinephile,
    x: {
      x1: all(people.surnames) && all(people.fullNames) && all(people.falsePeople),
      x2:
        titles.wrong.length === 0 &&
        titles.seriesAsFilm.length === 0 &&
        titles.falseSeeds.length <= 1 &&
        titles.misses.length <= 3 &&
        wholeTitles.wrong.length === 0 &&
        wholeTitles.falseTitles.length === 0,
      x3: moods.wrong.length === 0 && moods.right >= 18,
      x4: phrases.passed === phrases.total,
      x5: all(bounds.picks),
      x6: unreadCase.labelled.every((u) => u.unread) && all(unreadCase.golden) && all(unreadCase.moods),
      x7: changed.length === 0,
    },
  };
}

const n = (c: Count) => `${c.passed}/${c.checked}`;
const list = (xs: readonly string[]) => (xs.length ? `: ${xs.join('; ')}` : '');

/** A reading as its Understood chips: the fields it has, without the empty ones. */
const chips = (r: TextReport['cinephile'][number]['reading']) =>
  Object.entries(r)
    .filter(([, v]) => !(Array.isArray(v) && v.length === 0))
    .map(([k, v]) => `${k}=${typeof v === 'object' ? canonical(v) : String(v)}`)
    .join(' ');

/** The X table: one line per property with its numbers and verdict, the failing cases, then the cinephile requests. */
export function formatTextTable(r: TextReport): string {
  const v = (ok: boolean) => (ok ? 'ok' : 'FAIL');
  const t = r.titles;
  const w = r.titlesWithoutAlt;
  const a = r.wholeTitles;
  const lines = [
    `X1 people     surnames ${n(r.people.surnames)}, full names ${n(r.people.fullNames)}, no person ${n(r.people.falsePeople)}  ${v(r.x.x1)}${list(r.people.misses)}`,
    `X2 titles     right ${t.right}/${t.titled}, wrong ${t.wrong.length}, series as film ${t.seriesAsFilm.length}, false seeds ${t.falseSeeds.length}/${t.untitled}, misses ${t.misses.length}, did you mean ${n(t.didYouMean)}  ${v(r.x.x2)}${list([...t.wrong, ...t.seriesAsFilm, ...t.falseSeeds.map((s) => `false seed ${s}`), ...t.misses.map((m) => `missed ${m}`)])}${t.didYouMeanOnNone.length ? ` (did you mean on no title: ${t.didYouMeanOnNone.join('; ')})` : ''}`,
    ...(w ? [`   without alternate titles: right ${w.right}/${w.titled}, wrong ${w.wrong.length}, series as film ${w.seriesAsFilm.length}, false seeds ${w.falseSeeds.length}/${w.untitled}, misses ${w.misses.length}${list([...w.wrong, ...w.seriesAsFilm, ...w.falseSeeds.map((s) => `false seed ${s}`)])}`] : []),
    `   typed alone: right ${a.right}/${a.titled}, wrong ${a.wrong.length}, false titles ${a.falseTitles.length}/${a.untitled}, misses ${a.misses.length}${list([...a.wrong, ...a.falseTitles.map((s) => `false title ${s}`), ...a.misses.map((m) => `missed ${m}`)])}`,
    `X3 moods      right ${r.moods.right}/${r.moods.total}, wrong ${r.moods.wrong.length}, dropped though acceptable ${r.moods.droppedAcceptable.length}, rightly none ${r.moods.rightlyNone}  ${v(r.x.x3)}${list(r.moods.wrong)}`,
    `X4 phrases    ${r.phrases.passed}/${r.phrases.total}  ${v(r.x.x4)}${list(r.phrases.failed)}`,
    `X5 bounds     ${n(r.bounds.picks)} picks of ${r.bounds.cases} bound cases  ${v(r.x.x5)}${list(r.bounds.failed.slice(0, 10))}`,
    `X6 unread     ${r.unread.labelled.map((u) => `${u.text} ${u.unread ? 'unread' : 'READ'}`).join(', ')}; golden read ${n(r.unread.golden)}, mood texts read ${n(r.unread.moods)}  ${v(r.x.x6)}${list(r.unread.read)}`,
    `X7 frozen     ${r.frozen.texts - new Set(r.frozen.changed.map((c) => c.id)).size}/${r.frozen.texts} unchanged  ${v(r.x.x7)}${list(r.frozen.changed.map((c) => `${c.id} ${c.field}`))}`,
    'X8 cinephile (report only)',
    ...r.cinephile.map((c) => `  ${c.text} | ${chips(c.reading)} | ${c.top.join(', ') || 'no picks'}`),
  ];
  return lines.join('\n');
}

const REASONS: Record<keyof TextReport['x'], (r: TextReport) => string> = {
  x1: (r) => `${r.people.misses.length} people cases wrong`,
  x2: (r) =>
    `wrong ${r.titles.wrong.length}, series as film ${r.titles.seriesAsFilm.length}, false seeds ${r.titles.falseSeeds.length}, misses ${r.titles.misses.length}; typed alone: wrong ${r.wholeTitles.wrong.length}, false titles ${r.wholeTitles.falseTitles.length}`,
  x3: (r) => `wrong ${r.moods.wrong.length}, right ${r.moods.right}`,
  x4: (r) => `${r.phrases.total - r.phrases.passed} phrase cases wrong`,
  x5: (r) => `${r.bounds.picks.checked - r.bounds.picks.passed} picks out of bounds`,
  x6: (r) => `${r.unread.read.length + r.unread.labelled.filter((u) => !u.unread).length} texts read wrong`,
  x7: (r) => `${r.frozen.changed.length} frozen fields changed`,
};

/** The gate line: `text X1-X7: OK`, else throws `text: FAIL X<n> (<reason>)` for each failure. */
export function checkTextProperties(r: TextReport): string {
  const failed = (Object.keys(r.x) as Array<keyof TextReport['x']>).filter((x) => !r.x[x]);
  if (failed.length) throw new Error(`text: FAIL ${failed.map((x) => `${x.toUpperCase()} (${REASONS[x](r)})`).join(', ')}`);
  return 'text X1-X7: OK';
}

export const loadFrozen = (file = FROZEN_FILE): Record<string, ParseSummary> => JSON.parse(readFileSync(file, 'utf8')) as Record<string, ParseSummary>;

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { dir: { type: 'string' }, freeze: { type: 'boolean', default: false } } });
  const { db, close } = await openDb(values.dir ? `pglite:${values.dir}` : undefined);
  try {
    const index = await loadIndex(db);
    const embedder = await getEmbedder();
    const deps: ParseDeps = { embedder, names: textNames(index) };
    if (values.freeze) {
      const out: Record<string, ParseSummary> = {};
      for (const t of frozenTexts()) out[t.id] = parseSummary(await parseText(t.text, deps));
      writeFileSync(FROZEN_FILE, `${JSON.stringify(out, null, 1)}\n`);
      console.log(`froze ${Object.keys(out).length} parses: eval/text/golden-parse.json`);
      return;
    }
    const report = await runTextEval(await loadEvalCatalog(db), db, deps, loadFrozen(), { embedder, names: textNames(withoutAltKeys(index)) });
    console.log(formatTextTable(report));
    const file = writeReport('text', report);
    console.log(`report: ${file.slice(resolve(REPORTS_DIR, '..', '..').length + 1)}`);
    console.log(checkTextProperties(report));
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(main);
