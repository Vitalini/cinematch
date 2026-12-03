import { sql } from 'drizzle-orm';
import { QUERY_PREFIX, type Embedder } from '../data/embed/model.ts';
import type { Db } from '../db/client.ts';
import { MOOD_GENRES, MOODS } from '../engine/moods.ts';
import type { Axes, CandidateSource, Company, MoodId, RecommendRequest, SeedModifier } from '../engine/types.ts';
import { dot, meanUnit } from '../engine/vector.ts';
import { GENRE_THEME_IDS, type GenreTheme } from './theme-ids.ts';

/** "short" with no number means at most this many minutes. */
export const SHORT_MIN = 100;
/** Trigram similarity a title needs to become the seed. */
export const TITLE_MIN_SIMILARITY = 0.4;
/** The nearest mood is used only when it beats the second-best by this cosine margin. */
export const MOOD_MARGIN = 0.02;

export interface ParsedText {
  request: Partial<Omit<RecommendRequest, 'k'>>;
  /** Text left after the rules, embedded into `queryVector` when it carries content. */
  rest: string;
}

export interface ParseDeps {
  embedder: Embedder;
  /** Resolves a title to a film id, or null when nothing is close enough. */
  resolveTitle(title: string): Promise<string | null>;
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
  [/\bmusic(al)?\b/i, 'music'],
  [/\bdocumentar(y|ies)\b/i, 'documentary'],
  [/\bheist\b|\bcrime\b|\bgangsters?\b/i, 'crime'],
  [/\bcourtroom\b|\btrial\b|\bdrama\b/i, 'drama'],
  [/\bspace\b|\bsci-?fi\b|\bscience fiction\b/i, 'science_fiction'],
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
const SEED_RE = /\b(?:like|similar to)\s+([^,.;!?]+)/i;
/** Words that may start a new clause after a title. */
const CLAUSE_RE = /\s+(?:but|and|with|under|less|for|in|that|which|only|please)\b.*$/i;
/**
 * Words that only join a seed to its modifiers ("but a bit lighter and shorter"). Once a seed
 * is found they carry no request of their own, so they are dropped from the embedded text.
 */
const JOINERS = ['but', 'and', 'or', 'yet', 'though', 'still', 'also', 'just', 'only'];
const CONNECTIVES = new Set([...JOINERS, 'a', 'an', 'the', 'bit', 'little', 'slightly', 'somewhat', 'much', 'more', 'lot', 'way', 'even', 'than', 'it', 'one']);
const words = (text: string) => text.split(/\s+/).filter((w) => w !== '');
const dropConnectives = (text: string) =>
  words(text)
    .filter((w) => {
      const bare = w.toLowerCase().replace(/[^a-z]/g, '');
      return bare !== '' && !CONNECTIVES.has(bare) && !FILLER.has(bare);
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
  return {
    titles: [full, clipped].filter((t, i, all) => t && all.indexOf(t) === i),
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

/** Applies the rules for runtime, company, seed and modifiers; returns the rest of the text. */
export async function parseRules(text: string, resolveTitle: ParseDeps['resolveTitle']): Promise<ParsedText> {
  let rest = text.trim();
  const out: ParsedText['request'] = {};

  const rt = rest.match(RUNTIME_RE);
  if (rt) {
    const n = Number(rt[1]) || WORD_NUMBERS[rt[1]!.toLowerCase()]!;
    out.maxRuntimeMin = Math.round(/^h/i.test(rt[2]!) ? n * 60 : n);
    rest = cut(rest, rt);
  } else {
    const short = rest.match(SHORT_RE);
    if (short) {
      out.maxRuntimeMin = SHORT_MIN;
      rest = cut(rest, short);
    }
  }

  for (const [company, re] of COMPANY_RULES) {
    const m = rest.match(re);
    if (m) {
      out.company = company;
      rest = cut(rest, m);
      break;
    }
  }

  if (DOCUMENTARY_RE.test(rest)) out.includeDocumentaries = true;
  if (LESSER_KNOWN_RE.test(rest)) out.lesserKnown = true;

  const seed = parseSeed(rest);
  if (seed) {
    for (const title of seed.titles) {
      const filmId = await resolveTitle(title);
      if (!filmId) continue;
      out.seed = { filmId, modifiers: seed.modifiers };
      rest = seed.rest(title);
      break;
    }
  }

  return { request: out, rest };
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

/** True when one of `words` occurs in a film's title or model text. */
export async function catalogKnowsAWord(db: Db, words: readonly string[]): Promise<boolean> {
  const safe = words.map((w) => w.replace(/[^\p{L}\p{N}']/gu, '')).filter((w) => w !== '');
  if (safe.length === 0) return false;
  const res = await db.execute<{ known: boolean }>(sql`select exists(select 1 from film_text where text_en ~* ${`\\m(${safe.join('|')})\\M`}) as known`);
  return res.rows[0]?.known === true;
}

/**
 * True when the app cannot read a typed text: the parser found no word it knows, the best film
 * stands less than `UNKNOWN_TEXT_MIN_LEAD` above the catalog median, and no word of the text
 * occurs in any film's text. Random letters land here; a rare but real topic has a known word or a
 * clear match and still gets films.
 */
export async function unreadText(deps: { source: CandidateSource; db: Db }, text: string, parsed: ParsedText['request']): Promise<boolean> {
  if (!parsed.queryVector || !nothingRead(parsed)) return false;
  const [scale] = await deps.source.similarityScales([{ vector: parsed.queryVector, film: false }]);
  if (scale && scale.max - scale.p50 >= UNKNOWN_TEXT_MIN_LEAD) return false;
  return !(await catalogKnowsAWord(deps.db, contentWords(text)));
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
 * Common words for how a film feels, mapped onto the axes. Mapping terms through the embedding
 * read "gritty war" as fast and "a clever twist" as fast and easy, so the axes come from these
 * words only.
 */
const AXIS_WORDS: Array<[RegExp, Partial<Axes>]> = [
  [/\b(?:gritty|grim|bleak|brutal|dark|noir|grimy|sinister|disturbing|depressing|violent)\b/i, { tone: HIGH }],
  [/\b(?:sad|heartbreaking|tragic|tear-?jerker|melancholy|melancholic|weepy)\b/i, { tone: 0.75, intensity: HIGH }],
  [/\b(?:light|light-?hearted|upbeat|cheerful|happy|sunny|silly|goofy|wholesome|uplifting)\b/i, { tone: LOW }],
  [/\bslow(?!-burn)\b|\b(?:quiet|contemplative|meditative|unhurried)\b/i, { pace: LOW }],
  [/\bslow-burn\b/i, { pace: 0.25 }],
  [/\b(?:fast|fast-paced|action-packed|frantic|energetic|non-?stop|high-octane)\b/i, { pace: HIGH }],
  [/\b(?:intense|harrowing|gripping|heavy|devastating|draining)\b/i, { intensity: HIGH }],
  [/\btired\b|\b(?:relaxing|chill|easy|low-?key|breezy|lazy|undemanding|mindless)\b/i, { intensity: LOW, complexity: LOW }],
  [/\bmakes? (?:me|you|us) think\b|\b(?:thought-?provoking|cerebral|complex|clever|twist(?:s|y)?|mind-?bending|puzzling|philosophical|smart)\b/i, { complexity: HIGH }],
  [/\b(?:simple|straightforward|predictable|easy to follow)\b/i, { complexity: LOW }],
];

/** The axes named by the feel words of a text. When two rules set one axis, the rule listed first wins, whatever the word order. */
export function wordAxes(text: string): Partial<Axes> | null {
  const out: Partial<Axes> = {};
  for (const [re, axes] of AXIS_WORDS) {
    if (!re.test(text)) continue;
    for (const [k, v] of Object.entries(axes) as Array<[keyof Axes, number]>) out[k] ??= v;
  }
  return Object.keys(out).length ? out : null;
}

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

/**
 * Free text to request fields: rules first, then the rest embedded with the query prefix.
 * Genre words ("courtroom", "sports", "space") become a genre filter and a topical term. A
 * mood is kept next to them only when it stands for one of those genres, so a topic never
 * borrows an unrelated mood. Feel words ("gritty", "sad", "slow", "makes me think", "tired")
 * set the axes they name, next to a mood when there is one. Text with neither is ranked by its
 * content alone.
 */
export async function parseText(text: string, deps: ParseDeps): Promise<ParsedText> {
  const out = await parseRules(text, deps.resolveTitle);
  readTopic(text, out.request);
  if (!hasContent(out.rest)) return out;
  const [queryVector] = await deps.embedder.embed([QUERY_PREFIX + out.rest]);
  out.request.queryVector = queryVector!;
  const genres = textGenres(out.rest).filter((g) => g !== 'documentary');
  if (genres.length) out.request.genres = genres;
  const moodId = nearestMood(queryVector!, await moodVectors(deps.embedder));
  const topical = genres.length > 0 || out.request.includeDocumentaries === true;
  if (moodId && (!topical || MOOD_GENRES[moodId].some((g) => genres.includes(g)))) out.request.moodId = moodId;
  const axisTarget = wordAxes(out.rest);
  if (axisTarget) out.request.axisTarget = axisTarget;
  return out;
}

/** Title lookup by trigram similarity; the best match wins, then the better-known film. */
export function titleResolver(db: Db): ParseDeps['resolveTitle'] {
  return async (title) => {
    const res = await db.execute<{ id: string }>(sql`
      select id from film
      where similarity(lower(title), lower(${title})) >= ${TITLE_MIN_SIMILARITY}
      order by similarity(lower(title), lower(${title})) desc, sitelinks desc, substring(id from 2)::bigint
      limit 1`);
    return res.rows[0]?.id ?? null;
  };
}
