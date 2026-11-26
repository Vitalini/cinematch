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

/** Tie-break order for the primary genre: specific buckets before broad ones. */
const TIE_ORDER: GenreBucket[] = [
  'animation',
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
 */
export function primaryGenreFor(
  genreQids: readonly string[],
  closure: ReadonlyMap<string, ReadonlySet<GenreBucket>>,
): GenreBucket | null {
  const votes = new Map<GenreBucket, number>();
  for (const q of genreQids) for (const b of closure.get(q) ?? []) votes.set(b, (votes.get(b) ?? 0) + 1);
  let best: GenreBucket | null = null;
  for (const b of TIE_ORDER) if ((votes.get(b) ?? 0) > (best ? votes.get(best)! : 0)) best = b;
  return best;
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
