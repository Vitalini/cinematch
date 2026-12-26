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
const qid = z.string().max(16).regex(/^Q\d+$/, 'expected a Wikidata QID').describe('A Wikidata id, such as Q184843.');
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
    loved: z.array(qid).max(20).default([]).describe('Films the person loved. They are not picked.'),
    disliked: z.array(qid).max(20).default([]).describe('Films the person disliked. They are not picked.'),
    seen: z.array(qid).max(200).default([]).describe('Films the person has seen. They are not picked.'),
  })
  .strict()
  .refine(({ loved, disliked, seen }) => new Set([...loved, ...disliked, ...seen]).size === [loved, disliked, seen].reduce((n, list) => n + new Set(list).size, 0), {
    message: 'expected each film in one list only',
  })
  .describe('What the person thinks of some films. A film may stand in one list only. The server does not store it.');
export type Taste = z.output<typeof taste>;

const mood = z.enum(MOOD_IDS).optional().describe('The mood of the evening.');
const exclude = z.array(qid).max(100).describe('Films that must not appear, for example the ones already shown.');
// Fixed here: the app may change its own default, this version of the API may not.
const k = z.number().int().min(1).max(10).default(5).describe('How many films to pick.');
/** The title search reads nothing shorter. */
const title = z.string().trim().min(2).max(100);

export const recommendRequest = z
  .object({
    mood,
    text: z.string().trim().min(1).max(300).optional().describe('A wish in plain English, such as "a slow film like Arrival".'),
    maxRuntimeMin: z.number().int().min(30).max(400).optional().describe('The longest film, in minutes. The smaller of this and the text wins.'),
    company: z.enum(COMPANIES).optional().describe('Who watches. With kids, here or in the text, only films made for children or families are picked.'),
    years: z
      .object({ from: z.number().int().min(1800).max(2200), to: z.number().int().min(1800).max(2200) })
      .strict()
      .refine(({ from, to }) => from <= to, inOrder)
      .optional()
      .describe('Release years, both included, `from` not after `to`. Wins over the text.'),
    released: z
      .object({ from: day, to: day })
      .strict()
      .refine(({ from, to }) => from <= to, inOrder)
      .optional()
      .describe(`Release days from ${FIRST_DAY}, both included, \`from\` not after \`to\`. Wins over the text. A film known only by its year is outside every range.`),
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

export const freshRequest = z
  .object({
    cinemaRelease: z
      .literal(true)
      .optional()
      .describe(
        'Pick only among films first released in the last 56 days that a source reports in cinemas in some country. It does not say that a cinema shows a film today. New films that the catalogue does not have yet are left out.',
      ),
    mood,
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

export const factsRequest = z.object({ id: qid.describe('The Wikidata id of the film.'), ageBand: ageBand.optional() }).strict();

export const film = z.looseObject({
  id: qid,
  title: z.string().describe('The English title. From Wikidata.'),
  year: z.number().int().nullable().describe('The release year. From Wikidata.'),
  releaseDate: z.iso.date().nullable().describe('The first release day. Null when only the year is known. From Wikidata.'),
  runtimeMin: z.number().int().nullable().describe('The length in minutes. From Wikidata.'),
  genres: z.array(z.string()).describe('The main genre first. Groups of the genres in Wikidata.'),
  fresh: z.boolean().describe('Released in the last 24 months.'),
  minAge: z
    .looseObject({
      value: z.number().int().describe('In years.'),
      basis: z.enum(['rating', 'estimate']).describe('`rating`: from the age rating in Wikidata. `estimate`: a CineMatch tag that no person checked.'),
    })
    .nullable()
    .describe('The lowest suitable age. Null means unknown: treat it as not checked.'),
  wikipediaUrl: z.string().nullable().describe('The English Wikipedia article. The link is from Wikidata.'),
});
export type Film = z.infer<typeof film>;

export const pick = film.extend({
  reason: z.string().describe('One sentence that says why this film. Show it as it is. CineMatch writes it from the facts and tags of its films.'),
  reasons: z.array(z.string()).describe('Every reason as a sentence.'),
});
export type Pick = z.infer<typeof pick>;

/** A mood axis from 1 to 5, named by its two ends. */
const axis = (low: string, high: string) => z.number().int().min(1).max(5).describe(`1 is ${low}, 5 is ${high}.`);

export const filmFacts = film.extend({
  directors: z.array(z.string()).describe('From Wikidata.'),
  cast: z.array(z.string()).describe('In the order of the credits, where it is known. From Wikidata.'),
  moods: z.array(z.enum(MOOD_IDS)).describe('The moods the film fits best, the best first. CineMatch tags.'),
  axes: z
    .looseObject({ tone: axis('light', 'dark'), pace: axis('slow', 'fast'), intensity: axis('calm', 'intense'), complexity: axis('simple', 'complex') })
    .nullable()
    .describe('How the film feels, as CineMatch tags. Null when the film has none.'),
  excerpt: z
    .looseObject({
      text: z.string().describe('Under CC BY-SA 4.0, not CC0.'),
      source: z.string().describe('Where the text comes from.'),
      credit: z.string().describe('Who wrote it. Show it with the text.'),
      licence: z.string().describe('The licence of the text. Show it with the text.'),
      licenceUrl: z.string().describe('The page of the licence. Link it.'),
      url: z.string().describe('The article. Link it.'),
      revisionUrl: z.string().nullable().describe('The version of the article the text comes from. Null when it is not known.'),
      changes: z.string().describe('What CineMatch changed in the text. Show it with the text.'),
    })
    .nullable()
    .describe('The start of the Wikipedia article, under CC BY-SA 4.0. Whoever shows it keeps the credit, the licence, the links and the note on changes. Null without an article text.'),
});
export type FilmFacts = z.infer<typeof filmFacts>;

/** A range as the request was read. */
const range = <T extends z.ZodType>(end: T) => z.looseObject({ from: end.describe('The first one, included.'), to: end.describe('The last one, included.') });

const condition = z.looseObject({
  id: z.string().describe('Names this one condition. The same words give the same id.'),
  kind: z.string().describe('`country_in`, `country_out`, `language_in`, `language_out`, `genre_out`, `minutes` or `less_known` (the best-known quarter of the films is out). More kinds can follow.'),
  codes: z.array(z.string()).optional().describe('ISO codes of the countries or languages, and of former states. A film with one of them meets an `_in` condition and fails an `_out` one.'),
  names: z.array(z.string()).optional().describe('The English names of `codes`, in the same order.'),
  genre: z.string().optional().describe('The genre no pick has.'),
  maxRuntimeMin: z.number().optional().describe('The longest film this condition admits, in minutes.'),
});
export type PublicCondition = z.infer<typeof condition>;

const understood = z.looseObject({
  mood: z.enum(MOOD_IDS).optional().describe('The mood.'),
  company: z.enum(COMPANIES).optional().describe('Who watches.'),
  maxRuntimeMin: z.number().optional().describe('The longest film, in minutes.'),
  genres: z.array(z.string()).optional().describe('The genres the text asks for.'),
  withoutGenres: z.array(z.string()).optional().describe('The genres the text refuses.'),
  years: range(z.number()).optional().describe('Release years.'),
  released: range(z.string()).optional().describe('Release days.'),
  person: z
    .looseObject({ id: z.string().describe('The Wikidata id of the person.'), name: z.string().describe('From Wikidata.'), role: z.enum(['director', 'actor']).describe('What the person did in these films.') })
    .optional()
    .describe('The person the text names: the picks are their films.'),
  series: z
    .looseObject({ id: z.string().describe('The Wikidata id of the series.'), title: z.string().describe('From Wikidata.') })
    .optional()
    .describe('The text names a series: there are no picks.'),
  didYouMean: z
    .looseObject({
      phrase: z.string().describe('The words of the text.'),
      id: qid,
      title: z.string().describe('The title of the film. From Wikidata.'),
      year: z.number().nullable().describe('The release year. From Wikidata.'),
    })
    .optional()
    .describe('The text names a title close to this film: there are no picks.'),
  moodFill: z
    .looseObject({ fit: z.number().describe('How many picks fit the mood.'), moods: z.array(z.enum(MOOD_IDS)).describe('The close moods.') })
    .optional()
    .describe('Few films for children fit the mood: the first `fit` picks do, the rest fit these close moods.'),
  dropped: z.array(z.string()).optional().describe('Phrases of the text that changed nothing.'),
  conditions: z.array(condition).optional().describe('The hard conditions of the text. Every pick meets all of them, and a film without the fact fails (but for a genre).'),
  unused: z.array(z.string()).optional().describe('Words of the text that no rule uses as a limit: "silent", or a place no condition can name.'),
  notReady: z.array(z.string()).optional().describe('The ids of country and language conditions. The server does not have these facts yet, so there are no picks.'),
  unclear: z.literal(true).optional().describe('The text could not be read, or names a film outside the age band or a person with no film in it: there are no picks.'),
});
export type PublicUnderstood = z.infer<typeof understood>;

/** What every answer says about itself. */
const common = {
  engineVersion: z.string().describe('The version of the ranking rules. Another version may give other picks.'),
  catalogVersion: z.string().describe('The build of the film data. An edit of a title on the server does not change it.'),
  attribution: z.string().describe('The credit line for the data in this answer.'),
  audience: z
    .looseObject({ ageBand: z.enum(AGE_BANDS).describe('The age band the films suit.'), assumed: z.boolean().describe('True when the request had no `ageBand`.') })
    .describe('Who the answer is for.'),
};
export type Common = z.infer<z.ZodObject<typeof common>>;

const picks = z.array(pick).describe('The picks, the best first. The list can be shorter than `k`, or empty.');
const ignoredIds = z.array(qid).describe('Taste ids the catalogue cannot use. They are no error.');

export const recommendResponse = z.looseObject({ items: picks, understood: understood.describe('How the request was read.'), ...common, ignoredIds });
export type RecommendAnswer = z.infer<typeof recommendResponse>;

export const similarResponse = z.looseObject({
  seed: film.describe('The film the picks are like.'),
  alternatives: z.array(film).describe('Other films the title may mean. Send the id of one to start from it.'),
  items: picks,
  ...common,
  ignoredIds,
});
export type SimilarAnswer = z.infer<typeof similarResponse>;

export const freshResponse = z.looseObject({
  items: picks,
  window: range(z.iso.date()).describe('The release days the picks are from. With `cinemaRelease` the first reported release counts, which can differ from `releaseDate`.'),
  ...common,
  ignoredIds,
});
export type FreshAnswer = z.infer<typeof freshResponse>;

export const searchResponse = z.looseObject({ items: z.array(film).describe('The best match first.'), ...common });
export type SearchAnswer = z.infer<typeof searchResponse>;

export const factsResponse = z.looseObject({ film: filmFacts.describe('The facts of the film.'), ...common });
export type FactsAnswer = z.infer<typeof factsResponse>;
