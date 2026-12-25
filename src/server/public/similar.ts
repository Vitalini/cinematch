import { requestDay } from '../request-day.ts';
import { filmShape, type PublicFilm } from './films.ts';
import { rankPublic } from './rank.ts';
import { commonFields, json, unknownFilm } from './respond.ts';
import type { Operation } from './route.ts';
import type { PublicRuntime } from './runtime.ts';
import { DEFAULT_BAND, isQid, similarRequest, type AgeBand, type SimilarAnswer } from './schemas.ts';
import { filmsByTitle } from './search.ts';

/** How many other films a title may mean. */
const ALTERNATIVES = 4;

/** The film an id or a title names, then the other matches of the title. Empty when the band admits none. */
async function matches(rt: PublicRuntime, named: string, band: AgeBand, today: string): Promise<PublicFilm[]> {
  if (!isQid(named)) return filmsByTitle(rt, named, 1 + ALTERNATIVES, band, today);
  return (await rt.admitted(band, today)).has(named) ? rt.films([named], today) : [];
}

/** `POST /api/public/v1/similar`: picks like one film. */
export const similar: Operation<typeof similarRequest> = {
  name: 'similar',
  slot: 'engine',
  request: similarRequest,
  async answer(rt, { film, modifiers, ageBand, taste, exclude, k }) {
    const band = ageBand ?? DEFAULT_BAND;
    const today = requestDay();
    const [seed, ...alternatives] = await matches(rt, film, band, today);
    if (!seed) return unknownFilm();
    const { items, ignoredIds } = await rankPublic(rt, { body: { seed: { filmId: seed.id, modifiers: [...new Set(modifiers)] }, exclude, k }, taste, band, today });
    return json({ seed: filmShape(seed), alternatives: alternatives.map(filmShape), items, ...commonFields(rt, ageBand), ignoredIds } satisfies SimilarAnswer);
  },
};
