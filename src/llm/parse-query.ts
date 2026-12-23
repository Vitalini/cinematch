import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { QUERY_PREFIX } from '../data/embed/model.ts';
import { MOOD_GENRES, MOOD_IDS, MOODS } from '../engine/moods.ts';
import type { SeedModifier } from '../engine/types.ts';
import { hasContent, leftOutGenres, readNegations, readRecency, readTopic, TEXT_GENRE_BUCKETS, wordAxes, type ParseDeps, type ParsedText } from '../server/parse-text.ts';
import type { Llm } from './client.ts';

const MODIFIERS = ['lighter', 'darker', 'shorter', 'faster', 'newer'] as const satisfies readonly SeedModifier[];
const COMPANIES = ['solo', 'couple', 'kids'] as const;

/** What the model may return: the fields the rule-based parser extracts, and nothing else. */
export const parsedQuerySchema = z
  .object({
    maxRuntimeMin: z.number().int().min(30).max(400).optional(),
    company: z.enum(COMPANIES).optional(),
    moodId: z.enum(MOOD_IDS).optional(),
    genres: z.array(z.enum(TEXT_GENRE_BUCKETS as [string, ...string[]])).max(4).optional(),
    seedTitle: z.string().min(1).max(120).optional(),
    modifiers: z.array(z.enum(MODIFIERS)).max(4).optional(),
    lesserKnown: z.boolean().optional(),
    includeDocumentaries: z.boolean().optional(),
    descriptive: z.string().max(300).optional(),
  })
  .strict();
export type ParsedQuery = z.infer<typeof parsedQuerySchema>;

export const PARSE_TOOL: Anthropic.Tool = {
  name: 'set_request',
  description: 'Records the constraints a viewer typed for tonight\'s film. Leave out every field the text does not state.',
  input_schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      maxRuntimeMin: { type: 'integer', minimum: 30, maximum: 400, description: 'Longest runtime the viewer accepts, in minutes. "short" means 100.' },
      company: { type: 'string', enum: [...COMPANIES], description: 'Who is watching: kids or family means kids; a date or a partner means couple; alone means solo.' },
      moodId: { type: 'string', enum: MOOD_IDS, description: 'The one mood the text clearly asks for.' },
      genres: { type: 'array', items: { type: 'string', enum: TEXT_GENRE_BUCKETS }, description: 'Genres the text names as a topic.' },
      seedTitle: { type: 'string', description: 'The film title after "like" or "similar to", copied exactly as the viewer typed it. Never add a title the viewer did not type.' },
      modifiers: { type: 'array', items: { type: 'string', enum: [...MODIFIERS] }, description: 'How the picks should differ from that film.' },
      lesserKnown: { type: 'boolean', description: 'True when the viewer asks for lesser-known or hidden films.' },
      includeDocumentaries: { type: 'boolean', description: 'True when the viewer asks for a documentary.' },
      descriptive: { type: 'string', description: 'The words that describe the wanted film (tone, pace, topic), without the runtime, company and seed.' },
    },
  },
};

export const PARSE_SYSTEM = [
  'You turn a short free-text film request into structured constraints for a recommender.',
  'Only copy what the text states. Do not invent constraints, and never name a film the text does not name.',
  `Moods: ${MOODS.map((m) => `${m.id} (${m.label})`).join(', ')}.`,
  'Answer with the set_request tool only.',
].join('\n');

/**
 * The LLM version of `parseText`: the same request shape, or null so the caller falls back to
 * the rules. The seed must be a title the user typed, and it resolves through the catalog;
 * modifiers count only with a seed, as in the rules.
 */
export async function llmParseText(text: string, llm: Llm, deps: ParseDeps): Promise<ParsedText | null> {
  const q = await llm.callTool({ system: PARSE_SYSTEM, user: text, tool: PARSE_TOOL, schema: parsedQuerySchema, maxTokens: 1024 });
  if (!q) return null;
  const out: ParsedText['request'] = {};
  // As in the rules, a negated genre ("no horror", "not a thriller") names nothing, so it lifts no never
  // genre; it leaves the genre out of this request, and out of the model's genres.
  const negations = readNegations(text);
  // The model returns no dates: the rules read "new", "this year" and a typed year here too.
  const { text: topic, ...dated } = readRecency(negations.text, deps.names);
  readTopic(topic, out);
  const left = leftOutGenres(negations, negations.text);
  if (left.without.length) out.withoutGenres = left.without;
  const ruledOut = new Set(left.without);
  if (q.maxRuntimeMin != null) out.maxRuntimeMin = q.maxRuntimeMin;
  if (q.company) out.company = q.company;
  if (q.includeDocumentaries) out.includeDocumentaries = true;
  if (q.lesserKnown) out.lesserKnown = true;

  const typed = q.seedTitle && text.toLowerCase().includes(q.seedTitle.trim().toLowerCase()) ? q.seedTitle.trim() : null;
  const hit = typed ? deps.names.title(typed) : null;
  const seedId = hit?.kind === 'film' ? hit.id : null;
  if (seedId) out.seed = { filmId: seedId, modifiers: [...new Set(q.modifiers ?? [])].sort() };

  const rest = (q.descriptive ?? '').trim();
  if (!hasContent(rest)) {
    if (q.moodId) out.moodId = q.moodId;
    return { request: out, rest, ...dated };
  }
  const [queryVector] = await deps.embedder.embed([QUERY_PREFIX + rest]);
  out.queryVector = queryVector!;
  const genres = (q.genres ?? []).filter((g) => g !== 'documentary' && !ruledOut.has(g));
  if (genres.length) out.genres = genres;
  if (q.moodId && (genres.length === 0 || MOOD_GENRES[q.moodId].some((g) => genres.includes(g)))) out.moodId = q.moodId;
  const axisTarget = wordAxes(rest);
  if (axisTarget) out.axisTarget = axisTarget;
  return { request: out, rest, ...dated };
}
