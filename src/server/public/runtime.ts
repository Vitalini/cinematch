import type { Embedder } from '../../data/embed/model.ts';
import { NO_RULE, type Suitability } from '../../engine/age.ts';
import { freshWindow } from '../../engine/fresh.ts';
import type { SimilarityScale } from '../../engine/scale.ts';
import type { CandidateSource } from '../../engine/types.ts';
import { originReady } from '../../data/wikidata/origin.ts';
import { admittedIds, createPgSource } from '../candidates.ts';
import { catalogKnowsAWord } from '../parse-text.ts';
import { releaseList } from '../release-list.ts';
import { getRuntime, type Runtime } from '../runtime.ts';
import { createScaleCache, scaleKey, type ScaleCache } from '../scale-cache.ts';
import type { SearchIndex } from '../search.ts';
import { publicDetails, publicFilms, type FilmDetails, type PublicFilm } from './films.ts';
import type { AgeBand } from './schemas.ts';
import type { Work } from './work.ts';

/**
 * What one public call can reach: catalogue functions only. It holds no database, no language
 * model, no stored answer and no secret, so no handler can read a profile.
 */
export interface PublicRuntime {
  readonly catalogVersion: string;
  /** The candidates of this call. It measures each reference once, a few per query, and rests in between. */
  readonly source: CandidateSource;
  /** Rejects with `ModelUnavailable`, never with the loader's own message. */
  embedder(): Promise<Embedder>;
  searchIndex(): Promise<SearchIndex>;
  films(ids: readonly string[], today: string): Promise<PublicFilm[]>;
  /** The people, the moods and the article text of a film. It does not look at the hidden mark or the age: `admitted` comes first. */
  details(id: string): Promise<FilmDetails | null>;
  /** True when a film of `only` has one of the words. */
  knowsWord(words: readonly string[], only?: ReadonlySet<string>): Promise<boolean>;
  /** False until every film was asked for its countries and languages. */
  originReady(): Promise<boolean>;
  /** The films an answer for `band` may name on `today`: visible, with an embedding, and suitable. */
  admitted(band: AgeBand, today: string): Promise<ReadonlySet<string>>;
  /** The catalogue films of "New releases" that a source reports in cinemas somewhere. `admitted` still decides. */
  cinemaReleases(band: AgeBand, today: string): Promise<string[]>;
}

/** The embedding model did not load. The loader's message can hold a file path, so it is not kept. */
export class ModelUnavailable extends Error {}

const BAND_RULES: Record<AgeBand, Suitability> = {
  under_10: { ...NO_RULE, kids: true },
  '10_12': { ...NO_RULE, childAge: 10 },
  '13_15': { ...NO_RULE, teenAge: 13 },
  '16_17': { ...NO_RULE, teenAge: 16 },
  adult: NO_RULE,
};

/** The engine rule of a band; a film of the last two years needs tags to pass it. */
export const bandRule = (band: AgeBand, today: string): Suitability => ({ ...BAND_RULES[band], untaggedBefore: freshWindow(today).from });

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

/** A film's scale costs a scan, so one query measures at most this many. */
const SCALES_PER_QUERY = 5;
/** About 6 MB. */
const SCALE_ENTRIES = 20_000;
/** After a failed load of the model the public API does not try again for this long. */
const MODEL_REST_MS = 60_000;

/**
 * What the public calls share. It is plain state: route bundles do not share modules, so a function
 * in here would throw the error classes of another bundle.
 */
interface PublicCatalog {
  rt: Runtime;
  scales: ScaleCache;
  /** The films of each band, for the catalogue and the day in `filledFor`. */
  admitted: Map<AgeBand, Promise<ReadonlySet<string>>>;
  filledFor: string;
  modelFailedAt: number | null;
}

/** The source of one call. The in-memory source has no scans to spread, and it changes with a refresh. */
function sourceOf({ rt, scales }: PublicCatalog, work: Work): CandidateSource {
  if (rt.sourceInMemory) return rt.source;
  return createPgSource(rt.db, {
    async scales(db, refs, measure) {
      const found: SimilarityScale[] = [];
      // One lookup per query keeps what is measured when the call stops half way.
      for (let i = 0; i < refs.length; i += SCALES_PER_QUERY) {
        found.push(...(await scales.scales(db, refs.slice(i, i + SCALES_PER_QUERY), (misses) => work.pacedStep(() => measure(misses)))));
      }
      return found;
    },
  });
}

async function admittedOf(catalog: PublicCatalog, band: AgeBand, today: string): Promise<ReadonlySet<string>> {
  const { rt, admitted } = catalog;
  const now = `${rt.revision}:${today}`;
  if (now !== catalog.filledFor) admitted.clear();
  catalog.filledFor = now;
  let set = admitted.get(band);
  if (!set) {
    set = admittedIds(rt.db, bandRule(band, today));
    admitted.set(band, set);
    set.catch(() => admitted.delete(band));
  }
  return set;
}

async function cinemaReleasesOf(rt: Runtime, band: AgeBand, today: string): Promise<string[]> {
  // With the rule of the band, the films it leaves out take no place of the capped list.
  const { items } = await releaseList(rt.db, { window: 'now', today, rule: bandRule(band, today) });
  return items.filter((i) => i.inCatalogue && i.cinemaRelease).map((i) => i.id);
}

async function embedderOf(catalog: PublicCatalog): Promise<Embedder> {
  const { rt, modelFailedAt } = catalog;
  // The app may have loaded the model since.
  if (modelFailedAt != null && rt.modelState() !== 'ready' && performance.now() - modelFailedAt < MODEL_REST_MS) throw new ModelUnavailable();
  try {
    return await rt.embedder();
  } catch {
    catalog.modelFailedAt = performance.now();
    throw new ModelUnavailable();
  }
}

/** What a call may use. Each part is a step of its work, so nothing starts after the call must stop. */
export function publicRuntime(catalog: PublicCatalog, work: Work): PublicRuntime {
  const { rt } = catalog;
  const source = sourceOf(catalog, work);
  return {
    catalogVersion: rt.catalogVersion,
    source: onceEach({
      candidates: (q) => work.step(() => source.candidates(q)),
      films: (ids) => work.step(() => source.films(ids)),
      moodCentroid: (moodId) => work.step(() => source.moodCentroid(moodId)),
      similarityScales: (refs) => work.step(() => source.similarityScales(refs)),
    }),
    embedder: () => work.step(() => embedderOf(catalog)),
    searchIndex: () => work.step(() => rt.searchIndex()),
    films: (ids, today) => work.step(() => publicFilms(rt.db, ids, today)),
    details: (id) => work.step(() => publicDetails(rt.db, id)),
    knowsWord: (words, only) => work.step(() => catalogKnowsAWord(rt.db, words, only)),
    originReady: () => work.step(() => originReady(rt.db)),
    admitted: (band, today) => work.step(() => admittedOf(catalog, band, today)),
    cinemaReleases: (band, today) => work.step(() => cinemaReleasesOf(rt, band, today)),
  };
}

/** One public catalogue per runtime, on `globalThis` because route bundles do not share modules. A restore opens a new runtime. */
const catalogs = ((globalThis as Record<symbol, unknown>)[Symbol.for('cinematch.public')] ??= new WeakMap()) as WeakMap<Runtime, PublicCatalog>;

/**
 * The app's own scale cache fills with the films the stored profiles like, so its timing would name
 * them. The public calls have their own, of films only: a text or a taste is timed by nobody else.
 */
export function publicCatalogOf(rt: Runtime): PublicCatalog {
  let found = catalogs.get(rt);
  if (!found) catalogs.set(rt, (found = { rt, scales: createScaleCache(SCALE_ENTRIES, { filmsOnly: true }), admitted: new Map(), filledFor: '', modelFailedAt: null }));
  return found;
}

export const getPublicCatalog = async (): Promise<PublicCatalog> => publicCatalogOf(await getRuntime());
