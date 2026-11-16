import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { MOODS } from '../../../engine/moods.ts';
import type { MoodId } from '../../../engine/types.ts';

export const METHOD_VERSION = 'haiku-1';
/** The film text in a prompt is cut to this many characters (about 400 tokens). */
export const MAX_TEXT_CHARS = 1600;

/** One film as the tagger sees it: Wikidata facts and its English Wikipedia text. */
export interface TagFilm {
  id: string;
  title: string;
  year: number | null;
  runtimeMin: number | null;
  genres: readonly string[];
  mpaRating: string | null;
  text: string;
  textHash: string;
}

const MOOD_IDS = MOODS.map((m) => m.id) as [MoodId, ...MoodId[]];
const axis = z.number().int().min(1).max(5);

/** The tool input the model returns for one film. */
export const tagInputSchema = z
  .object({
    tone: axis,
    pace: axis,
    intensity: axis,
    complexity: axis,
    moods: z.array(z.object({ id: z.enum(MOOD_IDS), fit: z.number().min(0).max(1) }).strict()).max(3),
    family_ok: z.boolean(),
  })
  .strict();
export type TagInput = z.infer<typeof tagInputSchema>;

const axisSchema = (description: string) => ({ type: 'integer', minimum: 1, maximum: 5, description });

export const TAG_TOOL: Anthropic.Tool = {
  name: 'tag_film',
  description: 'Records the mood axes, up to three fitting moods and the family flag of one film.',
  input_schema: {
    type: 'object',
    additionalProperties: false,
    required: ['tone', 'pace', 'intensity', 'complexity', 'moods', 'family_ok'],
    properties: {
      tone: axisSchema('1 light and cheerful ... 5 bleak and dark'),
      pace: axisSchema('1 slow and contemplative ... 5 fast and kinetic'),
      intensity: axisSchema('1 easy, low stakes ... 5 harrowing, draining'),
      complexity: axisSchema('1 simple, easy to follow ... 5 demanding, puzzle-like'),
      moods: {
        type: 'array',
        maxItems: 3,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'fit'],
          properties: { id: { type: 'string', enum: MOOD_IDS }, fit: { type: 'number', minimum: 0, maximum: 1 } },
        },
      },
      family_ok: { type: 'boolean', description: 'True when the film suits children watching with their family.' },
    },
  },
};

export const TAG_SYSTEM = [
  'You tag films for a mood-based film recommender.',
  'Rate each film on four axes from 1 to 5, as a viewer would feel it, not as the genre suggests:',
  '- tone: 1 light and cheerful, 5 bleak and dark',
  '- pace: 1 slow and contemplative, 5 fast and kinetic',
  '- intensity: 1 easy with low stakes, 5 harrowing and emotionally draining',
  '- complexity: 1 simple and easy to follow, 5 demanding and puzzle-like',
  'Then list up to three moods the film fits, the best first, each with a fit from 0 to 1. Leave out moods that fit below 0.6.',
  `Moods: ${MOODS.map((m) => `${m.id} (${m.label}: ${m.prompts[0]})`).join('; ')}.`,
  'family_ok is true only when children can watch it with their family: no strong violence, horror or sexual content.',
  'Use only the facts and the text given. Answer with the tag_film tool only.',
].join('\n');

/** The user message for one film. */
export function filmPrompt(f: TagFilm): string {
  const facts = [
    `Title: ${f.title}`,
    f.year != null ? `Year: ${f.year}` : null,
    f.runtimeMin != null ? `Runtime: ${f.runtimeMin} min` : null,
    f.genres.length ? `Genres: ${f.genres.join(', ')}` : null,
    f.mpaRating ? `MPA rating: ${f.mpaRating}` : null,
  ].filter((l) => l != null);
  return `${facts.join('\n')}\n\nText:\n${f.text.slice(0, MAX_TEXT_CHARS)}`;
}
