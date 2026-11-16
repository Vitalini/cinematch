import { sql } from 'drizzle-orm';
import { embedPrompts, promptSet, type PromptSet } from '../data/axes/zero-shot.ts';
import { QUERY_PREFIX, type Embedder } from '../data/embed/model.ts';
import type { Db } from '../db/client.ts';
import { AXES, MOOD_GENRES, MOODS, type Axis } from '../engine/moods.ts';
import type { Axes, Company, MoodId, RecommendRequest, SeedModifier } from '../engine/types.ts';
import { dot, meanUnit } from '../engine/vector.ts';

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

/** True when the text has a word that is not filler. */
export const hasContent = (text: string) => text.toLowerCase().split(/[^a-z0-9']+/).some((w) => w !== '' && !FILLER.has(w));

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

/** A text term must move one axis by at least this much (pole-cosine difference against "a film") to set it. */
export const AXIS_TERM_MIN = 0.1;
/** The difference at which an axis reaches its pole. */
export const AXIS_TERM_FULL = 0.15;
const NEUTRAL_TERM = 'a film';
const TERM_SPLIT = /,|;|\band\b|\bbut\b|\bor\b|\bwith\b/i;
const TERM_FILLER = new Set([...FILLER, 'films', 'movies']);

/** Descriptive terms of the text: "a dark, slow, complex film" gives dark, slow and complex. */
export function textTerms(text: string): string[] {
  const terms = text
    .toLowerCase()
    .split(TERM_SPLIT)
    .map((t) => t.split(/[^a-z0-9'-]+/).filter((w) => w !== '' && !TERM_FILLER.has(w)).join(' '))
    .filter((t) => t !== '');
  return [...new Set(terms)];
}

/**
 * Each term speaks to the one axis it moves most. A term that moves its axis by at least
 * `AXIS_TERM_MIN` sets that axis on [0, 1], reaching a pole at `AXIS_TERM_FULL`; when two
 * terms speak to one axis, the stronger one wins. Axes no term speaks to stay unset.
 */
export function axisTargetFromTerms(deltas: ReadonlyArray<Record<Axis, number>>): Partial<Axes> | null {
  const best = new Map<Axis, number>();
  for (const d of deltas) {
    const axis = AXES.reduce((a, b) => (Math.abs(d[b]) > Math.abs(d[a]) ? b : a));
    if (Math.abs(d[axis]) < AXIS_TERM_MIN) continue;
    if (!best.has(axis) || Math.abs(d[axis]) > Math.abs(best.get(axis)!)) best.set(axis, d[axis]);
  }
  if (best.size === 0) return null;
  return Object.fromEntries([...best].map(([a, d]) => [a, 0.5 + 0.5 * Math.max(-1, Math.min(1, d / AXIS_TERM_FULL))]));
}

const poleCache = new WeakMap<Embedder, Promise<PromptSet>>();
const poles = (embedder: Embedder) => {
  let cached = poleCache.get(embedder);
  if (!cached) poleCache.set(embedder, (cached = embedPrompts(embedder).then(promptSet)));
  return cached;
};

/**
 * Maps free text onto the four axes with the pole prompts the tagger uses. Each term is
 * embedded as "a <term> film" and compared with the neutral "a film".
 */
export async function textAxes(text: string, embedder: Embedder): Promise<Partial<Axes> | null> {
  const terms = textTerms(text);
  if (terms.length === 0) return null;
  const { poles: p } = await poles(embedder);
  const raw = (v: Float32Array) => Object.fromEntries(AXES.map((a) => [a, dot(v, p[a].high) - dot(v, p[a].low)])) as Record<Axis, number>;
  const [neutral, ...vectors] = await embedder.embed([NEUTRAL_TERM, ...terms.map((t) => `a ${t} film`)].map((t) => QUERY_PREFIX + t));
  const base = raw(neutral!);
  return axisTargetFromTerms(
    vectors.map((v) => {
      const r = raw(v);
      return Object.fromEntries(AXES.map((a) => [a, r[a] - base[a]])) as Record<Axis, number>;
    }),
  );
}

/**
 * Free text to request fields: rules first, then the rest embedded with the query prefix.
 * Genre words ("courtroom", "sports", "space") become a genre filter and a topical term. A
 * mood is kept next to them only when it stands for one of those genres, so a topic never
 * borrows an unrelated mood; otherwise the text maps onto the axes.
 */
export async function parseText(text: string, deps: ParseDeps): Promise<ParsedText> {
  const out = await parseRules(text, deps.resolveTitle);
  if (!hasContent(out.rest)) return out;
  const [queryVector] = await deps.embedder.embed([QUERY_PREFIX + out.rest]);
  out.request.queryVector = queryVector!;
  const genres = textGenres(out.rest).filter((g) => g !== 'documentary');
  if (genres.length) out.request.genres = genres;
  const moodId = nearestMood(queryVector!, await moodVectors(deps.embedder));
  const topical = genres.length > 0 || out.request.includeDocumentaries === true;
  if (moodId && (!topical || MOOD_GENRES[moodId].some((g) => genres.includes(g)))) {
    out.request.moodId = moodId;
  } else {
    const axisTarget = await textAxes(out.rest, deps.embedder);
    if (axisTarget) out.request.axisTarget = axisTarget;
  }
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
