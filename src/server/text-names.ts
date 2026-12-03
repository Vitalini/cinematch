import type { Db } from '../db/client.ts';
import { bareOf, buildIndex, byFame, jaccard, loadIndex, normalizeTitle, trigrams, type SearchIndex, type TitleEntry } from './search.ts';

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
  /** The film, else the series, whose title is the phrase, else one that starts with it at a word boundary. */
  title(phrase: string): TitleHit | null;
  /** The film whose title is closest in spelling, at a trigram similarity of at least `CLOSE_TITLE_MIN_SIMILARITY`. */
  closeTitle(phrase: string): TitleHit | null;
  /** The person a 2-4-word span of `text` names in full, else the owner of the one `leftover` word as a surname (capitalised, alone or after "by"). */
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

const cache = new WeakMap<SearchIndex, TextNames>();

/** The title and person rules over one search index (built once per index). */
export function textNames(index: SearchIndex): TextNames {
  const cached = cache.get(index);
  if (cached) return cached;
  const titles = index.titles.filter((e) => !e.hidden && (e.kind === 'series' || e.embedded));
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

  const names: TextNames = {
    title(phrase) {
      const qk = normalizeTitle(phrase);
      if (!qk) return null;
      const keys = [...new Set([qk, bareOf(qk)])];
      const exact = (e: TitleEntry) => keys.includes(e.key) || keys.includes(e.bare);
      const prefix = (e: TitleEntry) => [e.key, e.bare].some((k) => keys.some((q) => k.startsWith(`${q} `)));
      for (const match of qk.includes(' ') || qk.length >= PREFIX_MIN_CHARS ? [exact, prefix] : [exact]) {
        const found = titles.filter(match).sort(byFame);
        const best = found.find((e) => e.kind === 'film') ?? found[0];
        if (best) return titleHit(best);
      }
      return null;
    },
    closeTitle(phrase) {
      const qk = normalizeTitle(phrase);
      if (qk.length < CLOSE_TITLE_MIN_CHARS) return null;
      const grams = trigrams(bareOf(qk));
      let best: { e: TitleEntry; sim: number } | null = null;
      for (const e of films) {
        const sim = jaccard(e.grams, grams);
        if (sim >= CLOSE_TITLE_MIN_SIMILARITY && (!best || sim > best.sim || (sim === best.sim && byFame(e, best.e) < 0))) best = { e, sim };
      }
      return best && titleHit(best.e);
    },
    person(text, leftover) {
      const tokens = [...text.matchAll(TOKEN_RE)].map((m) => ({ raw: m[0], key: normalizeTitle(m[0]), start: m.index, end: m.index + m[0].length }));
      for (const n of NAME_SPANS) {
        for (let i = 0; i + n <= tokens.length; i++) {
          const span = tokens.slice(i, i + n);
          const [p] = [...(byName.get(span.map((t) => t.key).join(' ')) ?? [])].sort(byRoleFame);
          if (p) return hit(p, span[0]!.start, span.at(-1)!.end);
        }
      }
      const surname = leftover.length === 1 ? normalizeTitle(leftover[0]!) : '';
      if (surname.length < SURNAME_MIN_CHARS) return null;
      const owners = bySurname.get(surname) ?? [];
      const directors = owners.filter((p) => p.directed.length >= SURNAME_DIRECTOR_MIN_FILMS).map((p) => ({ p, fame: fame(p.directed) }));
      const pool = (directors.length ? directors : owners.filter((p) => p.cast.length >= SURNAME_ACTOR_MIN_FILMS).map((p) => ({ p, fame: fame(p.cast) }))).sort((a, b) => b.fame - a.fame);
      const at = tokens.findIndex((t) => t.key === surname);
      const token = tokens[at];
      // A lower-case word is a surname only alone or after "by": "a film about a king" and "something wise" name no director.
      const named = token != null && (/^\p{Lu}/u.test(token.raw) || tokens.length === 1 || tokens[at - 1]?.key === 'by');
      if (!pool[0] || !named || (pool[1] && pool[0].fame < SURNAME_MIN_LEAD * pool[1].fame)) return null;
      return hit(pool[0].p, token!.start, token!.end);
    },
  };
  cache.set(index, names);
  return names;
}

/** The rules over the catalog's search index. */
export const loadTextNames = async (db: Db): Promise<TextNames> => textNames(await loadIndex(db));

/** Rules that know no title and no person: for callers with no catalog. */
export const NO_NAMES: TextNames = textNames(buildIndex([], []));
