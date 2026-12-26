/**
 * The kinds of film that the stored facts name beside the ranking genres: a compound genre holds the
 * kinds of its parts ("romantic comedy" is romance too), an item class can say that a film is
 * animated, and the first sentence of an article defines the film ("is a 1999 American animated
 * science fiction film"). Only a condition that leaves a genre out reads these kinds. The ranking
 * genres, the text the model embeds and its hash never change with them.
 */
import { GENRE_BUCKETS, type GenreBucket } from './wikidata/genres.ts';
import { sentencesOf } from './wikipedia/sentences.ts';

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

/** The words that name a kind in the definition of a film. */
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

/** The words that may stand between the title and "is a": other names of the film, and where and when it had them. Any other word there starts another subject ("whose first project is a horror film"). */
const NAMING = new Set(
  ('a abbreviated aka alternately alternatively also and as better billed but by called commonly for formerly from in initialism initially internationally its just known later literally marketed of officially often on or original originally previously ' +
    'pronounced referred release released retitled romanized shortened simply some sometimes spelled styled stylised stylized subtitled territories the title titled to translated transliterated under usually with written').split(' '),
);
const LOWER_WORD = /(?<![\p{L}\p{N}'’-])\p{Ll}+/gu;

/** The words that end the definition of the film or start another one: "a comedy about ...", "a play and a horror film". A part of a hyphenated word is none. */
const STOP = '(?<![\\w\'-])(?:an?|the|is|was|directed|written|produced|released|starring|based|adapted|about|from|by|set|that|which|who|whose|where|with|without|neither|nor|as|on|in|of(?! age))(?![\\w-])';
const WORDS = `^((?:(?!${STOP}| -|- )[^,.;:])*?)(?<![\\w-])`;
/** The definition with the noun that says it is a film. "A horror film director" is none. */
const BEFORE_FILM = new RegExp(`${WORDS}(?:film|movie)(?![\\w-])(?! (?:director|producer|maker|star|act(?:or|ress)|critic|fan|crew|studio|company|project|festival|parody|spoof)\\b)`, 'i');
/** "An animated short" and "an animated feature" are films too; in "a short horror film" and "a horror short story" the word is no noun of a film. */
const BEFORE_SHORT = new RegExp(`${WORDS}(?:feature|short)(?= ?(?:$|[,.;:]|${STOP}))`, 'i');

/** What a definition says the film is not, and what it is only close to ("horror-inspired"). */
const REFUSED_WORDS = /\bno[nt]?-\S+|\b(?:no|non) \S+|\bnot\b.*?(?=\bbut\b|$)|\S+-(?:based|influenced|inspired|like|style|themed)\b/gi;

/** One hyphen for every dash and hyphen, one space for every space, and no invisible character. */
const plain = (s: string) => s.replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '').replace(/[\p{Pd}\u2043\u2212]/gu, '-').replace(/\s+/g, ' ');

/** The start of an article without the title and without what stands in brackets: a mark in them ("Help!", "lit. 'Night'") ends no sentence. */
const afterTitle = (title: string, lead: string) => (lead.toLowerCase().startsWith(title.toLowerCase()) ? lead.slice(title.length) : lead).replace(/\((?:[^()]|\([^()]*\))*\)|\[[^[\]]*\]/g, '');

/** The defining phrase of the film: in the first sentence, its first "is a" up to and with the first "film" after it. Undefined when the sentence has another shape; no later clause is read in its place. */
function definitionOf(title: string, lead: string): string | undefined {
  const [, subject, rest] = /^(.*?)\bis an? (.*)$/.exec(sentencesOf(afterTitle(plain(title), plain(lead)))[0]!) ?? [];
  if (subject == null || rest == null || subject.match(LOWER_WORD)?.some((w) => !NAMING.has(w))) return undefined;
  return (BEFORE_FILM.exec(rest) ?? BEFORE_SHORT.exec(rest))?.[0];
}

/** The kinds that the film's own definition gives it, in the order of the genre list. A best effort: an article without such a definition gives none. */
export function leadKinds(title: string, lead: string | null): GenreBucket[] {
  const words = definitionOf(title, lead ?? '')?.replace(REFUSED_WORDS, '');
  return words ? GENRE_BUCKETS.filter((b) => KIND_WORDS[b].test(words)) : [];
}
