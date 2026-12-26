import type { Condition } from '../conditions.ts';
import type { CoreAnswer } from '../recommend-core.ts';
import { requestDay } from '../request-day.ts';
import type { PublicFilm } from './films.ts';
import { rankPublic } from './rank.ts';
import { commonFields, fail, json } from './respond.ts';
import type { Operation } from './route.ts';
import { ModelUnavailable } from './runtime.ts';
import { DEFAULT_BAND, recommendRequest, type PublicCondition, type PublicUnderstood, type RecommendAnswer } from './schemas.ts';

/** One condition of the text. "Not scary" is a genre left out like any other. */
const publicCondition = (c: Condition): PublicCondition => ({
  id: c.id,
  kind: c.kind,
  ...('codes' in c && { codes: [...c.codes], names: c.names }),
  ...(c.kind === 'genre_out' && { genre: c.genre }),
  ...(c.kind === 'minutes' && { maxRuntimeMin: c.max }),
});

function understoodOf({ request, understood: u }: CoreAnswer<PublicFilm>): PublicUnderstood {
  return {
    mood: u.moodId,
    company: u.company,
    maxRuntimeMin: u.maxRuntimeMin,
    genres: u.genres,
    withoutGenres: request.withoutGenres?.length ? request.withoutGenres : undefined,
    years: u.era,
    released: request.released && { from: request.released.from, to: request.released.to },
    person: u.person && { id: u.person.id, name: u.person.name, role: u.person.role },
    series: u.series && { id: u.series.id, title: u.series.title },
    didYouMean: u.didYouMean && { phrase: u.didYouMean.phrase, id: u.didYouMean.filmId, title: u.didYouMean.title, year: u.didYouMean.year },
    moodFill: u.kidsFill && { fit: u.kidsFill.fit, moods: u.kidsFill.moods },
    dropped: u.dropped && [...new Set(u.dropped.map((d) => d.phrase))],
    conditions: u.conditions?.map(publicCondition),
    unused: u.unknown,
    notReady: u.notReady,
    unclear: u.unclear,
  };
}

/** `POST /api/public/v1/recommend`: picks for the request alone. It reads no profile and saves no request. */
export const recommend: Operation<typeof recommendRequest> = {
  name: 'recommend',
  slot: 'engine',
  request: recommendRequest,
  async answer(rt, { mood, text, maxRuntimeMin, company, years, released, ageBand, taste, exclude, k }) {
    try {
      const { answer, items, ignoredIds } = await rankPublic(rt, {
        body: { moodId: mood, text, maxRuntimeMin, exclude, k },
        explicit: { years, released, company },
        taste,
        band: ageBand ?? DEFAULT_BAND,
        today: requestDay(),
      });
      return json({ items, understood: understoodOf(answer), ...commonFields(rt, ageBand), ignoredIds } satisfies RecommendAnswer);
    } catch (err) {
      if (err instanceof ModelUnavailable) return fail('model_unavailable', 'Typed text needs the language model, and it is not available. A request with a mood works without it.');
      throw err;
    }
  },
};
