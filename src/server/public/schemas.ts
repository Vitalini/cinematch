import { z } from 'zod';
import { COMPANIES } from '../../engine/about.ts';
import { MODIFIERS } from '../../engine/modifiers.ts';
import { MOOD_IDS } from '../../engine/moods.ts';

/**
 * The request and response shapes of the public API. This file imports zod and constant lists
 * only, so a client can use it. A request object is strict: an unknown field answers 400. A
 * response object is loose: a later version may add a field.
 */

/** A Wikidata QID; the length cap keeps a long digit string out of the regex and the query. */
const qid = z.string().max(16).regex(/^Q\d+$/, 'expected a Wikidata QID').describe('A Wikidata id such as Q184843.');
export const isQid = (s: string) => qid.safeParse(s).success;

/** The oldest day a date filter takes; the database has no year 0. */
const FIRST_DAY = '1800-01-01';
const day = z.iso.date().refine((d) => d >= FIRST_DAY, `expected a day from ${FIRST_DAY}`);
const inOrder = { message: 'expected from to be at or before to', path: ['from'] };

export const AGE_BANDS = ['under_10', '10_12', '13_15', '16_17', 'adult'] as const;
export type AgeBand = (typeof AGE_BANDS)[number];
/** Nobody said who reads the answer, so the rule of the oldest minors holds. */
export const DEFAULT_BAND: AgeBand = '16_17';

const ageBand = z
  .enum(AGE_BANDS)
  .describe('The ages the answer must suit. Without it, the rule of 16_17 holds. The caller declares it, and some ages are estimates: this is no parental control.');

const taste = z
  .object({
    loved: z.array(qid).max(20).default([]).describe('Films the person loved.'),
    disliked: z.array(qid).max(20).default([]).describe('Films the person disliked. They are not picked.'),
    seen: z.array(qid).max(200).default([]).describe('Films the person has seen. They are not picked.'),
  })
  .strict()
  .refine(({ loved, disliked, seen }) => new Set([...loved, ...disliked, ...seen]).size === [loved, disliked, seen].reduce((n, list) => n + new Set(list).size, 0), {
    message: 'expected each film in one list only',
  });
export type Taste = z.output<typeof taste>;

const exclude = z.array(qid).max(100).describe('Films that must not appear, for example the ones already shown.');
// Fixed here: the app may change its own default, this version of the API may not.
const k = z.number().int().min(1).max(10).default(5).describe('How many films to pick.');
/** The title search reads nothing shorter. */
const title = z.string().trim().min(2).max(100);

export const recommendRequest = z
  .object({
    mood: z.enum(MOOD_IDS).optional().describe('The mood of the evening.'),
    text: z.string().trim().min(1).max(300).optional().describe('A wish in plain English, such as "a slow film like Arrival".'),
    maxRuntimeMin: z.number().int().min(30).max(400).optional().describe('The longest film, in minutes. The smaller of this and the text wins.'),
    company: z.enum(COMPANIES).optional().describe('Who watches. With kids, here or in the text, only films made for children or families are picked.'),
    years: z
      .object({ from: z.number().int().min(1800).max(2200), to: z.number().int().min(1800).max(2200) })
      .strict()
      .refine(({ from, to }) => from <= to, inOrder)
      .optional()
      .describe('Release years, both included. Wins over the text.'),
    released: z
      .object({ from: day, to: day })
      .strict()
      .refine(({ from, to }) => from <= to, inOrder)
      .optional()
      .describe('Release days, both included. Wins over the text. A film known only by its year is outside every range.'),
    ageBand: ageBand.optional(),
    taste: taste.optional(),
    exclude: exclude.optional(),
    k,
  })
  .strict();

export const similarRequest = z
  .object({
    film: title.describe('The film to start from: its Wikidata id, or a title. A title takes the best match of the search.'),
    modifiers: z.array(z.enum(MODIFIERS)).max(4).default([]).describe('How the picks should differ from that film.'),
    ageBand: ageBand.optional(),
    taste: taste.optional(),
    exclude: exclude.optional(),
    k,
  })
  .strict();

/** The parameters of a query string arrive as texts. */
export const searchRequest = z
  .object({
    q: title.describe('A title or a part of it. One wrong letter is no problem.'),
    limit: z.coerce.number().int().min(1).max(30).default(20).describe('How many films to return at most.'),
    ageBand: ageBand.optional(),
  })
  .strict();

export const factsRequest = z.object({ id: qid, ageBand: ageBand.optional() }).strict();

export const film = z.looseObject({
  id: qid,
  title: z.string(),
  year: z.number().int().nullable(),
  releaseDate: z.iso.date().nullable().describe('Null when only the year is known.'),
  runtimeMin: z.number().int().nullable(),
  genres: z.array(z.string()).describe('The main genre first.'),
  fresh: z.boolean().describe('Released in the last 24 months.'),
  minAge: z
    .looseObject({ value: z.number().int(), basis: z.enum(['rating', 'estimate']) })
    .nullable()
    .describe('The lowest suitable age. Null means unknown: treat it as not checked.'),
  wikipediaUrl: z.string().nullable(),
});
export type Film = z.infer<typeof film>;

export const pick = film.extend({
  reason: z.string().describe('One sentence that says why this film. Show it as it is.'),
  reasons: z.array(z.string()).describe('Every reason as a sentence.'),
});
export type Pick = z.infer<typeof pick>;

/** A mood axis from 1 to 5, named by its two ends. */
const axis = (low: string, high: string) => z.number().int().min(1).max(5).describe(`1 is ${low}, 5 is ${high}.`);

const filmFacts = film.extend({
  directors: z.array(z.string()),
  cast: z.array(z.string()).describe('In the order of the credits, where it is known.'),
  moods: z.array(z.enum(MOOD_IDS)).describe('The moods the film fits best, the best first.'),
  axes: z
    .looseObject({ tone: axis('light', 'dark'), pace: axis('slow', 'fast'), intensity: axis('calm', 'intense'), complexity: axis('simple', 'complex') })
    .nullable()
    .describe('Null when the film has no mood tags.'),
  excerpt: z
    .looseObject({
      text: z.string(),
      source: z.string(),
      credit: z.string(),
      licence: z.string(),
      licenceUrl: z.string(),
      url: z.string().describe('The article.'),
      revisionUrl: z.string().nullable().describe('The version of the article the text comes from. Null when it is not known.'),
      changes: z.string(),
    })
    .nullable()
    .describe('The start of the Wikipedia article, under its own licence. Whoever shows it keeps the credit, the licence, the link and the note on changes.'),
});
export type FilmFacts = z.infer<typeof filmFacts>;

const understood = z.looseObject({
  mood: z.enum(MOOD_IDS).optional(),
  company: z.enum(COMPANIES).optional(),
  maxRuntimeMin: z.number().optional(),
  genres: z.array(z.string()).optional(),
  withoutGenres: z.array(z.string()).optional(),
  years: z.looseObject({ from: z.number(), to: z.number() }).optional(),
  released: z.looseObject({ from: z.string(), to: z.string() }).optional(),
  person: z.looseObject({ id: z.string(), name: z.string(), role: z.enum(['director', 'actor']) }).optional().describe('The person the text names: the picks are their films.'),
  series: z.looseObject({ id: z.string(), title: z.string() }).optional().describe('The text names a series: there are no picks.'),
  didYouMean: z
    .looseObject({ phrase: z.string(), id: qid, title: z.string(), year: z.number().nullable() })
    .optional()
    .describe('The text names a title close to this film: there are no picks.'),
  moodFill: z
    .looseObject({ fit: z.number(), moods: z.array(z.enum(MOOD_IDS)) })
    .optional()
    .describe('Few films for children fit the mood: the first `fit` picks do, the rest fit these close moods.'),
  dropped: z.array(z.string()).optional().describe('Phrases of the text that changed nothing.'),
  unclear: z.literal(true).optional().describe('The text could not be read, or names a film outside the age band: there are no picks.'),
});
export type PublicUnderstood = z.infer<typeof understood>;

/** What every answer says about itself. */
const common = {
  engineVersion: z.string(),
  catalogVersion: z.string().describe('The build of the film data.'),
  attribution: z.string(),
  audience: z.looseObject({ ageBand: z.enum(AGE_BANDS), assumed: z.boolean() }).describe('The age band of the answer, and whether it was assumed because the request had none.'),
};
export type Common = z.infer<z.ZodObject<typeof common>>;

const ignoredIds = z.array(qid).describe('Taste ids the catalogue cannot use.');

export const recommendResponse = z.looseObject({ items: z.array(pick), understood, ...common, ignoredIds });
export type RecommendAnswer = z.infer<typeof recommendResponse>;

export const similarResponse = z.looseObject({
  seed: film.describe('The film the picks are like.'),
  alternatives: z.array(film).describe('Other films the title may mean. Send the id of one to start from it.'),
  items: z.array(pick),
  ...common,
  ignoredIds,
});
export type SimilarAnswer = z.infer<typeof similarResponse>;

export const searchResponse = z.looseObject({ items: z.array(film), ...common });
export type SearchAnswer = z.infer<typeof searchResponse>;

export const factsResponse = z.looseObject({ film: filmFacts, ...common });
export type FactsAnswer = z.infer<typeof factsResponse>;
