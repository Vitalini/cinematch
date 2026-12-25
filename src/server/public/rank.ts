import type { CandidateSource, Company, RecommendProfile } from '../../engine/types.ts';
import { buildProfile, type Reaction } from '../build-profile.ts';
import { recommendCore, type CoreAnswer, type CoreBody, type ExplicitFields } from '../recommend-core.ts';
import { filmShape, type PublicFilm } from './films.ts';
import { bandRule, type PublicRuntime } from './runtime.ts';
import type { AgeBand, Pick, Taste } from './schemas.ts';

const reactionsOf = ({ loved, disliked, seen }: Taste): Reaction[] => [
  ...loved.map((filmId): Reaction => ({ filmId, kind: 'love' })),
  ...disliked.map((filmId): Reaction => ({ filmId, kind: 'dislike' })),
  ...seen.map((filmId): Reaction => ({ filmId, kind: 'seen' })),
];

/** The engine profile a request describes, and the taste ids the catalogue cannot use. */
async function profileOf(rt: PublicRuntime, source: CandidateSource, taste: Taste | undefined, band: AgeBand, today: string): Promise<{ profile: RecommendProfile; ignoredIds: string[] }> {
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

interface RankInput {
  body: CoreBody;
  explicit?: ExplicitFields;
  taste: Taste | undefined;
  band: AgeBand;
  today: string;
}

interface Ranked {
  answer: CoreAnswer<PublicFilm>;
  items: Pick[];
  ignoredIds: string[];
}

/** Ranks for a request alone: its taste is the profile, and its band holds for every film the answer names. */
export async function rankPublic(rt: PublicRuntime, { body, explicit, taste, band, today }: RankInput): Promise<Ranked> {
  const source = rt.requestSource();
  const { profile, ignoredIds } = await profileOf(rt, source, taste, band, today);
  const allowed = async (company: Company) => {
    const inBand = await rt.admitted(band, today);
    if (company !== 'kids') return inBand;
    const forChildren = await rt.admitted('under_10', today);
    return new Set([...inBand].filter((id) => forChildren.has(id)));
  };
  const answer = await recommendCore(
    {
      source,
      catalogVersion: rt.catalogVersion,
      embedder: rt.embedder,
      searchIndex: rt.searchIndex,
      films: (ids) => rt.films(ids, today),
      knowsWord: rt.knowsWord,
    },
    // An empty `taken` leaves out the count of the limits to take away: no field of the answer shows it.
    { body: { ...body, taken: [] }, profile, today, explicit, allowed },
  );
  return { answer, items: answer.picks.map(({ film, line, reasons }) => ({ ...filmShape(film), reason: line.why, reasons })), ignoredIds };
}
