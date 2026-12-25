import { sql } from 'drizzle-orm';
import { QUERY_PREFIX, type Embedder } from '../data/embed/model.ts';
import type { Db } from '../db/client.ts';
import { NO_FILTERS } from '../engine/filters.ts';
import { freshWindow } from '../engine/fresh.ts';
import { MOOD_GENRES, MOODS } from '../engine/moods.ts';
import type { Axes, CandidateSource, Company, MoodId, RecommendRequest, SeedModifier } from '../engine/types.ts';
import { dot, meanUnit } from '../engine/vector.ts';
import { textArray } from './candidates.ts';
import type { TextNames, TitleHit } from './text-names.ts';
import { GENRE_THEME_IDS, type GenreTheme } from './theme-ids.ts';

/** "short" with no number means at most this many minutes. */
export const SHORT_MIN = 100;
/** The nearest mood is used only when it beats the second-best by this cosine margin. */
export const MOOD_MARGIN = 0.02;

/** The rule words a request can apply, shown back in Understood. */
export const APPLIED_WORDS = ['slow', 'fast', 'not_dark', 'not_scary'] as const;
export type AppliedWord = (typeof APPLIED_WORDS)[number];
/** Why a phrase the rules understood sets nothing. */
export const DROP_REASONS = ['needs_film', 'conflict', 'not_supported', 'series', 'no_title'] as const;
export type DropReason = (typeof DROP_REASONS)[number];
/** A phrase the rules understood and left out; `with` names the earlier word a conflicting one loses to. */
export interface DroppedPhrase {
  phrase: string;
  reason: DropReason;
  with?: string;
}

/** When the wanted films came out: a typed year, or a word that only the request day turns into dates (`withReleaseBound`). */
export type Recency = 'new' | 'this_year' | 'last_year' | number;

export interface ParsedText {
  request: Partial<Omit<RecommendRequest, 'k'>>;
  /** Text left after the rules, embedded into `queryVector` when it carries content. */
  rest: string;
  /** The rule words the request applies, in reading order; absent when none. */
  applied?: AppliedWord[];
  /** The phrases the rules understood and left out; absent when none. */
  dropped?: DroppedPhrase[];
  /** The recency word or the year the text names; absent when none. */
  recency?: Recency;
  /** The embedded text has words no rule reads: the picks also rank by their meaning. */
  semantic?: true;
  /** The person the text names; their films are the request's `onlyIds`. */
  person?: { id: string; name: string; role: 'director' | 'actor' };
  /** The seed phrase names a series: picks cover films only, so there are none. */
  series?: { id: string; title: string };
  /** The seed phrase names no title but is spelled close to a film: no picks, only the offer. */
  didYouMean?: { phrase: string; filmId: string; title: string };
  /** The whole text is this film's original or alternate title: it reads as the film's own title. */
  altTitle?: { filmId: string; title: string };
  /** The films whose titles hold a year or a "new" of the text, so it is no date ("Death Race 2000"); absent when none. */
  datedTitles?: string[];
}

export interface ParseDeps {
  embedder: Embedder;
  /** The titles and people the text can name. */
  names: TextNames;
}

const WORD_NUMBERS: Record<string, number> = { an: 1, a: 1, one: 1, two: 2, three: 3 };
const RUNTIME_RE =
  /\b(?:under|less than|at most|no more than|up to|within|max(?:imum)?|shorter than|below)\s+(\d+(?:\.\d+)?|an?|one|two|three)\s*(minutes?|mins?|hours?|hrs?|h)\b/i;
const SHORT_RE = /\bshort\b/i;
const COMPANY_RULES: Array<[Company, RegExp]> = [
  ['kids', /\b(?:with (?:the |my |our )?(?:kids|children)|for (?:the )?kids|kid-friendly|family[- ]friendly|family(?: night| film| movie)?)\b/i],
  ['couple', /\b(?:for two|for the two of us|date(?: night)?|couple|with my (?:partner|girlfriend|boyfriend|wife|husband))\b/i],
  ['solo', /\b(?:alone|by myself|on my own|solo)\b/i],
];
/** Asking for a documentary lets documentaries in; the word stays in the embedded text. */
const DOCUMENTARY_RE = /\b(?:documentar(?:y|ies)|docs?)\b/i;
/** Asking for lesser-known films swaps the popularity and novelty weights. */
const LESSER_KNOWN_RE = /\b(?:lesser[- ]known|little[- ]known|hidden gems?|obscure|underrated|under the radar)\b/i;
/** Words in free text that name a genre bucket: a topic, not a mood. */
const TEXT_GENRES: Array<[RegExp, string]> = [
  [/\bhorror\b/i, 'horror'],
  [/\bwar\b|\bsoldiers?\b/i, 'war'],
  [/\bsports?\b/i, 'sport'],
  [/\bmusic(?:al)?s?\b/i, 'music'],
  [/\bdocumentar(y|ies)\b/i, 'documentary'],
  [/\bheist\b|\bcrime\b|\bgangsters?\b/i, 'crime'],
  [/\bcourtroom\b|\btrial\b|\bdrama\b/i, 'drama'],
  [/\bspace\b|\bsci[- ]?fi\b|\bscience fiction\b/i, 'science_fiction'],
  [/\bfunny\b|\bcomed(y|ies)\b/i, 'comedy'],
  [/\broman(ce|tic)\b/i, 'romance'],
  [/\bthrillers?\b/i, 'thriller'],
  [/\badventure\b|\broad trip\b/i, 'adventure'],
  [/\bmyster(y|ies)\b/i, 'mystery'],
  [/\bwesterns?\b/i, 'western'],
  [/\bfantasy\b/i, 'fantasy'],
];

/** Every genre bucket a free-text request can name. */
export const TEXT_GENRE_BUCKETS = [...new Set(TEXT_GENRES.map(([, b]) => b))];

/** Genre buckets named in the text. */
export const textGenres = (text: string) => TEXT_GENRES.filter(([re]) => re.test(text)).map(([, b]) => b);

/** Genre themes the text can name that `TEXT_GENRES` leaves out, so they never become a genre filter. */
const NAMED_ONLY: Array<[RegExp, GenreTheme]> = [
  [/\baction\b/i, 'action'],
  [/\banimat(?:ed|ion)\b|\bcartoons?\b|\banime\b/i, 'animation'],
];

/** The genre themes a text names, in theme order. They lift a never genre and filter nothing. */
export function namedGenres(text: string): GenreTheme[] {
  const named = new Set([...textGenres(text), ...NAMED_ONLY.filter(([re]) => re.test(text)).map(([, g]) => g)]);
  return GENRE_THEME_IDS.filter((g) => named.has(g));
}

const MODIFIER_RE = /\b(lighter|darker|shorter|faster|newer)\b/gi;
/** "like <title>" or "similar to <title>"; "like" as a verb ("I'd like", "I feel like") starts no seed. */
const SEED_RE = /(?<!(?:\b(?:i|we|you|would|feel|feels|feeling)|['’]d)\s+)\b(?:like|similar to)\s+([^,.;!?]+)/i;
/** Words that may start a new clause after a title. */
const CLAUSE_RE = /\s+(?:but|and|with|under|less|for|in|that|which|only|please)\b.*$/i;
/**
 * Words that only join a seed to its modifiers ("but a bit lighter and shorter"). Once a seed
 * is found they carry no request of their own, so they are dropped from the embedded text.
 */
const JOINERS = ['but', 'and', 'or', 'yet', 'though', 'still', 'also', 'just', 'only'];
const CONNECTIVES = new Set([...JOINERS, 'a', 'an', 'the', 'bit', 'little', 'slightly', 'somewhat', 'much', 'more', 'lot', 'way', 'even', 'than', 'it', 'one']);
const words = (text: string) => text.split(/\s+/).filter((w) => w !== '');
const NONE: ReadonlySet<string> = new Set();
const dropConnectives = (text: string, also = NONE) =>
  words(text)
    .filter((w) => {
      const bare = w.toLowerCase().replace(/[^a-z]/g, '');
      return bare !== '' && !CONNECTIVES.has(bare) && !FILLER.has(bare) && !also.has(bare);
    })
    .join(' ');
/** Drops joining words from the end of a title candidate: "Arrival but" gives "Arrival". */
function trimTitle(title: string): string {
  const ws = words(title);
  while (ws.length > 1 && JOINERS.includes(ws.at(-1)!.toLowerCase())) ws.pop();
  return ws.join(' ');
}

interface SeedPhrase {
  /** Title candidates, the longest first. */
  titles: string[];
  modifiers: SeedModifier[];
  /** The text left once `title` is the seed: no seed phrase, no modifiers, no connective or filler words. */
  rest(title: string): string;
}

/**
 * A phrase after "like" that may be a title: a capital letter, or a word no rule reads. "like a
 * western" or "like a cozy film" asks for a genre or a mood, not a film called "Western".
 */
const mayBeTitle = (phrase: string) => /\p{Lu}/u.test(phrase) || otherWords(phrase).length > 0;

/**
 * Finds "like <title>" or "similar to <title>". Modifiers anywhere in the text belong to the
 * seed and are taken out before the title is read, so "Arrival but lighter" cannot swallow
 * "lighter" into the title.
 */
function parseSeed(text: string): SeedPhrase | null {
  if (!SEED_RE.test(text)) return null;
  const modifiers = [...new Set([...text.matchAll(MODIFIER_RE)].map((m) => m[1]!.toLowerCase() as SeedModifier))].sort();
  const cleaned = text.replace(MODIFIER_RE, ' ').replace(/\s+/g, ' ').trim();
  const seed = cleaned.match(SEED_RE);
  if (!seed) return null;
  const full = trimTitle(seed[1]!.trim());
  const clipped = trimTitle(full.replace(CLAUSE_RE, '').trim());
  const titles = [full, clipped].filter((t, i, all) => t && all.indexOf(t) === i && mayBeTitle(t));
  if (titles.length === 0) return null;
  return {
    titles,
    modifiers,
    rest(title) {
      const tail = seed[1]!.trim().slice(title.length);
      const left = cleaned.slice(0, seed.index) + ' ' + tail + ' ' + cleaned.slice(seed.index! + seed[0].length);
      return dropConnectives(left.replace(/^[\s,;]+|[\s,;]+$/g, ''));
    },
  };
}

const FILLER = new Set(['a', 'an', 'the', 'film', 'movie', 'something', 'me', 'i', 'want', 'watch', 'to', 'tonight', 'please', 'some', 'show', 'give', 'find', 'one', 'with', 'for']);

const cut = (text: string, match: RegExpMatchArray) => (text.slice(0, match.index) + ' ' + text.slice(match.index! + match[0].length)).replace(/\s+/g, ' ').trim();

const DECADE_WORDS: Record<string, number> = { thirties: 1930, forties: 1940, fifties: 1950, sixties: 1960, seventies: 1970, eighties: 1980, nineties: 1990 };
/**
 * A decade: "1970s" (1920s to 2020s), "'70s" ('20s to '90s), "70s" (30s to 90s, 00s, 10s) or
 * "seventies". After "her", "his", "my" and the like it is an age ("a woman in her 30s"), not a decade.
 */
const ERA_RE = /(?<!\b(?:her|his|my|their|your|our)\s+)(?<![\w'’])(?:(19[2-9]0|20[0-2]0)s|['’]([2-9]0)s|['’]?(00|10|[3-9]0)s|(thirties|forties|fifties|sixties|seventies|eighties|nineties))\b/i;

/** The years of the decade a text names, or null. Two-digit decades are the 1900s, except 00s and 10s. */
export function readEra(text: string): { from: number; to: number } | null {
  const m = text.match(ERA_RE);
  if (!m) return null;
  const two = m[2] ?? m[3];
  const from = m[1] ? Number(m[1]) : two ? (two === '00' || two === '10' ? 2000 : 1900) + Number(two) : DECADE_WORDS[m[4]!.toLowerCase()]!;
  return { from, to: from + 9 };
}

const SERIES_RE = /\b(?:tv series|tv shows?|miniseries|series)\b/gi;

/** The first phrase, longest first, that `look` finds a title for. */
function firstHit(phrases: readonly string[], look: (phrase: string) => TitleHit | null): { phrase: string; hit: TitleHit } | null {
  for (const phrase of phrases) {
    const hit = look(phrase);
    if (hit) return { phrase, hit };
  }
  return null;
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Where the catalog title of the text's seed phrase stands in the text, or null. */
function titleSpan(text: string, names: TextNames): [number, number] | null {
  const seed = parseSeed(text);
  const found = seed && firstHit(seed.titles, (t) => names.title(t));
  const m = found && text.match(new RegExp(words(found.phrase).map(escapeRegExp).join('\\s+'), 'i'));
  return m ? [m.index!, m.index! + m[0].length] : null;
}

/** A seed phrase that reads as a title the catalog lacks: a capitalised word, and no genre, feel or mood word. */
const looksLikeTitle = (phrase: string) => /\p{Lu}/u.test(phrase) && namedGenres(phrase).length === 0 && !wordAxes(phrase) && !MOOD_CUE_RE.test(phrase);
const SHORTER_RE = /\bshorter\b/i;
const NEWER_RE = /\bnewer\b/i;

/**
 * Applies the rules for runtime, company, era, seed and modifiers; returns the rest of the text.
 * Without a seed, "shorter" asks for a short film and "newer" has nothing to compare with.
 * Series words are read and left out: picks are films.
 */
export function parseRules(text: string, names: TextNames): ParsedText {
  let rest = text.trim();
  const out: ParsedText['request'] = {};
  const answer: Pick<ParsedText, 'series' | 'didYouMean'> = {};
  const dropped: DroppedPhrase[] = [];

  // A rule word inside a catalog title ("like The Big Short", "like Home Alone", "like The Family Man") is part of the title.
  let title = titleSpan(rest, names);
  const outside = (re: RegExp) => [...rest.matchAll(new RegExp(re.source, 'gi'))].find((m) => !title || m.index + m[0].length <= title[0] || m.index >= title[1]);

  const rt = outside(RUNTIME_RE);
  if (rt) {
    const n = Number(rt[1]) || WORD_NUMBERS[rt[1]!.toLowerCase()]!;
    out.maxRuntimeMin = Math.round(/^h/i.test(rt[2]!) ? n * 60 : n);
    rest = cut(rest, rt);
  } else {
    const short = outside(SHORT_RE);
    if (short) {
      out.maxRuntimeMin = SHORT_MIN;
      rest = cut(rest, short);
    }
  }
  if (out.maxRuntimeMin != null && title) title = titleSpan(rest, names);

  for (const [company, re] of COMPANY_RULES) {
    const m = outside(re);
    if (m) {
      out.company = company;
      rest = cut(rest, m);
      break;
    }
  }

  if (DOCUMENTARY_RE.test(rest)) out.includeDocumentaries = true;
  if (LESSER_KNOWN_RE.test(rest)) out.lesserKnown = true;
  const era = readEra(rest);
  if (era) out.years = era;

  const seed = parseSeed(rest);
  if (seed) {
    const found = firstHit(seed.titles, (t) => names.title(t));
    const close = found ? null : firstHit(seed.titles, (t) => names.closeTitle(t));
    const unknown = seed.titles.at(-1)!;
    if (found?.hit.kind === 'film') out.seed = { filmId: found.hit.id, modifiers: seed.modifiers };
    else if (found) answer.series = { id: found.hit.id, title: found.hit.title };
    else if (close) answer.didYouMean = { phrase: close.phrase, filmId: close.hit.id, title: close.hit.title };
    else if (looksLikeTitle(unknown)) dropped.push({ phrase: unknown, reason: 'no_title' });
    if (found) rest = seed.rest(found.phrase);
  }

  if (!out.seed) {
    if (SHORTER_RE.test(rest)) out.maxRuntimeMin ??= SHORT_MIN;
    const newer = rest.match(NEWER_RE);
    if (newer) dropped.push({ phrase: newer[0], reason: 'needs_film' });
  }
  for (const phrase of new Set([...rest.matchAll(SERIES_RE)].map((m) => m[0]))) dropped.push({ phrase, reason: 'series' });

  return { request: out, rest, ...answer, ...(dropped.length ? { dropped } : {}) };
}

/** The words of a text that are not filler, lower-cased. Accented letters stay inside their word ("Amélie"). */
export const contentWords = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}']+/u).filter((w) => w !== '' && !FILLER.has(w));

/** True when the text has a word that is not filler. */
export const hasContent = (text: string) => contentWords(text).length > 0;

/**
 * How far the best film's cosine must stand above the catalog median before text in which no
 * word is known still counts as understood. On the full catalog random letter strings reach at
 * most 0.21 and real topics 0.19 to 0.33, so only text that finds a clear match passes this way.
 */
export const UNKNOWN_TEXT_MIN_LEAD = 0.25;

/**
 * True when the parser read nothing from the text: no runtime, company, seed, genre, feel word,
 * documentary or lesser-known phrase. A mood from the embedding alone is not a word read.
 */
export const nothingRead = (request: ParsedText['request']) => Object.keys(request).every((k) => k === 'queryVector' || k === 'moodId' || k === 'namesTopic' || k === 'namedGenres');

/** True when one of `words` occurs in the title or model text of a film; `only` leaves the other films out. */
export async function catalogKnowsAWord(db: Db, words: readonly string[], only?: ReadonlySet<string>): Promise<boolean> {
  const safe = words.map((w) => w.replace(/[^\p{L}\p{N}']/gu, '')).filter((w) => w !== '');
  if (safe.length === 0) return false;
  const kept = only ? sql`and t.film_id = any(${textArray(only)})` : sql``;
  const res = await db.execute<{ known: boolean }>(sql`select exists(select 1 from film_text t where t.text_en ~* ${`\\m(${safe.join('|')})\\M`} ${kept}) as known`);
  return res.rows[0]?.known === true;
}

/**
 * True when the app cannot read a typed text: the parser found no word it knows, the best film
 * stands less than `UNKNOWN_TEXT_MIN_LEAD` above the catalog median, and no word of the text
 * occurs in any film's text. Random letters land here; a rare but real topic has a known word or a
 * clear match and still gets films. With `only`, no other film can make a text known: the answer
 * would tell that such a film exists.
 */
export async function unreadText(deps: { source: CandidateSource; knowsWord: (words: readonly string[], only?: ReadonlySet<string>) => Promise<boolean> }, text: string, parsed: ParsedText['request'], only?: ReadonlySet<string>): Promise<boolean> {
  if (!parsed.queryVector || !nothingRead(parsed)) return false;
  const [scale] = await deps.source.similarityScales([{ vector: parsed.queryVector, film: false }]);
  if (scale && scale.max - scale.p50 >= UNKNOWN_TEXT_MIN_LEAD) {
    if (!only) return false;
    const [nearest] = await deps.source.candidates({ vector: parsed.queryVector, target: null, moodId: null, filters: { ...NO_FILTERS, onlyIds: only }, limit: 1 });
    if (nearest && dot(nearest.embedding, parsed.queryVector) - scale.p50 >= UNKNOWN_TEXT_MIN_LEAD) return false;
  }
  return !(await deps.knowsWord(contentWords(text), only));
}

const moodVectorCache = new WeakMap<Embedder, Promise<Array<{ id: MoodId; v: Float32Array }>>>();

/** One vector per mood: the normalised mean of its prompts, embedded as queries. */
export function moodVectors(embedder: Embedder): Promise<Array<{ id: MoodId; v: Float32Array }>> {
  let cached = moodVectorCache.get(embedder);
  if (!cached) {
    cached = Promise.all(MOODS.map(async (m) => ({ id: m.id, v: meanUnit(await embedder.embed(m.prompts.map((p) => QUERY_PREFIX + p))) })));
    moodVectorCache.set(embedder, cached);
  }
  return cached;
}

/** The nearest mood when it wins by at least `MOOD_MARGIN`, else null. */
export function nearestMood(queryVector: Float32Array, moods: ReadonlyArray<{ id: MoodId; v: Float32Array }>): MoodId | null {
  const ranked = moods.map((m) => ({ id: m.id, cos: dot(queryVector, m.v) })).sort((a, b) => b.cos - a.cos);
  const [first, second] = ranked;
  return first && (!second || first.cos - second.cos >= MOOD_MARGIN) ? first.id : null;
}

const LOW = 0;
const HIGH = 1;
/**
 * Common words for how a film feels, mapped onto the axes, and the rule word some of them apply.
 * Mapping terms through the embedding read "gritty war" as fast and "a clever twist" as fast and
 * easy, so the axes come from these words only. Without a seed, "lighter", "darker" and "faster"
 * read as "light", "dark" and "fast" (with a seed they are its modifiers and leave the text).
 */
const AXIS_WORDS: Array<[RegExp, Partial<Axes>, AppliedWord?]> = [
  [/\b(?:gritty|grim|bleak|brutal|dark|darker|grimy|sinister|disturbing|depressing|violent)\b/i, { tone: HIGH }],
  [/\b(?:sad|heartbreaking|tragic|tear-?jerker|melancholy|melancholic|weepy)\b/i, { tone: 0.75, intensity: HIGH }],
  [/\b(?:light|lighter|light-?hearted|upbeat|cheerful|happy|sunny|silly|goofy|wholesome|uplifting)\b/i, { tone: LOW }],
  [/\bslow(?!-burn)\b/i, { pace: LOW }, 'slow'],
  [/\b(?:quiet|contemplative|meditative|unhurried)\b/i, { pace: LOW }],
  [/\bslow-burn\b/i, { pace: 0.25 }, 'slow'],
  [/\bfast[- ]paced\b/i, { pace: HIGH }, 'fast'],
  [/\b(?:fast(?![- ]paced)|faster|action-packed|frantic|energetic|non-?stop|high-octane)\b/i, { pace: HIGH }],
  [/\b(?:intense|harrowing|gripping|heavy|devastating|draining)\b/i, { intensity: HIGH }],
  [/\btired\b|\b(?:relaxing|chill|easy|low-?key|breezy|lazy|undemanding|mindless)\b/i, { intensity: LOW, complexity: LOW }],
  [/\bmakes? (?:me|you|us) think\b|\b(?:thought-?provoking|cerebral|complex|clever|twist(?:s|y)?|mind-?bending|puzzling|philosophical|smart)\b/i, { complexity: HIGH }],
  [/\b(?:simple|straightforward|predictable|easy to follow)\b/i, { complexity: LOW }],
];
const AXIS_WORD_MATCHERS = AXIS_WORDS.map(([re, axes, applies]) => ({ re: new RegExp(re.source, 'gi'), axes, applies }));

/**
 * The feel words of a text in text order. Each sets the axes no earlier word set; a word that
 * would set an axis on the other side of 0.5 from an earlier word ("a light but dark comedy")
 * sets nothing and is dropped as a conflict with that word.
 */
export function readFeel(text: string): { axes: Partial<Axes> | null; applied: AppliedWord[]; dropped: DroppedPhrase[] } {
  const found = AXIS_WORD_MATCHERS.flatMap((w) => [...text.matchAll(w.re)].map((m) => ({ ...w, phrase: m[0], at: m.index }))).sort((a, b) => a.at - b.at);
  const axes: Partial<Axes> = {};
  const setBy: Partial<Record<keyof Axes, string>> = {};
  const applied: AppliedWord[] = [];
  const dropped: DroppedPhrase[] = [];
  for (const w of found) {
    const entries = Object.entries(w.axes) as Array<[keyof Axes, number]>;
    const clash = entries.find(([k, v]) => axes[k] != null && axes[k] < 0.5 !== v < 0.5);
    if (clash) {
      dropped.push({ phrase: w.phrase, reason: 'conflict', with: setBy[clash[0]]! });
      continue;
    }
    for (const [k, v] of entries) {
      if (axes[k] != null) continue;
      axes[k] = v;
      setBy[k] = w.phrase;
    }
    if (w.applies && !applied.includes(w.applies)) applied.push(w.applies);
  }
  return { axes: Object.keys(axes).length ? axes : null, applied, dropped };
}

/** The axes named by the feel words of a text (`readFeel`). */
export const wordAxes = (text: string): Partial<Axes> | null => readFeel(text).axes;

/** "not", "no", "nothing", "without" or "never", then at most one of "a", "an", "too", "very", "overly", "so". */
const NEG = String.raw`\b(?:not|no|nothing|without|never)(?:\s+(?:a|an|too|very|overly|so))?\s+`;
/** Negated words that the rules apply: "not depressing" bounds the tone, "no horror" leaves horror out. */
const NEGATED: Array<[RegExp, AppliedWord]> = [
  [new RegExp(`${NEG}(?:depressing|sad|bleak|dark|grim|gloomy)\\b`, 'gi'), 'not_dark'],
  [new RegExp(`${NEG}(?:scary|creepy|spooky|frightening|horror)\\b`, 'gi'), 'not_scary'],
];
/** Any other negated feel word: understood, not applied. */
const NEGATED_UNSUPPORTED = new RegExp(`${NEG}(?:${AXIS_WORDS.map(([re]) => re.source).join('|')})`, 'gi');
/** "romcom", "rom-com", "romantic comedy" and their plurals: not wanting one leaves romance out and comedy in. */
const ROMCOM = String.raw`(?:rom[- ]?coms?|romantic\s+comed(?:y|ies))\b`;
/** Negated genre words ("not a western", "no musicals"): the request leaves that genre out, and the word names nothing. */
const NEGATED_GENRES: ReadonlyArray<[RegExp, string]> = [
  [new RegExp(`${NEG}${ROMCOM}`, 'gi'), 'romance'],
  ...[...TEXT_GENRES, ...NAMED_ONLY].map(([re, genre]): [RegExp, string] => [new RegExp(`${NEG}(?:${re.source})`, 'gi'), genre]),
];

/** What the negations of a text say: the text without them, the rule words they apply, the phrases left out and the genres they rule out. */
export interface Negations {
  text: string;
  applied: AppliedWord[];
  dropped: DroppedPhrase[];
  /** Each negated genre with its phrase, in the order of `NEGATED_GENRES`. */
  genres: Array<{ genre: string; phrase: string }>;
}

/** Spaces and the commas a removed phrase leaves behind: "funny, , short" is "funny, short". */
const tidy = (text: string) => text.replace(/\s+/g, ' ').replace(/\s*[,;](?:\s*[,;])+/g, ',').replace(/^[\s,;]+|[\s,;]+$/g, '');

/**
 * Reads and removes the negations of a text: the words after them set no axis, genre or mood,
 * and the embedded text drops them (embeddings do not read "not"). A negated dark or scary word
 * applies a rule, a negated genre rules the genre out, and any other negated feel word is dropped.
 */
export function readNegations(text: string): Negations {
  const applied: AppliedWord[] = [];
  let left = text;
  for (const [re, word] of NEGATED) {
    left = left.replace(re, () => {
      if (!applied.includes(word)) applied.push(word);
      return ' ';
    });
  }
  const dropped = [...left.matchAll(NEGATED_UNSUPPORTED)].map((m): DroppedPhrase => ({ phrase: m[0].trim(), reason: 'not_supported' }));
  left = left.replace(NEGATED_UNSUPPORTED, ' ');
  const genres: Negations['genres'] = [];
  for (const [re, genre] of NEGATED_GENRES) {
    left = left.replace(re, (phrase) => {
      genres.push({ genre, phrase: phrase.trim() });
      return ' ';
    });
  }
  return { text: tidy(left), applied, dropped, genres };
}

/**
 * The genres a request leaves out: horror on a negated scary word, and each negated genre unless
 * `text` (what the request asks for) names the same genre. Then the ask wins and the negation is
 * dropped as a conflict with that word: "a funny film, not a comedy" stays a comedy.
 */
export function leftOutGenres(negations: Negations, text: string): { without: string[]; dropped: DroppedPhrase[] } {
  const without = new Set<string>(negations.applied.includes('not_scary') ? ['horror'] : []);
  const dropped: DroppedPhrase[] = [];
  for (const { genre, phrase } of negations.genres) {
    const asked = TEXT_GENRES.find(([re, g]) => g === genre && re.test(text));
    if (asked) dropped.push({ phrase, reason: 'conflict', with: text.match(asked[0])![0] });
    else without.add(genre);
  }
  return { without: [...without].sort(), dropped };
}

/** An axis limit, at level 3 of the 1-5 scale: "slow" keeps pace at most this, "fast-paced" at least. */
export const TEXT_AXIS_BOUND = 0.5;
/** The axis bound of each applied word that sets one. */
export const APPLIED_BOUNDS: Partial<Record<AppliedWord, [keyof Axes, 'min' | 'max']>> = { slow: ['pace', 'max'], fast: ['pace', 'min'], not_dark: ['tone', 'max'] };

/** Words that only say how a film should feel: the words of the mood names that name no genre, common synonyms and the words around them. */
const MOOD_WORDS = new Set([
  ...MOODS.flatMap((m) => contentWords(m.label)).filter((w) => textGenres(w).length === 0),
  ...['cosy', 'fun', 'warm', 'heartwarming', 'sweet', 'gentle', 'tense', 'suspenseful', 'exciting', 'thrilling', 'creepy', 'spooky', 'moving', 'touching', 'emotional', 'inspiring'],
  ...['in', 'mood', 'kind', 'feel', 'feeling', 'really', 'very', 'so', 'quite', 'pretty', 'nice', "i'm", "i'd", 'like'],
]);
const NO_TOPIC_PHRASES = [RUNTIME_RE, SHORT_RE, LESSER_KNOWN_RE, ...COMPANY_RULES.map(([, re]) => re), ...AXIS_WORDS.map(([re]) => re)].map((re) => new RegExp(re.source, 'gi'));

/**
 * True when the text names a topic: a genre, style, era, subject, title or person. Text that
 * holds only constraints (runtime, company, lesser-known), feel words and mood words names none
 * ("something cozy under 100 minutes", "slow and dark"). Any other word counts as a topic.
 */
export function namesTopic(text: string): boolean {
  const left = NO_TOPIC_PHRASES.reduce((t, re) => t.replace(re, ' '), text);
  return contentWords(left).some((w) => !CONNECTIVES.has(w) && !MOOD_WORDS.has(w));
}

/** Marks whether the whole text names a topic, and which genre themes it names. */
export function readTopic(text: string, request: ParsedText['request']): void {
  if (namesTopic(text)) request.namesTopic = true;
  const named = namedGenres(text);
  if (named.length) request.namedGenres = named;
}

/** Words that ask for a mood. A text needs one of them, a feel word or a genre of the mood to keep a nearest mood. */
const MOOD_CUE_RE =
  /\b(?:cozy|cosy|laugh|adrenaline|edge|scary|scare|think|cry|dark|gritty|epic|calm|beautiful|fun|warm|heartwarming|sweet|gentle|tense|suspenseful|exciting|thrilling|creepy|spooky|moving|touching|emotional|inspiring|feel[- ]good)\b/i;

/** Every phrase some rule reads, and the words that ask for nothing: what is left is ranked by meaning. */
const RULE_PHRASES = [...NO_TOPIC_PHRASES, ERA_RE, SERIES_RE, MODIFIER_RE, DOCUMENTARY_RE, MOOD_CUE_RE, ...TEXT_GENRES.map(([re]) => re), ...NAMED_ONLY.map(([re]) => re)].map(
  (re) => new RegExp(re.source, 'gi'),
);
const OTHER_FILLER = new Set(['films', 'movies', 'picture', 'pictures', 'by', 'from', 'directed', 'about']);

/** The words of a text that no rule reads and that are not filler, lower-cased. */
export function otherWords(text: string): string[] {
  const left = RULE_PHRASES.reduce((t, re) => t.replace(re, ' '), text);
  return contentWords(left).filter((w) => !CONNECTIVES.has(w) && !MOOD_WORDS.has(w) && !OTHER_FILLER.has(w));
}

/** The words of the embedded text that no rule reads: a typed year stays in the text but is read. */
const unreadWords = (out: ParsedText) => otherWords(out.rest).filter((w) => w !== String(out.recency));

/**
 * Reads the person the rest of a text names (`TextNames.person`): their films become the
 * request's `onlyIds`, and their name and the filler around it leave the embedded text.
 */
function readPerson(out: ParsedText, names: TextNames): void {
  const person = names.person(out.rest, unreadWords(out));
  if (!person) return;
  out.request.onlyIds = person.filmIds;
  out.person = { id: person.id, name: person.name, role: person.role };
  const left = `${out.rest.slice(0, person.start)} ${out.rest.slice(person.end)}`;
  out.rest = dropConnectives(left, OTHER_FILLER);
}

/** Words that stand for a film. */
const FILM_WORDS = String.raw`\b(?:(?:short|family|feature)\s+)?(?:films?|movies?|pictures?|flicks?|releases?)\b`;
const NEW_WORDS = String.raw`\b(?:(?:brand[- ])?new|(?:most\s+)?recent|latest)\b`;
/** A movement, a season and the places whose names start with "New". */
const NOT_NEW = String.raw`(?!\s+(?:wave|age|hollywood|years?(?:['’]s)?|york|orleans|zealand|england|jersey|mexico|delhi|guinea|hampshire)\b)`;
/** Words before "new" that make it a subject or a person: "about a new romance", "I am new, a comedy please". Not "how about a new comedy". */
const NOT_ASKED = String.raw`(?<!(?<!\b(?:how|what)\s+)\babout\s+(?:an?\s+|the\s+)?|\b(?:am|are|someone|somewhere)\s+|\b(?:i['’]m|we['’]re|you['’]re)\s+)`;
/** Words that refuse what follows: "no films from 2025", "I don't want new movies", "anything but new films". Not "why not a new comedy". */
const REFUSED = String.raw`(?:(?<!\bwhy\s+)\bnot|\b(?:no|nothing|without|never|avoid|skip|except(?:\s+for)?|excluding|(?:any|every)thing\s+but|(?:other|rather)\s+than|(?:do\s+not|don['’]?t)\s+(?:want|like|need|show(?:\s+me)?)))(?:\s+(?:an?|any|anything|the|really|too|very|so|overly|to\s+(?:see|watch)))*`;
/** Adjectives of a film that no other rule reads: where it is from, how good it is, what form it has. */
const FILM_ADJECTIVES = [
  String.raw`(?:(?:north|south|west|east|latin)\s+)?(?:african|american|asian|european|korean)`,
  'algerian|arabic|argentin(?:e|ian)|australian|austrian|belgian|bosnian|brazilian|british|bulgarian|canadian|chilean|chinese|colombian|croatian|cuban|czech|danish|dutch|egyptian|english|estonian',
  'filipino|finnish|french|georgian|german|greek|hungarian|icelandic|indian|indonesian|iranian|iraqi|irish|israeli|italian|japanese|kazakh|lebanese|lithuanian|malaysian|mexican|moroccan|nigerian|nordic|norwegian',
  'palestinian|persian|peruvian|polish|portuguese|romanian|russian|scandinavian|scottish|senegalese|serbian|singaporean|slovak|spanish|swedish|swiss|taiwanese|thai|tunisian|turkish|ukrainian|vietnamese|welsh',
  'acclaimed|amazing|award[- ]winning|best|big|big[- ]budget|cool|decent|excellent|foreign|good|great|highly[- ]rated|independent|indie|interesting|international|low[- ]budget|original|popular|short|well[- ](?:made|reviewed)',
  'absurd(?:ist)?|art[- ]?house|biographical|black[- ]and[- ]white|coming[- ]of[- ]age|dystopian|erotic|experimental|historical|live[- ]action|offbeat|political|post[- ]apocalyptic|psychological|quirky|satirical|silent|supernatural|surreal',
].join('|');
/** Nouns that name a kind of film when a genre or a film word follows them at once: "new superhero comedy", but not "her new kids, a comedy". */
const FILM_NOUNS = String.raw`children['’]?s|christmas|family|halloween|holiday|kids['’]?|martial[- ]arts|monster|noir|period|samurai|spy|superhero|survival|teen(?:age)?|vampire|zombie`;
/** Words that "new" describes in a story, or that start another phrase: "the new girl film", "new to films". */
const NOT_A_FILM_KIND = 'a|an|the|and|or|but|to|in|at|on|for|with|of|from|by|as|about|than|that|who|which|this|here|there|is|are|not|no|baby|beginning|boy|boyfriend|car|city|dad|events?|father|friends?|girl|girlfriend|guy|history|home|house|husband|job|kid|kind|life|love|man|marriage|mom|mother|mum|neighbou?rs?|parents?|past|place|relationship|school|start|student|teacher|times?|town|types?|way|wife|woman|world';
/**
 * "new" before a film word, a genre, a mood word or a decade: "new comedy", but not "new kids".
 * Adjectives and a comma may stand between ("new French comedy", "a new, funny film"), and one
 * other word before a film word ("a new vampire movie", "the latest Nolan film").
 */
const NEW_FILM_RE = new RegExp(
  [
    String.raw`(?<!${REFUSED}\s+)${NOT_ASKED}(?<new>${NEW_WORDS})${NOT_NEW}(?:\s*,|\s+and\b)?(?=\s+(?:`,
    String.raw`(?:(?:critically\s+|really\s+|very\s+)?(?:${FILM_ADJECTIVES})(?:[- ]language)?(?:\s*,\s*(?:and\s+)?|\s+(?:and\s+)?))*(?:(?:${FILM_NOUNS})\s+)?`,
    `(?:${[FILM_WORDS, ROMCOM, MOOD_CUE_RE.source, ERA_RE.source, ...[...TEXT_GENRES, ...NAMED_ONLY, ...AXIS_WORDS].map(([re]) => re.source)].join('|')})`,
    String.raw`|(?<kind>(?!(?:${NOT_A_FILM_KIND})\b)[\p{L}'’-]+)\s+${FILM_WORDS}))`,
  ].join(''),
  'giu',
);
/** "something new", "anything new" and "what's new", which name no film word. Not "new to me": that film may be old. */
const ASKED_NEW_RE = new RegExp(
  String.raw`(?:(?<=\b(?:something|anything)\s+)(?<!${REFUSED}\s+(?:something|anything)\s+)${NEW_WORDS}|\bwhat(?:['’]?s|\s+is)\s+new\b)${NOT_NEW}(?!\s+to\s+(?:me|us|him|her|them)\b)`,
  'gi',
);
/**
 * A year from 1920, "this year" or "last year", with the words that join it. The groups before and
 * after it say when it is no single release year: a setting or a subject ("set in 1944", "about
 * the 2008 crisis", "the war of 1944", "born in 2015"), one end of a range ("before 2010", "2015 or
 * later") or a year that is not wanted ("no films from 2025").
 */
const DATE_RE = new RegExp(
  [
    String.raw`(?<setting>\b(?:(?:set|place|happens|happening)\s+(?:in|during|around)|about|born\s+in|(?:war|crisis|revolution|uprising|battle|spring|summer|autumn|fall|winter)\s+of)\s+(?:the\s+)?(?:year\s+)?)?`,
    String.raw`(?<from>(?:\b(?:before|after|since|until|till|than|by|pre|post|up\s+to|through|prior\s+to)|${REFUSED}(?:\s+${NEW_WORDS})?(?:\s+${FILM_WORDS})?)(?:\s+(?:from|in))?[\s-]+)?`,
    String.raw`(?:\b(?:released|from|in|of|the\s+year)\s+)*`,
    String.raw`(?:(?<![\w'’$£€])(?<!\d[.,])(?<year>19[2-9]\d|20\d\d)(?![\w'’])|(?<!\bthe\s+)\b(?<word>this|last)\s+year(?:['’]s)?\b(?!\s+of\b))`,
    String.raw`(?<onwards>\s*(?:\+|onwards?\b|(?:or|and)\s+(?:later|newer|after|older|earlier|before)\b))?`,
  ].join(''),
  'gi',
);

/** Where the text writes a title: its seed phrase, or the whole text when it is only a catalogue title. */
function titleSpans(text: string, names: TextNames): { seed: [number, number] | null; whole: [number, number] | null } {
  const spanOf = (phrase: string): [number, number] | null => {
    const m = text.match(new RegExp(words(phrase).map(escapeRegExp).join('\\s+'), 'i'));
    return m && [m.index!, m.index! + m[0].length];
  };
  // A capitalised seed phrase or a bare number is a title also when the catalogue lacks it ("like 1984").
  const unknown = parseSeed(text)?.titles.at(-1);
  const seed = titleSpan(text, names) ?? (unknown && /\p{Lu}|^\d+$/u.test(unknown) ? spanOf(unknown) : null);
  const alone = [text.trim(), text.replace(MODIFIER_RE, ' ').replace(CLAUSE_RE, '').trim()].find((p) => p !== '' && names.wholeTitle(p));
  return { seed, whole: alone ? spanOf(alone) : null };
}

/**
 * Reads when the wanted films came out. "New", "recent" and "latest" count before a film word, a
 * genre or a mood word, with or without adjectives between, and in "something new", "anything new" and "what's new"; "this year", "last
 * year" and a four-digit year name one year. A title never holds one ("like 1984", "Blade Runner
 * 2049"). Two different years, an open range and an unwanted year are dropped, not guessed. A decade wins over
 * the others, and a year over "new". The words read leave the text; a typed year stays, as a decade does.
 */
export function readRecency(text: string, names: TextNames): { text: string } & Pick<ParsedText, 'recency' | 'dropped' | 'datedTitles'> {
  const asked = [...text.matchAll(ASKED_NEW_RE)];
  // "something new, new comedy" has two words; in "something new comedy" both rules read the same one.
  const found = [...text.matchAll(NEW_FILM_RE)].filter((m) => !asked.some((a) => m.index >= a.index && m.index < a.index + a[0].length));
  const dated = [...text.matchAll(DATE_RE)].filter((m) => !m.groups!.setting);
  if (asked.length + found.length + dated.length === 0) return { text };

  const { seed, whole } = titleSpans(text, names);
  const outside = (span: [number, number] | null) => (m: RegExpExecArray) => !span || m.index + m[0].length <= span[0] || m.index >= span[1];
  // "Something New" is also a film; typed alone it asks for new films.
  // "The New Mutants film" names a film: the word between is the end of its title.
  const holding = new Set<string>();
  const holds = (phrase: string) => {
    const title = names.wholeTitle(phrase);
    if (title?.kind === 'film') holding.add(title.id);
    return title != null;
  };
  const inTitle = ({ groups: g }: RegExpExecArray) => g!.kind != null && ['', 'the '].some((the) => holds(`${the}${g!.new} ${g!.kind}`));
  const news = [...asked, ...found.filter(outside(whole)).filter((m) => !inTitle(m))].filter(outside(seed));
  // "Death Race 2000 tonight": the year is the end of a title the text holds.
  const endsTitle = (m: RegExpExecArray) => {
    const before = words(text.slice(0, m.index + m[0].length));
    return m.groups!.year != null && [2, 3, 4, 5].some((n) => before.length >= n && holds(before.slice(-n).join(' ')));
  };
  const dates = dated.filter(outside(whole)).filter((m) => outside(seed)(m) && !endsTitle(m));

  if (whole && [...found, ...dated].some((m) => !outside(whole)(m))) holds(text.slice(...whole));

  const era = text.match(ERA_RE)?.[0];
  const years = [...new Set(dates.map(({ groups: g }): Recency => (g!.year ? Number(g!.year) : g!.word!.toLowerCase() === 'this' ? 'this_year' : 'last_year')))];
  const range = years.length > 1 || dates.some(({ groups: g }) => g!.from || g!.onwards);
  const last = dates.at(-1);
  const span = last && text.slice(dates[0]!.index, last.index + last[0].length).trim();

  const dropped: DroppedPhrase[] = [];
  if (range) dropped.push({ phrase: span!, reason: 'not_supported' });
  else if (span && era) dropped.push({ phrase: span, reason: 'conflict', with: era });
  const rival = era ?? (range ? span : undefined);
  if (rival) for (const m of news.slice(0, 1)) dropped.push({ phrase: m.groups?.new ?? m[0], reason: 'conflict', with: rival });

  const recency = rival ? undefined : (years[0] ?? (news.length ? 'new' : undefined));
  const read = [...news, ...(rival ? [] : dates.filter((m) => m.groups!.word))].sort((a, b) => b.index - a.index);
  return { text: read.reduce(cut, text), ...(recency != null && { recency }), ...(dropped.length && { dropped }), ...(holding.size && { datedTitles: [...holding] }) };
}

/** The parse with its recency word turned into dates from the request day. A year after the next one is no release year. */
export function withReleaseBound(parsed: ParsedText, today: string): ParsedText {
  const { recency } = parsed;
  if (recency == null) return parsed;
  if (recency === 'new') return { ...parsed, request: { ...parsed.request, released: freshWindow(today) } };
  const thisYear = Number(today.slice(0, 4));
  const year = recency === 'this_year' ? thisYear : recency === 'last_year' ? thisYear - 1 : recency;
  return year > thisYear + 1 ? parsed : { ...parsed, request: { ...parsed.request, years: { from: year, to: year } } };
}

/**
 * Free text to request fields: rules first, then the rest embedded with the query prefix.
 * Genre words ("courtroom", "sports", "space") become a genre filter and a topical term. The
 * nearest mood is kept only when it wins by `MOOD_MARGIN`, the request names no seed or series,
 * and the mood stands for a named genre or, with no genre named, the text has a mood cue or a feel
 * word: so a topic never borrows an unrelated mood. Feel words ("gritty", "sad", "slow",
 * "makes me think", "tired") set the axes they name, next to a mood when there is one; "slow",
 * "fast-paced" and "not depressing" also bound an axis, and the target stays inside the bound.
 * A text of two or more words that is only a film's original or alternate title ("Le Salaire de
 * la peur") reads as the film's own title, as a typed title does, unless the rules read a mood,
 * genre, era, person, company, length or negation from it ("Piccoli gangsters" stays a crime request).
 */
export async function parseText(text: string, deps: ParseDeps): Promise<ParsedText> {
  const plain = await readText(text, deps);
  const alt = deps.names.altTitle(text);
  if (!alt || readsStructure(text, plain)) return plain;
  return { ...(await readText(alt.title, deps)), altTitle: { filmId: alt.id, title: alt.title } };
}

/** True when the rules read a mood, genre, era, recency word, person, company, length or negation from the text. */
function readsStructure(text: string, parsed: ParsedText): boolean {
  const r = parsed.request;
  const negations = readNegations(text);
  return Boolean(
    r.moodId ||
      r.genres?.length ||
      r.namedGenres?.length ||
      r.years ||
      parsed.recency != null ||
      parsed.person ||
      r.company ||
      r.maxRuntimeMin != null ||
      negations.applied.length ||
      negations.dropped.length ||
      negations.genres.length,
  );
}

/** The rules and the embedded rest of one text, as `parseText` describes them. */
async function readText(text: string, deps: ParseDeps): Promise<ParsedText> {
  const negations = readNegations(text);
  const { text: undated, dropped: undatable = [], recency, datedTitles } = readRecency(negations.text, deps.names);
  const out: ParsedText = { ...parseRules(undated, deps.names), ...(recency != null && { recency }), ...(datedTitles && { datedTitles }) };
  readTopic(undated, out.request);
  if (!out.series && !out.didYouMean) readPerson(out, deps.names);
  // A genre word inside the seed's title or the person's name ("like Space Jam") names no genre: it lifts no never genre.
  if (out.request.seed || out.person) {
    const named = namedGenres(out.rest);
    if (named.length) out.request.namedGenres = named;
    else delete out.request.namedGenres;
  }
  const applied = [...negations.applied];
  const dropped = [...negations.dropped, ...undatable, ...(out.dropped ?? [])];
  if (hasContent(out.rest)) {
    const [queryVector] = await deps.embedder.embed([QUERY_PREFIX + out.rest]);
    out.request.queryVector = queryVector!;
    const genres = textGenres(out.rest).filter((g) => g !== 'documentary');
    if (genres.length) out.request.genres = genres;
    const feel = readFeel(out.rest);
    applied.push(...feel.applied);
    dropped.push(...feel.dropped);
    if (feel.axes) out.request.axisTarget = feel.axes;
    // A person's name has left the embedded text, so only the words around it can ask for a mood.
    const named = out.request.seed || out.series || out.didYouMean;
    const moodId = named ? null : nearestMood(queryVector!, await moodVectors(deps.embedder));
    const topical = genres.length > 0 || out.request.includeDocumentaries === true;
    const cued = topical ? moodId != null && MOOD_GENRES[moodId].some((g) => genres.includes(g)) : MOOD_CUE_RE.test(out.rest) || feel.axes != null;
    if (moodId && cued) out.request.moodId = moodId;
    if (unreadWords(out).length) out.semantic = true;
  }
  const left = leftOutGenres(negations, out.rest);
  if (left.without.length) out.request.withoutGenres = left.without;
  dropped.push(...left.dropped);
  boundAxes(out.request, applied);
  if (applied.length) out.applied = applied;
  if (dropped.length) out.dropped = dropped;
  else delete out.dropped;
  return out;
}

/** What people ask for and the catalogue holds no fact about: sound, subtitles, colour, where a film streams and its picture format. */
const UNKNOWN_TRAITS = [
  String.raw`silent`,
  String.raw`(?:with\s+(?:\p{L}+\s+)?)?(?:subtitles|subs)|subtitled`,
  String.raw`dubbed`,
  String.raw`black[- ](?:and|&)[- ]white|b\s?&\s?w`,
  String.raw`(?:on\s+)?(?:netflix|hulu|prime\s+video|disney\s?(?:\+|plus)|hbo(?:\s+max)?|apple\s+tv(?:\+)?|paramount(?:\+|\s+plus)|mubi)|on\s+peacock`,
  String.raw`(?:in\s+)?(?:4k|uhd|hdr|imax|3d|blu-?ray|dolby(?:\s+(?:vision|atmos))?)`,
];
const UNKNOWN_RE = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${UNKNOWN_TRAITS.join('|')})(?![\p{L}\p{N}])`, 'giu');

/**
 * The words of the text that ask for something the catalogue does not know, as typed. They are
 * only named: the request and the embedded text keep them. A word inside a title ("like Silent
 * Running") asks for nothing.
 */
export function unknownTraits(text: string, names: TextNames): string[] {
  const { seed, whole } = titleSpans(text, names);
  const inTitle = (at: number, end: number) => [seed, whole].some((span) => span && at < span[1] && end > span[0]);
  const found = [...text.matchAll(UNKNOWN_RE)].filter((m) => !inTitle(m.index, m.index + m[0].length)).map((m) => m[0]);
  return found.filter((phrase, i) => found.findIndex((p) => p.toLowerCase() === phrase.toLowerCase()) === i);
}

/** Sets the axis bounds of the applied words and keeps the axis target inside them. */
function boundAxes(request: ParsedText['request'], applied: readonly AppliedWord[]): void {
  const bounds: NonNullable<RecommendRequest['axisBounds']> = {};
  for (const word of applied) {
    const bound = APPLIED_BOUNDS[word];
    if (bound) (bounds[bound[0]] ??= {})[bound[1]] = TEXT_AXIS_BOUND;
  }
  if (Object.keys(bounds).length === 0) return;
  request.axisBounds = bounds;
  const target = request.axisTarget;
  if (!target) return;
  for (const [axis, { min = 0, max = 1 }] of Object.entries(bounds) as Array<[keyof Axes, { min?: number; max?: number }]>) {
    if (target[axis] != null) target[axis] = Math.min(max, Math.max(min, target[axis]));
  }
}
