import type { CoreAnswer } from '../recommend-core.ts';
import { requestDay } from '../request-day.ts';
import type { PublicFilm } from './films.ts';
import { rankPublic } from './rank.ts';
import { commonFields, fail, json, readBody } from './respond.ts';
import { ModelUnavailable, type PublicRuntime } from './runtime.ts';
import { DEFAULT_BAND, recommendRequest, type PublicUnderstood, type RecommendAnswer } from './schemas.ts';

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
    unclear: u.unclear,
  };
}

/** `POST /api/public/v1/recommend`: picks for the request alone. It reads no profile and stores nothing. */
export async function handlePublicRecommend(rt: PublicRuntime, req: Request): Promise<Response> {
  const body = await readBody(req, recommendRequest);
  if (!body.ok) return body.res;
  const { mood, text, maxRuntimeMin, company, years, released, ageBand, taste, exclude, k } = body.value;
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
    if (err instanceof ModelUnavailable) return fail(503, 'model_unavailable', 'Typed text needs the language model, and it is not available. A request with a mood works without it.');
    throw err;
  }
}
