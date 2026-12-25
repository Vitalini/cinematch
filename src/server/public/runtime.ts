import type { Embedder } from '../../data/embed/model.ts';
import { NO_RULE, type Suitability } from '../../engine/age.ts';
import { freshWindow } from '../../engine/fresh.ts';
import type { SimilarityScale } from '../../engine/scale.ts';
import type { CandidateSource } from '../../engine/types.ts';
import { admittedIds, createPgSource } from '../candidates.ts';
import { catalogKnowsAWord } from '../parse-text.ts';
import { getRuntime, type Runtime } from '../runtime.ts';
import { createScaleCache, scaleKey } from '../scale-cache.ts';
import type { SearchIndex } from '../search.ts';
import { publicDetails, publicFilms, type FilmDetails, type PublicFilm } from './films.ts';
import type { AgeBand } from './schemas.ts';

/** The band of a call; `assumed` when the caller named none. */
export type Band = AgeBand | 'assumed';

/**
 * What a public handler can reach: catalogue functions only. It holds no database, no language
 * model, no stored answer and no secret, so no handler can read a profile.
 */
export interface PublicRuntime {
  readonly catalogVersion: string;
  /** A candidate source for one request: it measures each reference once, then forgets it with the request. */
  requestSource(): CandidateSource;
  /** Rejects with `ModelUnavailable`, never with the loader's own message. */
  embedder(): Promise<Embedder>;
  searchIndex(): Promise<SearchIndex>;
  films(ids: readonly string[], today: string): Promise<PublicFilm[]>;
  /** The people, the moods and the article text of a film. It does not look at the hidden mark or the age: `admitted` comes first. */
  details(id: string): Promise<FilmDetails | null>;
  knowsWord(words: readonly string[]): Promise<boolean>;
  /** The films an answer for `band` may name on `today`: visible, with an embedding, and suitable. */
  admitted(band: Band, today: string): Promise<ReadonlySet<string>>;
}

/** The embedding model did not load. The loader's message can hold a file path, so it is not kept. */
export class ModelUnavailable extends Error {}

const BAND_RULES: Record<Band, Suitability> = {
  under_10: { ...NO_RULE, kids: true },
  '10_12': { ...NO_RULE, childAge: 10 },
  '13_15': { ...NO_RULE, teenAge: 13 },
  '16_17': { ...NO_RULE, teenAge: 16 },
  adult: NO_RULE,
  // Nobody said who reads the answer, so the oldest rule for minors holds.
  assumed: { ...NO_RULE, teenAge: 17 },
};

/** The engine rule of a band; a film of the last two years needs tags to pass it. */
export const bandRule = (band: Band, today: string): Suitability => ({ ...BAND_RULES[band], untaggedBefore: freshWindow(today).from });

function onceEach(source: CandidateSource): CandidateSource {
  const measured = new Map<string, SimilarityScale>();
  return {
    ...source,
    async similarityScales(refs) {
      const missing = refs.filter((r) => !measured.has(scaleKey(r)));
      const scales = missing.length ? await source.similarityScales(missing) : [];
      missing.forEach((r, i) => measured.set(scaleKey(r), scales[i]!));
      return refs.map((r) => measured.get(scaleKey(r))!);
    },
  };
}

function createPublicRuntime(rt: Runtime): PublicRuntime {
  // The app's cache fills with the films the stored profiles like, so its timing would name them. The
  // public path has its own cache, of films only: a text or a taste is timed by nobody else. The
  // in-memory source has no cache and changes with a refresh, so it is read on each call.
  const live = rt.sourceInMemory ? null : createPgSource(rt.db, createScaleCache(undefined, { filmsOnly: true }));
  const sets = new Map<Band, Promise<ReadonlySet<string>>>();
  let filledFor = '';
  return {
    get catalogVersion() {
      return rt.catalogVersion;
    },
    requestSource: () => onceEach(live ?? rt.source),
    embedder: () =>
      rt.embedder().catch(() => {
        throw new ModelUnavailable();
      }),
    searchIndex: () => rt.searchIndex(),
    films: (ids, today) => publicFilms(rt.db, ids, today),
    details: (id) => publicDetails(rt.db, id),
    knowsWord: (words) => catalogKnowsAWord(rt.db, words),
    admitted(band, today) {
      const now = `${rt.revision}:${today}`;
      if (now !== filledFor) sets.clear();
      filledFor = now;
      let set = sets.get(band);
      if (!set) {
        set = admittedIds(rt.db, bandRule(band, today));
        sets.set(band, set);
        set.catch(() => sets.delete(band));
      }
      return set;
    },
  };
}

/** One public runtime per runtime, on `globalThis` because route bundles do not share modules. A restore opens a new runtime. */
const runtimes = ((globalThis as Record<symbol, unknown>)[Symbol.for('cinematch.public')] ??= new WeakMap()) as WeakMap<Runtime, PublicRuntime>;

export function publicRuntimeOf(rt: Runtime): PublicRuntime {
  let found = runtimes.get(rt);
  if (!found) runtimes.set(rt, (found = createPublicRuntime(rt)));
  return found;
}

export const getPublicRuntime = async (): Promise<PublicRuntime> => publicRuntimeOf(await getRuntime());
