import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import type { Llm } from './client.ts';
import { checkWhy } from './fact-check.ts';

/**
 * The selection facts of one pick, as the prompt carries them: catalog facts from Wikidata and
 * the template line of its card. Nothing else about the film reaches the model.
 */
export interface PickFacts {
  filmId: string;
  title: string;
  year: number | null;
  runtimeMin: number | null;
  genres: readonly string[];
  /** The template line to reword. */
  reasons: readonly string[];
  /** What the reworded line must still say: a film title, or both feel words. */
  lead: readonly string[];
}

export const whySchema = z.object({ picks: z.array(z.object({ filmId: z.string(), why: z.string() }).strict()).max(10) }).strict();

export const WHY_TOOL: Anthropic.Tool = {
  name: 'write_why',
  description: 'Records one short "why this film tonight" line per pick.',
  input_schema: {
    type: 'object',
    additionalProperties: false,
    required: ['picks'],
    properties: {
      picks: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['filmId', 'why'],
          properties: { filmId: { type: 'string' }, why: { type: 'string', description: 'One sentence, at most 20 words.' } },
        },
      },
    },
  },
};

export const WHY_SYSTEM = [
  'You reword the reason a recommender gives for each film into one warm, plain sentence.',
  'Keep the film title or the words about how the film feels that the reason names, and start each sentence in its own way.',
  'Use only the facts given for that film. Do not add any film, person, award, number or plot detail that is not in its facts, and do not mention the other films in the list.',
  'Answer with the write_why tool only, one entry per film id.',
].join('\n');

/** The facts of a pick as text, which is both the prompt and what the fact check allows. */
export const factLines = (p: PickFacts) => [
  `${p.title}${p.year != null ? ` (${p.year})` : ''}`,
  ...(p.runtimeMin != null ? [`${p.runtimeMin} min`] : []),
  ...(p.genres.length ? [p.genres.join(', ')] : []),
  ...p.reasons,
];

/** Where a line says a part of its lead as whole words, or -1: a title as it is written, a feel word in any case. */
export function leadAt(line: string, part: string): number {
  const literal = part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return line.search(new RegExp(`(?<![\\p{L}\\p{N}])${literal}(?![\\p{L}\\p{N}])`, /\p{Lu}/u.test(part) ? 'u' : 'iu'));
}

/**
 * Reworded "why" lines by film id. A line is kept only when it still says its lead and passes the
 * fact check against its own pick's facts; every other pick keeps its template line. Null when the call failed.
 */
export async function llmExplain(picks: readonly PickFacts[], llm: Llm): Promise<Map<string, string> | null> {
  if (picks.length === 0) return new Map();
  const user = JSON.stringify(picks.map((p) => ({ filmId: p.filmId, facts: factLines(p) })));
  const out = await llm.callTool({ system: WHY_SYSTEM, user, tool: WHY_TOOL, schema: whySchema, maxTokens: 2048 });
  if (!out) return null;
  const byId = new Map(picks.map((p) => [p.filmId, p]));
  const lines = new Map<string, string>();
  for (const { filmId, why } of out.picks) {
    const pick = byId.get(filmId);
    if (pick && !lines.has(filmId) && pick.lead.every((part) => leadAt(why, part) >= 0) && checkWhy(why, factLines(pick))) lines.set(filmId, why.trim());
  }
  return lines;
}
