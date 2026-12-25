import { requestDay } from '../request-day.ts';
import { queryIndex } from '../search.ts';
import { filmShape, type PublicFilm } from './films.ts';
import { commonFields, json, readParams } from './respond.ts';
import type { Band, PublicRuntime } from './runtime.ts';
import { searchRequest, type SearchAnswer } from './schemas.ts';

/** The best title matches a caller of this band may see. The others stay out before the limit counts. */
export async function filmsByTitle(rt: PublicRuntime, title: string, limit: number, band: Band, today: string): Promise<PublicFilm[]> {
  const hits = queryIndex(await rt.searchIndex(), title, { limit, embeddedOnly: true, only: await rt.admitted(band, today) });
  return rt.films(hits.map((h) => h.id), today);
}

/** `GET /api/public/v1/films/search?q=&limit=&ageBand=`: films by title. */
export async function handlePublicSearch(rt: PublicRuntime, req: Request): Promise<Response> {
  const query = readParams(req, searchRequest);
  if (!query.ok) return query.res;
  const { q, limit, ageBand } = query.value;
  const films = await filmsByTitle(rt, q, limit, ageBand ?? 'assumed', requestDay());
  return json({ items: films.map(filmShape), ...commonFields(rt, ageBand) } satisfies SearchAnswer);
}
