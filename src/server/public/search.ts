import { requestDay } from '../request-day.ts';
import { queryIndex } from '../search.ts';
import { filmShape, type PublicFilm } from './films.ts';
import { commonFields, json } from './respond.ts';
import type { Operation } from './route.ts';
import type { PublicRuntime } from './runtime.ts';
import { DEFAULT_BAND, searchRequest, type AgeBand, type SearchAnswer } from './schemas.ts';

/** The best title matches a caller of this band may see. The others stay out before the limit counts. */
export async function filmsByTitle(rt: PublicRuntime, title: string, limit: number, band: AgeBand, today: string): Promise<PublicFilm[]> {
  const hits = queryIndex(await rt.searchIndex(), title, { limit, embeddedOnly: true, only: await rt.admitted(band, today) });
  return rt.films(hits.map((h) => h.id), today);
}

/** `GET /api/public/v1/films/search?q=&limit=&ageBand=`: films by title. */
export const search: Operation<typeof searchRequest> = {
  name: 'search',
  slot: 'lookup',
  request: searchRequest,
  async answer(rt, { q, limit, ageBand }) {
    const films = await filmsByTitle(rt, q, limit, ageBand ?? DEFAULT_BAND, requestDay());
    return json({ items: films.map(filmShape), ...commonFields(rt, ageBand) } satisfies SearchAnswer);
  },
};
