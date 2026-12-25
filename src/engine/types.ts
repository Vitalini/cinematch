import type { Suitability } from './age.ts';
import type { Scales, SimilarityScale } from './scale.ts';
import type { Weights } from './weights.ts';

export type MoodId =
  | 'cozy'
  | 'funny'
  | 'feel_good'
  | 'romantic'
  | 'adrenaline'
  | 'tense'
  | 'scary'
  | 'mind_bending'
  | 'moving'
  | 'dark_gritty'
  | 'epic'
  | 'calm_beautiful';

/** Mood axes normalised to [0, 1]. */
export type Axes = { tone: number; pace: number; intensity: number; complexity: number };
export type Company = 'solo' | 'couple' | 'kids';
export type SeedModifier = 'lighter' | 'darker' | 'shorter' | 'faster' | 'newer';

/** The first and the last release day of a range, both inclusive (`YYYY-MM-DD`). */
export interface ReleaseWindow {
  from: string;
  to: string;
}

export interface RecommendRequest {
  moodId?: MoodId;
  /** Free text, embedded by the server. */
  queryVector?: Float32Array;
  /**
   * Axis values the free text asks for when it names no mood ("a dark, slow, complex film"),
   * set by the server. Only the axes the text speaks to are present.
   */
  axisTarget?: Partial<Axes>;
  /**
   * Axis limits the free text sets ("slow": pace at most 0.5; "not depressing": tone at most
   * 0.5), set by the server. A film needs a mood row inside them.
   */
  axisBounds?: Partial<Record<keyof Axes, { min?: number; max?: number }>>;
  /** Films the client has shown already in this chain of pages ("Five more"): none is picked again. */
  excludeIds?: string[];
  /** The films of the person the free text names: only they may be picked, and the per-genre cap is off. */
  onlyIds?: string[];
  /** The decade or the year the free text names ("a 1970s thriller", "from 2025"): films released from `from` to `to`. */
  years?: { from: number; to: number };
  /** The release days "new", "recent" or "latest" asks for (`freshWindow`), both inclusive. A date known only to the year is never inside. */
  released?: ReleaseWindow;
  /** Genre buckets the free text rules out ("not scary": horror). A film with one fails; nothing lifts them. */
  withoutGenres?: string[];
  maxRuntimeMin?: number;
  /** Who watches, when the request names it; without it the "About you" answers preset it (`requestCompany`). */
  company?: Company;
  seed?: { filmId: string; modifiers: SeedModifier[] };
  /** Number of picks, default 5. */
  k?: number;
  /** Asks for lesser-known films: popularity and novelty swap their weights. */
  lesserKnown?: boolean;
  /** Documentaries are left out unless the request asks for them (or the seed is one). */
  includeDocumentaries?: boolean;
  /**
   * Genre buckets the free text names ("a sports film", "something set in space"). A film needs
   * at least one of them, and the text similarity joins the mood component as a topical term.
   */
  genres?: string[];
  /**
   * The free text names a topic (a genre, style, era, subject, title or person): the request is
   * explicit, so it gets no age prior and no era reason, also in mood focus. Set by the parser.
   */
  namesTopic?: boolean;
  /**
   * The genre themes the free text names ("a horror film", "an animated film"), set by the parser
   * from the whole text. They filter nothing: they lift those genres from the viewer's never list.
   */
  namedGenres?: string[];
}

/** Who is watching: a year of birth and the year it is read in. The engine reads no clock. */
export interface Viewer {
  birthYear: number;
  refYear: number;
}

export type WatchWith = 'alone' | 'partner' | 'kids' | 'friends';
export type EraId = 'classics' | '1970s_80s' | '1990s_2000s' | '2010s_now';
export type Intensity = 'gentle' | 'some_tension' | 'anything';
/** An intensity answer that bounds the picks. */
export type Ceiling = Exclude<Intensity, 'anything'>;

/** What the viewer said about themselves ("About you"), with genres as genre buckets. */
export interface StatedTaste {
  watchWith: readonly WatchWith[];
  /** In the viewer's order. */
  lovedGenres: readonly string[];
  neverGenres: readonly string[];
  eras: readonly EraId[];
  intensity: Intensity | null;
}

export interface RecommendProfile {
  taste: Float32Array | null;
  ratedCount: number;
  /** Seen, hidden and disliked films. */
  excludeIds: ReadonlySet<string>;
  notThisIds: ReadonlySet<string>;
  likedIds: ReadonlySet<string>;
  /** Left undefined, never null, when the profile has no year of birth: the input and the picks stay as they were. */
  viewer?: Viewer;
  /** Left undefined, never null, when the profile has no "About you" answers: the input and the picks stay as they were. */
  stated?: StatedTaste;
  /**
   * The suitability rule for a caller who names an age range and has no year of birth. It takes the
   * place of the viewer's rule, and it only filters: no ranking term reads it. Left undefined, never null.
   */
  suitability?: Suitability;
}

export interface RecommendInput {
  request: RecommendRequest;
  profile: RecommendProfile;
  catalogVersion: string;
  /**
   * The day of the request, `YYYY-MM-DD`. Left undefined, never null, when the caller gives none.
   * It is part of the input hash; no ranking rule reads it, so the picks are the same on any day.
   */
  today?: string;
}

/** The part of the catalogue a film came in through; null for the main build. */
export type FilmLane = 'fresh';

/** Everything the engine knows about one film. No TMDB field exists here by design. */
export interface Candidate {
  id: string;
  /** Unit vector. */
  embedding: Float32Array;
  runtimeMin: number | null;
  year: number | null;
  /** The earliest publication date, `YYYY-MM-DD`; 1 January means that only the year is known. */
  releaseDate: string | null;
  lane: FilmLane | null;
  /** Its mood row comes from the committed tag file. */
  tagged: boolean;
  minAge: number | null;
  seriesQid: string | null;
  franchiseQid: string | null;
  primaryGenre: string | null;
  /** Genre buckets of the film. */
  genres: readonly string[];
  documentary: boolean;
  qualityPct: number | null;
  popPct: number | null;
  /** Wikipedia page views of the last 30 days, and the stored quality before its percentile: only the fresh pick reads them. */
  views30d: number | null;
  quality: number | null;
  awardWins: number;
  /** Mean critic score in [0, 1], when the film has any. */
  criticScore: number | null;
  /**
   * Null when the film has no `film_mood` row. `fits` holds a continuous fit to every mood once
   * `derive` has run. `family` (made for families), `ageMin` (the estimated minimum age) and
   * `known` (judged from memory, not from the text alone) come from the tag file; they are null on
   * zero-shot rows, so "tagged" means `family != null`.
   */
  mood: { axes: Axes; fits: Partial<Record<MoodId, number>>; familyOk: boolean; family: boolean | null; ageMin: number | null; known: boolean | null } | null;
}

export type ReasonFact =
  | { kind: 'similar_to_liked'; filmIds: string[] }
  | { kind: 'similar_to_seed'; filmId: string }
  | { kind: 'mood_match'; moodId: MoodId; axes: Axes }
  | { kind: 'matches_request'; similarity: number; axes?: Axes }
  | { kind: 'acclaim'; criticScore?: number; awardWins: number }
  | { kind: 'runtime_fit'; minutes: number; limit: number }
  | { kind: 'hidden_gem'; popPct: number }
  /** The era prior brought this pick in: it is not in the ranking without that term. */
  | { kind: 'era_fit' }
  /** A genre the viewer said they love brought this pick in: it is not in the ranking without that term. */
  | { kind: 'loved_genre'; genre: string }
  /** An era the viewer said they like brought this pick in: it is not in the ranking without that term. */
  | { kind: 'liked_era'; era: EraId }
  /** Watching with kids brought this pick in: it is not in the ranking without that term. */
  | { kind: 'with_kids' }
  /** Under a kids rule too few films fit the requested mood: this pick fits a close one. */
  | { kind: 'close_mood'; moodId: MoodId };

export interface Components {
  taste: number;
  mood: number;
  quality: number;
  popularity: number;
  novelty: number;
  /** The era term added to the score; present only for a viewer's bare mood. */
  era?: number;
  /** The kids-mood term added to the score; present only for a viewer under 13 on a bare mood. */
  kidsMood?: number;
  /** The family term: minus `kidsFamily` for a film with no family-leaning genre, else 0; present only with `kidsMood`. */
  kidsFamily?: number;
  /** The loved-genre term; present only when the viewer loves a genre and the request names no topic. */
  statedGenre?: number;
  /** The liked-era term; present only when the viewer likes an era and the request names no topic. */
  statedEra?: number;
  /** The watch-company lean; present only on a request that names no topic, for a partner or friends answer the company leaves room for (`statedPrior`). */
  company?: number;
  /** The kids lean: its weight for a family film (`familyFilm`), else 0; present only on a request that names no company and no topic, for Kids among other company. */
  withKids?: number;
  /** The audience term of a tagged family seed: minus `AUDIENCE_PENALTY` for a film far older in audience, else 0; present only for "like X" with such a seed. */
  audience?: number;
}

export interface RecommendItem {
  filmId: string;
  score: number;
  components: Components;
  reasons: ReasonFact[];
}

/** The first of the tests of a fresh pick that a request does not meet, in the order of the tests. */
export type NoFreshPick = 'no-date' | 'no-mood' | 'seed' | 'person' | 'topic' | 'years' | 'kids' | 'minor' | 'eras' | 'short-list' | 'covered' | 'no-film';

/** A film as the fresh pick scores it: popularity and quality are its ranks among the fresh films. */
export type FreshScore = Omit<RecommendItem, 'reasons'>;

/** One recent film beside the ranked picks; it is never one of them. */
export interface FreshPick extends FreshScore {
  /** The well-fitting set whose mood floor the film reaches: the best 30 candidates, or the best 90. */
  setSize: number;
  runnerUp: FreshScore | null;
}

export interface RecommendResult {
  items: RecommendItem[];
  /** The marked extra card of a bare mood request by an adult, or why there is none. Both are absent when the caller skips the fresh pick and on a request without a day. */
  freshPick?: FreshPick;
  noFreshPick?: NoFreshPick;
  /** Fresh films left at the floor of the best 30 and of the best 90, when the request may have a fresh pick. */
  freshLeft?: readonly number[];
  /** Under a kids rule fewer than five films fit the requested mood: how many picks fit it, and the close moods the others fit. */
  kidsFill?: { fit: number; moods: MoodId[] };
  engineVersion: string;
  weights: Weights;
  catalogVersion: string;
  inputHash: string;
}

/** Hard filters, shared by the engine and the SQL candidate query. */
export interface Filters {
  maxRuntimeMin: number | null;
  /** Films must be released after this year (the `newer` modifier or a named decade), or null. */
  afterYear: number | null;
  /** Films must be released before this year (a named decade), or null. */
  beforeYear: number | null;
  /** Films must be released inside these days, by a date that is more than a year (`releasedIn`), or null. */
  released: ReleaseWindow | null;
  /** Lowest axis values a film may have: `darker` and `faster` strictly past the seed, "fast-paced" text. Needs a mood row. */
  axisMin: Partial<Axes>;
  /** Highest axis values a film may have: `lighter` strictly below the seed, "slow" and "not depressing" text. Needs a mood row. */
  axisMax: Partial<Axes>;
  /** Company "kids" (the With-kids rule). */
  kids: boolean;
  /** The age floor of a viewer under 13 (the child rule), else null. */
  childAge: number | null;
  /** The age floor of a viewer from 13 to 17 (the teen rule), else null. */
  teenAge: number | null;
  /**
   * Under any suitability rule a film without tags must be released before this day (`YYYY-MM-DD`),
   * whatever lane it came in through. Left undefined, never null, for no such limit.
   */
  untaggedBefore?: string;
  /** Films that must not appear: the profile's exclusions, its liked films, the seed itself and the films the request excludes. */
  excludeIds: ReadonlySet<string>;
  /** The only films that may appear (a person's films), or null for any film. */
  onlyIds: ReadonlySet<string> | null;
  /** True unless the request asks for documentaries or the seed is one. */
  excludeDocumentaries: boolean;
  /** True when the request has an axis target (a mood, a seed or axis text): the film needs a mood row. */
  requireMood: boolean;
  /** Genre buckets a film needs at least one of, or null for any genre. */
  genres: ReadonlySet<string> | null;
  /** The viewer's never genres the request does not lift and the genres its text rules out, or null for none: a film with one fails. */
  neverGenres: ReadonlySet<string> | null;
  /** The viewer's intensity ceiling, on a request that names no topic; else null. */
  ceiling: Ceiling | null;
}

/** What the engine asks a candidate source for. */
export interface CandidateQuery {
  /** Unit query vector for the nearest-neighbour half, or null to rank by quality instead. */
  vector: Float32Array | null;
  /** Axis target for the mood-match half, or null to skip it. Missing axes are not compared. */
  target: Partial<Axes> | null;
  moodId: MoodId | null;
  filters: Filters;
  /** Rows per half. */
  limit: number;
}

/** The two figures of a fresh film that the fresh pick ranks among its peers. */
export type FreshFigures = Pick<Candidate, 'id' | 'views30d' | 'quality'>;

export interface CandidateSource {
  /** The union of both halves, deduplicated, with the filters applied. */
  candidates(query: CandidateQuery): Promise<Candidate[]>;
  /** Every film that is fresh on `today` and passes the filters: a full scan, without a limit. */
  freshCandidates(filters: Filters, today: string): Promise<Candidate[]>;
  /** The figures of every fresh film with committed tags, also of a hidden one: no person and no request changes them. */
  freshCohort(today: string): Promise<FreshFigures[]>;
  /** Films by id, unfiltered (seed and liked films). Unknown ids are skipped. */
  films(ids: readonly string[]): Promise<Candidate[]>;
  moodCentroid(moodId: MoodId): Promise<Float32Array | null>;
  /**
   * The catalog scale of each reference: cosines of every embedded film at the scale quantiles.
   * A film reference (`film: true`) leaves itself out.
   */
  similarityScales(refs: ReadonlyArray<{ vector: Float32Array; film: boolean }>): Promise<SimilarityScale[]>;
}

/** Films the engine needs next to the candidates: the seed and the liked films. */
export interface RankContext {
  seed?: Candidate | null;
  liked?: readonly Candidate[];
  /** Catalog scales of the request's reference vectors; missing ones are taken from the candidates. */
  scales?: Scales;
}
