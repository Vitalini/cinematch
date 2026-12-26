import type { Db } from '../db/client.ts';
import { bareOf, buildIndex, byRank, datedTitles, jaccard, loadIndex, normalizeTitle, trigrams, type SearchIndex, type TitleEntry } from './search.ts';

/**
 * The titles and people a typed request can name, read from the search index. A seed phrase
 * becomes a film only on an exact or word-start match; a close spelling only offers "Did you
 * mean". A person is read by full name, or by surname when one word is left, it is written as a
 * name, and one person clearly owns it.
 */

/** A title the seed phrase names. */
export interface TitleHit {
  kind: 'film' | 'series';
  id: string;
  title: string;
}

/** A person the text names, the films they count for, and where the name stands in the text. */
export interface PersonHit {
  id: string;
  name: string;
  /** Director when they directed a catalogue film; their films are those they directed. Else actor, with the films they act in. */
  role: 'director' | 'actor';
  filmIds: string[];
  start: number;
  end: number;
}

export interface TextNames {
  /**
   * The film, else the series, whose title is the phrase; else the film whose alternate title is;
   * else the same two by a title that starts with the phrase at a word boundary; else the title
   * the phrase names with its year ("The Conversation (1974)"). Never a close spelling of an
   * alternate title.
   */
  title(phrase: string): TitleHit | null;
  /** The title the phrase is, whole, or what `altTitle` reads. A lookup, not a scan: a text can ask it hundreds of times. */
  wholeTitle(phrase: string): TitleHit | null;
  /**
   * The film whose original or alternate title is the whole phrase, when no title is: a phrase of
   * two or more words, or one word of two or more characters with a letter outside the Latin script
   * ("千と千尋の神隠し"). Never an everyday Latin word ("grave", "victory"), a prefix or a close spelling.
   */
  altTitle(phrase: string): TitleHit | null;
  /** The film whose title is closest in spelling, at a trigram similarity of at least `CLOSE_TITLE_MIN_SIMILARITY`. */
  closeTitle(phrase: string): TitleHit | null;
  /** The person a 2-4-word span of `text` names in full, else the owner of the one `leftover` word as a surname, when the text writes it as a name. */
  person(text: string, leftover: readonly string[]): PersonHit | null;
}

/** A word-start match needs a phrase of two words or of at least this many characters. */
const PREFIX_MIN_CHARS = 6;
/** "Did you mean" offers a film at this trigram similarity, for a phrase of at least five characters. */
export const CLOSE_TITLE_MIN_SIMILARITY = 0.6;
const CLOSE_TITLE_MIN_CHARS = 5;
const NAME_SPANS = [4, 3, 2];
/** A surname names a director of this many catalogue films, or, when there is none, an actor in this many. */
const SURNAME_DIRECTOR_MIN_FILMS = 3;
const SURNAME_ACTOR_MIN_FILMS = 8;
/** The surname's owner needs this many times the fame (sitelinks of their films in the role) of the next person. */
const SURNAME_MIN_LEAD = 3;
const SURNAME_MIN_CHARS = 3;

interface Person {
  id: string;
  name: string;
  directed: TitleEntry[];
  cast: TitleEntry[];
}

const fame = (films: readonly TitleEntry[]) => films.reduce((n, f) => n + f.sitelinks, 0);
const roleFilms = (p: Person) => (p.directed.length ? p.directed : p.cast);
const byRoleFame = (a: Person, b: Person) => fame(roleFilms(b)) - fame(roleFilms(a));
const push = <T>(map: Map<string, T[]>, key: string, value: T) => (map.get(key) ?? map.set(key, []).get(key)!).push(value);
const TOKEN_RE = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;
/** A word's key without a possessive "'s": "Kurosawa's" is "kurosawa". */
const keyOf = (word: string) => normalizeTitle(word.replace(/['’]s$/iu, ''));

/** Words after which a surname names a person: "films by Lynch", "directed by Lean", "a western from Ford". */
const BY_WORDS: ReadonlySet<string> = new Set(['by', 'from']);
/** Words that, right after a surname, make it a person: "kubrick films", "a hitchcock movie". */
const FILM_NOUNS: ReadonlySet<string> = new Set(['film', 'films', 'movie', 'movies', 'picture', 'pictures']);
/**
 * Everyday English words that are also the surname of a catalogue director or actor. Such a word
 * names a person only after "by" or "from", or as the whole request: "a film about a king", "king
 * movies" and "Black comedy" name no one; "films by King" and "Lean" do.
 */
export const COMMON_WORDS: ReadonlySet<string> = new Set(
  [
    'akin alley archer arias aster auger august bacon bale balk ball banks bay bean beaver bell binder birch bird',
    'black blunt bond bouquet bower branch brass brewer bridges bright brown bullock burrows bush butler buttons',
    'cage campion candy cannon carpenter carver castle cedar chalk chancellor chandler chase chestnut church close',
    'combs common cook cooper core coyote craven crew crews crisp cruise crystal cube curry daily dale dance day',
    'diesel doll down duke dye eve fat field fisher fix flea fleck fleet flower flowers ford foreman foster fox',
    'frank friend frost fry garland glass good gosling gourmet guest hammer hanks harden hardy hawks hedges hicks',
    'hinds holly hood hooks hopper horn huff hung hunt idle irons ivory jade judge justice keen king knight lake',
    'lane laurel law lean ledger lever list little lively loaf lord main man march marsh marvel mason mate mature',
    'may meek megaton merchant messing milestone miller mills miner monk pace peck pepper phoenix pike pill pine',
    'pink place plaza plummer pointer pop post power price prince punch rains rash revere ring roach rock root rose',
    'rush saint salmon sands savage sawyer sellers sharp shields shire shoemaker silver singer singleton six slater',
    'smith soles speck stack stamp steers stern stiles stone story strong swank swift teller temple thatcher tone',
    'torn trump tucker underwood union urban usher waits walker waltz wan ward warden warren watts weathers weaver',
    'weaving weld wells whale white wilder winner winters wisdom wise woo wood woods yam yen young zombie',
  ]
    .join(' ')
    .split(' '),
);

/** A letter of any script but Latin. */
const NON_LATIN_RE = /(?!\p{Script=Latin})\p{L}/u;
/** A key `altTitle` may read: two or more words, or one word of two or more characters with a non-Latin letter. */
const altPhrase = (key: string) => key.includes(' ') || ([...key].length >= 2 && NON_LATIN_RE.test(key));

const cache = new WeakMap<SearchIndex, TextNames>();

/** The title and person rules over one search index (built once per index). */
export function textNames(index: SearchIndex): TextNames {
  const cached = cache.get(index);
  if (cached) return cached;
  // Films before series, then the best known: the first match is the one a phrase names.
  const titles = index.titles.filter((e) => !e.hidden && (e.kind === 'series' || e.embedded)).sort((a, b) => Number(a.kind === 'series') - Number(b.kind === 'series') || byRank(a, b));
  const films = titles.filter((e) => e.kind === 'film');
  const byName = new Map<string, Person[]>();
  const bySurname = new Map<string, Person[]>();
  for (const p of index.people) {
    const own = p.films.filter((f) => f.entry.kind === 'film' && !f.entry.hidden);
    const person: Person = { id: p.id, name: p.name, directed: own.filter((f) => f.role === 'director').map((f) => f.entry), cast: own.filter((f) => f.role === 'cast').map((f) => f.entry) };
    if (own.length === 0) continue;
    push(byName, p.key, person);
    push(bySurname, p.key.split(' ').at(-1)!, person);
  }
  const hit = (p: Person, start: number, end: number): PersonHit => ({
    id: p.id,
    name: p.name,
    role: p.directed.length ? 'director' : 'actor',
    filmIds: roleFilms(p).map((f) => f.id),
    start,
    end,
  });
  const titleHit = (e: TitleEntry): TitleHit => ({ kind: e.kind, id: e.id, title: e.title });
  /** The place in `titles` of the first title, and of the first alternate title, with a key. */
  const byKey = new Map<string, number>();
  const byAltKey = new Map<string, number>();
  const keep = (map: Map<string, number>, key: string, place: number) => map.has(key) || map.set(key, place);
  titles.forEach((e, place) => {
    for (const key of [e.key, e.bare]) keep(byKey, key, place);
    for (const a of e.alts) for (const key of [a.key, a.bare]) keep(byAltKey, key, place);
  });
  type Find = () => TitleEntry | undefined;
  /** The match tiers of a phrase, in order: title, alternate title, then their starts for two words or six letters. */
  const tiers = (phrase: string): Find[] => {
    const qk = normalizeTitle(phrase);
    if (!qk) return [];
    const keys = [...new Set([qk, bareOf(qk)])];
    const starts = (k: string) => keys.some((q) => k.startsWith(`${q} `));
    const at = (map: Map<string, number>) => titles[Math.min(...keys.map((k) => map.get(k) ?? Infinity))];
    const exact: Find = () => at(byKey);
    const altExact: Find = () => at(byAltKey);
    const prefix: Find = () => titles.find((e) => [e.key, e.bare].some(starts));
    const altPrefix: Find = () => titles.find((e) => e.alts.some((a) => [a.key, a.bare].some(starts)));
    return qk.includes(' ') || qk.length >= PREFIX_MIN_CHARS ? [exact, altExact, prefix, altPrefix] : [exact, altExact];
  };

  const names: TextNames = {
    title(phrase) {
      for (const find of tiers(phrase)) {
        const e = find();
        if (e) return titleHit(e);
      }
      const [dated] = datedTitles(titles, normalizeTitle(phrase)).sort((a, b) => a.tier - b.tier);
      return dated ? titleHit(dated.e) : null;
    },
    wholeTitle(phrase) {
      const e = tiers(phrase)[0]?.();
      return e?.key === normalizeTitle(phrase) ? titleHit(e) : names.altTitle(phrase);
    },
    altTitle(phrase) {
      const [exact, altExact] = tiers(phrase);
      const e = exact && altPhrase(normalizeTitle(phrase)) && !exact() && altExact!();
      return e ? titleHit(e) : null;
    },
    closeTitle(phrase) {
      const qk = normalizeTitle(phrase);
      if (qk.length < CLOSE_TITLE_MIN_CHARS) return null;
      const grams = trigrams(bareOf(qk));
      let best: { e: TitleEntry; sim: number } | null = null;
      for (const e of films) {
        const sim = jaccard(e.grams, grams);
        if (sim >= CLOSE_TITLE_MIN_SIMILARITY && (!best || sim > best.sim || (sim === best.sim && byRank(e, best.e) < 0))) best = { e, sim };
      }
      return best && titleHit(best.e);
    },
    person(text, leftover) {
      const tokens = [...text.matchAll(TOKEN_RE)].map((m) => ({ raw: m[0], key: keyOf(m[0]), start: m.index, end: m.index + m[0].length }));
      for (const n of NAME_SPANS) {
        for (let i = 0; i + n <= tokens.length; i++) {
          const span = tokens.slice(i, i + n);
          const [p] = [...(byName.get(span.map((t) => t.key).join(' ')) ?? [])].sort(byRoleFame);
          if (p) return hit(p, span[0]!.start, span.at(-1)!.end);
        }
      }
      const surname = leftover.length === 1 ? keyOf(leftover[0]!) : '';
      if (surname.length < SURNAME_MIN_CHARS) return null;
      const owners = bySurname.get(surname) ?? [];
      const directors = owners.filter((p) => p.directed.length >= SURNAME_DIRECTOR_MIN_FILMS).map((p) => ({ p, fame: fame(p.directed) }));
      const pool = (directors.length ? directors : owners.filter((p) => p.cast.length >= SURNAME_ACTOR_MIN_FILMS).map((p) => ({ p, fame: fame(p.cast) }))).sort((a, b) => b.fame - a.fame);
      const at = tokens.findIndex((t) => t.key === surname);
      const token = tokens[at];
      if (!pool[0] || !token || (pool[1] && pool[0].fame < SURNAME_MIN_LEAD * pool[1].fame)) return null;
      // The word must be written as a name. A whole request or "by" / "from" before it is enough for any
      // word. A word that is no everyday English word also counts with a capital ("Hitchcock thriller")
      // or a film noun after it ("kubrick films", "kurosawa's films"). An everyday word gets neither:
      // a first word carries a capital in any request ("Black comedy").
      const named = tokens.length === 1 || BY_WORDS.has(tokens[at - 1]?.key ?? '');
      const asName = !COMMON_WORDS.has(surname) && (/^\p{Lu}/u.test(token.raw) || FILM_NOUNS.has(tokens[at + 1]?.key ?? ''));
      if (!named && !asName) return null;
      return hit(pool[0].p, token.start, token.end);
    },
  };
  cache.set(index, names);
  return names;
}

/** The rules over the catalog's search index. */
export const loadTextNames = async (db: Db): Promise<TextNames> => textNames(await loadIndex(db));

/** Rules that know no title and no person: for callers with no catalog. */
export const NO_NAMES: TextNames = textNames(buildIndex([], []));
