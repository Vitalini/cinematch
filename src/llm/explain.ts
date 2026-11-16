import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import type { Llm } from './client.ts';
import { checkWhy } from './fact-check.ts';

/**
 * The selection facts of one pick, as the prompt carries them: catalog facts from Wikidata and
 * the template reason lines. Nothing else about the film reaches the model.
 */
export interface PickFacts {
  filmId: string;
  title: string;
  year: number | null;
  runtimeMin: number | null;
  genres: readonly string[];
  /** The template reason lines, the strongest first. */
  reasons: readonly string[];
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
  'You reword the reasons a recommender gives for each film into one warm, plain sentence.',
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

/**
 * Reworded "why" lines by film id. A line is kept only when it passes the fact check against
 * its own pick's facts; every other pick keeps its template line. Null when the call failed.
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
    if (pick && !lines.has(filmId) && checkWhy(why, factLines(pick))) lines.set(filmId, why.trim());
  }
  return lines;
}
