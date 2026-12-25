import type { CandidateSource, Company, RecommendProfile } from '../../engine/types.ts';
import { buildProfile, type Reaction } from '../build-profile.ts';
import { recommendCore, type CoreAnswer } from '../recommend-core.ts';
import { requestDay } from '../request-day.ts';
import { filmShape, type PublicFilm } from './films.ts';
import { fail, json, readBody } from './respond.ts';
import { bandRule, ModelUnavailable, type Band, type PublicRuntime } from './runtime.ts';
import { recommendRequest, type PublicUnderstood, type RecommendAnswer, type Taste } from './schemas.ts';

const ATTRIBUTION = 'Film facts from Wikidata (CC0). Mood tags and age estimates from CineMatch (CC0).';

const reactionsOf = ({ loved, disliked, seen }: Taste): Reaction[] => [
  ...loved.map((filmId): Reaction => ({ filmId, kind: 'love' })),
  ...disliked.map((filmId): Reaction => ({ filmId, kind: 'dislike' })),
  ...seen.map((filmId): Reaction => ({ filmId, kind: 'seen' })),
];

/** The engine profile a request describes, and the taste ids the catalogue cannot use. */
async function profileOf(rt: PublicRuntime, source: CandidateSource, taste: Taste | undefined, band: Band, today: string): Promise<{ profile: RecommendProfile; ignoredIds: string[] }> {
  const reactions = taste ? reactionsOf(taste) : [];
  // The source resolves hidden films too, so the ids are checked before any vector is read. The
  // caller sent these films and a reason may name them, so the band does not filter them.
  const usable = reactions.length ? await rt.admitted('adult', today) : new Set<string>();
  const known = reactions.filter((r) => usable.has(r.filmId));
  const films = await source.films([...new Set(known.map((r) => r.filmId))]);
  return {
    profile: { ...buildProfile(known, new Map(films.map((f) => [f.id, f.embedding]))), suitability: bandRule(band, today) },
    ignoredIds: [...new Set(reactions.flatMap((r) => (usable.has(r.filmId) ? [] : [r.filmId])))],
  };
}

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
  const today = requestDay();
  const band = ageBand ?? 'assumed';
  const source = rt.requestSource();
  const { profile, ignoredIds } = await profileOf(rt, source, taste, band, today);

  const allowed = async (company: Company) => {
    const inBand = await rt.admitted(band, today);
    if (company !== 'kids') return inBand;
    const forChildren = await rt.admitted('under_10', today);
    return new Set([...inBand].filter((id) => forChildren.has(id)));
  };
  let answer: CoreAnswer<PublicFilm>;
  try {
    answer = await recommendCore(
      {
        source,
        catalogVersion: rt.catalogVersion,
        embedder: rt.embedder,
        searchIndex: rt.searchIndex,
        films: (ids) => rt.films(ids, today),
        knowsWord: rt.knowsWord,
      },
      // An empty `taken` leaves out the count of the limits to take away: no field of the answer shows it.
      { body: { moodId: mood, text, maxRuntimeMin, exclude, k, taken: [] }, profile, today, explicit: { years, released, company }, allowed },
    );
  } catch (err) {
    if (err instanceof ModelUnavailable) return fail(503, 'model_unavailable', 'Typed text needs the language model, and it is not available. A request with a mood works without it.');
    throw err;
  }

  return json({
    items: answer.picks.map(({ film, line, reasons }) => ({ ...filmShape(film), reason: line.why, reasons })),
    understood: understoodOf(answer),
    engineVersion: answer.result.engineVersion,
    catalogVersion: answer.result.catalogVersion,
    attribution: ATTRIBUTION,
    audience: { ageBand: ageBand ?? '16_17', assumed: ageBand == null },
    ignoredIds,
  } satisfies RecommendAnswer);
}
