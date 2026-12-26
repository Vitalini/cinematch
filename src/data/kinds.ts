/**
 * The kinds of film that the stored facts name beside the ranking genres: a compound genre holds the
 * kinds of its parts ("romantic comedy" is romance too), an item class can say that a film is
 * animated, and the first sentence of an article says what the film is ("a 1999 American animated
 * science fiction film"). Only a condition that leaves a genre out reads these kinds. The ranking
 * genres, the text the model embeds and its hash never change with them.
 */
import { GENRE_BUCKETS, type GenreBucket } from './wikidata/genres.ts';

/** Genre items that hold a kind their ranking genres can lack: compound genres, and kinds outside the tree of film genres. */
const GENRE_KINDS: Readonly<Record<string, readonly GenreBucket[]>> = {
  // Romance
  Q860626: ['romance', 'comedy'], // romantic comedy
  Q118612349: ['romance', 'comedy'], // romantic comedy film
  Q3038946: ['romance', 'drama'], // romantic drama
  Q117536422: ['romance', 'drama'], // romantic drama film
  Q12049743: ['romance', 'horror'], // romantic horror film
  Q7362831: ['romance', 'thriller'], // romantic thriller
  Q930383: ['romance', 'fantasy'], // romantic fantasy
  Q104530887: ['romance'], // love triangle romance
  // Horror
  Q224700: ['horror', 'comedy'], // comedy horror
  Q108466999: ['horror', 'comedy'], // comedy horror film
  Q604725: ['horror'], // psychological horror fiction
  Q16575965: ['horror'], // horror fiction
  Q3641550: ['horror'], // body horror
  Q108280930: ['horror', 'western'], // horror western
  Q129722891: ['horror', 'science_fiction'], // science fiction horror
  // Comedy
  Q40831: ['comedy'], // comedy
  Q53094: ['comedy'], // black comedy
  Q222926: ['comedy'], // comedy of manners
  Q56296585: ['comedy'], // comedy of error
  Q192881: ['comedy', 'drama'], // tragicomedy
  Q859369: ['comedy', 'drama'], // comedy drama
  Q2678111: ['comedy', 'action'], // action comedy film
  Q761469: ['comedy', 'science_fiction'], // science fiction comedy
  Q16950433: ['comedy', 'thriller'], // comedy thriller
  Q1637212: ['comedy', 'fantasy'], // fantasy comedy
  Q1548170: ['comedy', 'music'], // musical comedy
  // Animation. The genres of anime and manga are not here: a live-action film of a manga has them too.
  Q11425: ['animation'], // animation
  Q870889: ['animation'], // clay animation
  Q2118696: ['animation'], // puppetoon animation
  Q3249257: ['animation'], // adult animation
  // The other kinds
  Q182015: ['thriller'], // thriller
  Q590103: ['thriller'], // psychological thriller
  Q580850: ['thriller'], // techno-thriller
  Q2439025: ['thriller'], // erotic thriller
  Q2490520: ['thriller'], // legal thriller
  Q3990887: ['thriller'], // medical thriller
  Q3990883: ['thriller', 'action'], // action thriller
  Q191489: ['drama'], // melodrama
  Q1919632: ['drama'], // melodrama
  Q108102008: ['drama'], // psychological drama
  Q7168625: ['drama', 'history'], // historical drama
  Q24925: ['science_fiction'], // science fiction
  Q794912: ['fantasy'], // dark fantasy
};

/** The kinds of the stored genre items and of the item's class, in the order of the genre list. */
export function genreKinds(genreQids: readonly string[], animatedClass: boolean): GenreBucket[] {
  const found = new Set(genreQids.flatMap((q) => GENRE_KINDS[q] ?? []));
  if (animatedClass) found.add('animation');
  return GENRE_BUCKETS.filter((b) => found.has(b));
}

/** The words that name a kind in the first sentence of an article. */
const KIND_WORDS: Record<GenreBucket, RegExp> = {
  action: /(?<!live[- ])\baction\b/i,
  adventure: /\badventure\b/i,
  // Live action mixed with animation is no animated film, by the rule of `LIVE_ACTION_ANIMATED`.
  animation: /^(?!.*\blive[- ]action).*\b(?:animated|animation|anime)\b(?!-)/i,
  biography: /\b(?:biographical|biopic)\b/i,
  comedy: /\b(?:comedy|comedic|dramedy|tragicomedy|tragicomic|rom-?com)\b|\bcomic\b(?![- ](?:book|strip))/i,
  crime: /\b(?:crime|gangster)\b/i,
  documentary: /\bdocumentary\b(?!-)/i,
  drama: /\b(?:drama|dramedy|melodrama)\b/i,
  family: /\b(?:family|children's) (?:film|movie|comedy|adventure|fantasy)\b/i,
  fantasy: /\bfantasy\b/i,
  history: /\bhistorical\b/i,
  horror: /\b(?:horror|slasher)\b/i,
  music: /\bmusical\b/i,
  mystery: /\bmystery\b/i,
  romance: /\b(?:romantic|romance|rom-?com)\b/i,
  science_fiction: /\b(?:science[- ]fiction|sci-fi)\b/i,
  sport: /\bsports?\b/i,
  thriller: /\bthriller\b/i,
  war: /(?<!\b(?:cold|post)[- ])\bwar\b/i,
  western: /\bwestern\b/i,
};

/** Where the words that say what a film is end. */
const DEFINITION = /\b(?:is|was) (?:an?|the) (.*?)(?:\b(?:films?|movies?)\b|[,.;:]|\b(?:directed|written|produced|released|starring|based|adapted|about|from|by|set|that|which|with|in|of)\b|$)/is;

/** The kinds that the first sentence about a film gives it, in the order of the genre list. */
export function leadKinds(lead: string | null): GenreBucket[] {
  const found = DEFINITION.exec(lead ?? '');
  if (!found) return [];
  // The noun stays: "family film" names a kind, "family drama" does not.
  const words = /\b(?:films?|movies?)$/i.test(found[0]) ? `${found[1]}film` : found[1]!;
  return GENRE_BUCKETS.filter((b) => KIND_WORDS[b].test(words));
}
