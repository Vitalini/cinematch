import { z } from 'zod';

const axis = z.number().int().min(1).max(5);

/** One tagged film. Both taggers (zero-shot and the optional LLM one) write this shape; the tag file writes `tags` rows. */
export const filmTagSchema = z.object({
  film_id: z.string().regex(/^Q\d+$/),
  axes: z.object({ tone: axis, pace: axis, intensity: axis, complexity: axis }),
  moods: z.array(z.object({ id: z.string(), fit: z.number().min(0).max(1) })).max(3),
  family_ok: z.boolean(),
  method: z.enum(['zero_shot', 'haiku', 'tags']),
  method_version: z.string(),
});
export type FilmTag = z.infer<typeof filmTagSchema>;
