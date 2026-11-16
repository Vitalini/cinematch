import { sql } from 'drizzle-orm';
import { QUERY_PREFIX, type Embedder } from '../data/embed/model.ts';
import type { Db } from '../db/client.ts';
import { MOODS } from '../engine/moods.ts';
import type { Company, MoodId, RecommendRequest, SeedModifier } from '../engine/types.ts';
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
const MODIFIER_RE = /\b(lighter|darker|shorter|faster)\b/gi;
const SEED_RE = /\b(?:like|similar to)\s+([^,.;!?]+)/i;
/** Words that may start a new clause after a title. */
const CLAUSE_RE = /\s+(?:but|and|with|under|less|for|in|that|which|only|please)\b.*$/i;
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

  const seed = rest.match(SEED_RE);
  if (seed) {
    const full = seed[1]!.trim();
    const clipped = full.replace(CLAUSE_RE, '').trim();
    const tried = [full, clipped].filter((t, i, all) => t && all.indexOf(t) === i);
    for (const title of tried) {
      const filmId = await resolveTitle(title);
      if (!filmId) continue;
      const tail = full.slice(title.length);
      rest = (rest.slice(0, seed.index) + ' ' + tail + rest.slice(seed.index! + seed[0].length)).replace(/\s+/g, ' ').trim();
      const modifiers = [...new Set([...rest.matchAll(MODIFIER_RE)].map((m) => m[1]!.toLowerCase() as SeedModifier))].sort();
      rest = rest.replace(MODIFIER_RE, ' ').replace(/\s+/g, ' ').trim();
      out.seed = { filmId, modifiers };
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

/** Free text to request fields: rules first, then the rest embedded with the query prefix. */
export async function parseText(text: string, deps: ParseDeps): Promise<ParsedText> {
  const out = await parseRules(text, deps.resolveTitle);
  if (!hasContent(out.rest)) return out;
  const [queryVector] = await deps.embedder.embed([QUERY_PREFIX + out.rest]);
  out.request.queryVector = queryVector!;
  const moodId = nearestMood(queryVector!, await moodVectors(deps.embedder));
  if (moodId) out.request.moodId = moodId;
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
