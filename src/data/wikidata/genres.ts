/**
 * Genre buckets. Each bucket has one or more Wikidata root genre items; a film genre belongs
 * to a bucket when it is the root or a subclass of it (P279*).
 */
export const GENRE_ROOTS = {
  action: ['Q188473'],
  adventure: ['Q319221'],
  animation: ['Q202866'],
  biography: ['Q645928'],
  comedy: ['Q157443'],
  crime: ['Q959790'],
  documentary: ['Q93204'],
  drama: ['Q130232'],
  family: ['Q1361932', 'Q2143665'],
  fantasy: ['Q157394'],
  history: ['Q17013749'],
  horror: ['Q200092'],
  music: ['Q842256', 'Q109733358'],
  mystery: ['Q1200678'],
  romance: ['Q1054574'],
  science_fiction: ['Q471839'],
  sport: ['Q1339864'],
  thriller: ['Q2484376'],
  war: ['Q369747'],
  western: ['Q172980'],
} as const satisfies Record<string, readonly string[]>;

export type GenreBucket = keyof typeof GENRE_ROOTS;
export const GENRE_BUCKETS = Object.keys(GENRE_ROOTS) as GenreBucket[];

/**
 * "live-action/animated film": live action mixed with animation (Avatar, Song of the South). This
 * genre alone does not make a film animated; the closure gives it no `animation` bucket.
 */
export const LIVE_ACTION_ANIMATED = 'Q25110269';

/** Buckets that name a format, not a genre: never a primary genre while another bucket exists. */
export const FORMAT_BUCKETS: readonly GenreBucket[] = ['animation'];

/**
 * Tie-break order for the primary genre: specific buckets before broad ones. `animation` is a
 * format, not a genre: it never votes (see `primaryGenreFor`).
 */
const TIE_ORDER: GenreBucket[] = [
  'documentary',
  'horror',
  'western',
  'war',
  'science_fiction',
  'fantasy',
  'music',
  'sport',
  'biography',
  'history',
  'crime',
  'thriller',
  'mystery',
  'action',
  'adventure',
  'romance',
  'comedy',
  'family',
  'drama',
];

/**
 * A film's primary genre: the bucket reached by the most of its genre items. Wikidata genre
 * lists are long, so a single stray item (one "sports film" on a drama) does not decide it.
 * `animation` does not vote; it is the primary genre only when no other bucket has a vote.
 */
export function primaryGenreFor(
  genreQids: readonly string[],
  closure: ReadonlyMap<string, ReadonlySet<GenreBucket>>,
): GenreBucket | null {
  const votes = new Map<GenreBucket, number>();
  for (const q of genreQids) for (const b of closure.get(q) ?? []) votes.set(b, (votes.get(b) ?? 0) + 1);
  let best: GenreBucket | null = null;
  for (const b of TIE_ORDER) if ((votes.get(b) ?? 0) > (best ? votes.get(best)! : 0)) best = b;
  return best ?? (votes.has('animation') ? 'animation' : null);
}

/**
 * The stored genre fields of a film. `animation` is a format flag: set by an animated or anime
 * film class, or by a genre that reaches the animation root (never by live-action/animated alone).
 * It is the primary genre only when no other bucket has a vote, also when it comes from the class.
 */
export function filmGenres(
  genreQids: readonly string[],
  closure: ReadonlyMap<string, ReadonlySet<GenreBucket>>,
  animatedClass: boolean,
): { genreBuckets: GenreBucket[]; primaryGenre: GenreBucket | null } {
  const buckets = bucketsFor(genreQids, closure);
  return {
    genreBuckets: animatedClass ? GENRE_BUCKETS.filter((b) => b === 'animation' || buckets.includes(b)) : buckets,
    primaryGenre: primaryGenreFor(genreQids, closure) ?? (animatedClass ? 'animation' : null),
  };
}

/** Maps a root QID to its bucket. */
export function bucketOfRoot(): Map<string, GenreBucket> {
  const out = new Map<string, GenreBucket>();
  for (const bucket of GENRE_BUCKETS) for (const qid of GENRE_ROOTS[bucket]) out.set(qid, bucket);
  return out;
}

/** The buckets of a film's genre QIDs, in bucket-list order. */
export function bucketsFor(genreQids: readonly string[], closure: ReadonlyMap<string, ReadonlySet<GenreBucket>>): GenreBucket[] {
  const found = new Set<GenreBucket>();
  for (const q of genreQids) for (const b of closure.get(q) ?? []) found.add(b);
  return GENRE_BUCKETS.filter((b) => found.has(b));
}

/**
 * TV-only genre roots per bucket, with their English labels, checked against Wikidata before the
 * series step uses them. TV genres mostly sit outside the film genre tree ("drama television
 * series" is not a subclass of "drama film"), so without these most series would get no bucket.
 * Only the series step reads this list, so film buckets never change.
 */
export const SERIES_GENRE_ROOTS: Partial<Record<GenreBucket, Record<string, string>>> = {
  action: { Q343782: 'action television series', Q15637293: 'action anime and manga' },
  adventure: { Q56064758: 'adventure television series', Q15712918: 'adventure anime and manga' },
  comedy: {
    Q9335576: 'comedy television series',
    Q170238: 'sitcom',
    Q859369: 'comedy drama',
    Q743934: 'sketch comedy',
    Q459435: 'mockumentary',
  },
  crime: {
    Q9335577: 'crime television series',
    Q2321734: 'police procedural',
    Q11396323: 'police television drama',
    Q56878968: 'detective television series',
  },
  drama: {
    Q1366112: 'drama television series',
    Q23739: 'soap opera',
    Q643873: 'legal drama',
    Q1786567: 'medical drama',
    Q775344: 'teen drama television',
    Q7168625: 'historical drama',
    Q23745: 'telenovela',
  },
  family: { Q1273568: "children's television series" },
  fantasy: { Q98526245: 'fantasy television series', Q15637301: 'fantasy anime and manga' },
  history: { Q20267837: 'historical television series' },
  horror: { Q20220309: 'horror television series' },
  music: { Q6942441: 'music television' },
  mystery: { Q101898470: 'mystery television series' },
  romance: { Q84270297: 'romance television series' },
  science_fiction: { Q140472311: 'science fiction television series', Q5366020: 'science fiction anime and manga' },
  thriller: { Q67175872: 'thriller television series', Q56320653: 'espionage television series' },
  war: { Q102245189: 'war television series' },
};

/** Every root of every bucket, for films and series together. */
export function seriesRootsByBucket(): Array<[GenreBucket, string[]]> {
  return GENRE_BUCKETS.map((b) => [b, [...GENRE_ROOTS[b], ...Object.keys(SERIES_GENRE_ROOTS[b] ?? {})]]);
}

/** Only the TV genre roots: the series step decides a primary genre from these first. */
export function tvRootsByBucket(): Array<[GenreBucket, string[]]> {
  return GENRE_BUCKETS.flatMap((b): Array<[GenreBucket, string[]]> => (SERIES_GENRE_ROOTS[b] ? [[b, Object.keys(SERIES_GENRE_ROOTS[b])]] : []));
}
