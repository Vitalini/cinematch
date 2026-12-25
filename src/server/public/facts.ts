import { shortened } from '../../data/wikipedia/sentences.ts';
import { requestDay } from '../request-day.ts';
import { wikipediaUrl } from '../wikipedia-url.ts';
import { filmShape, type FilmDetails } from './films.ts';
import { commonFields, json, readParams, unknownFilm } from './respond.ts';
import type { PublicRuntime } from './runtime.ts';
import { DEFAULT_BAND, factsRequest, type FactsAnswer, type FilmFacts } from './schemas.ts';

const EXCERPT_CHARS = 300;

/** The start of the article with all its licence asks for. Without an article to link there is no credit, so there is no text. */
function excerptOf({ lead, article, revision }: FilmDetails): FilmFacts['excerpt'] {
  if (!lead || !article) return null;
  return {
    text: shortened(lead, EXCERPT_CHARS),
    source: 'English Wikipedia',
    credit: 'English Wikipedia contributors',
    licence: 'CC BY-SA 4.0',
    licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    url: wikipediaUrl(article),
    revisionUrl: revision && `https://en.wikipedia.org/w/index.php?oldid=${revision}`,
    changes: 'cleaned and shortened',
  };
}

/** `GET /api/public/v1/films/{id}?ageBand=`: the facts of one film. */
export async function handlePublicFacts(rt: PublicRuntime, req: Request, id: string): Promise<Response> {
  const query = readParams(req, factsRequest, { id });
  if (!query.ok) return query.res;
  const { ageBand } = query.value;
  const today = requestDay();
  if (!(await rt.admitted(ageBand ?? DEFAULT_BAND, today)).has(id)) return unknownFilm();
  const [[film], details] = await Promise.all([rt.films([id], today), rt.details(id)]);
  if (!film || !details) return unknownFilm();
  const { directors, cast, moods } = details;
  const excerpt = excerptOf(details);
  const common = commonFields(rt, ageBand);
  return json({
    film: { ...filmShape(film), directors, cast, moods, axes: film.look ?? null, excerpt },
    ...common,
    attribution: excerpt ? `${common.attribution} Excerpt from ${excerpt.source} by ${excerpt.credit} (${excerpt.licence}), ${excerpt.changes}.` : common.attribution,
  } satisfies FactsAnswer);
}
