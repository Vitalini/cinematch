/**
 * What a text refuses. A refusal ("no", "not", "without", "I don't want") binds the word or phrase
 * right after it and every item of the list that follows, and nothing else. A bound word either
 * rules something out or is named as not used; it is never read as a wish.
 */
import { LIMIT_RE } from './conditions.ts';
import { KIDS_RE } from './kids-words.ts';
import type { AppliedWord } from './parse-text.ts';
import { AXIS_WORDS, COMPANY_RULES, ERA_RE, LESSER_KNOWN_RE, NAMED_ONLY, NEW_WORDS, paint, REFUSED, ROMCOM, SHORT_RE, TEXT_GENRES, type Span } from './text-words.ts';

/** What a bound word does: it applies a rule word, leaves a genre out, or sets nothing. */
type Effect = { applies: AppliedWord } | { genre: string } | null;

const FILMS = String.raw`(?:films?|movies?|ones?|stuff)`;
const FILMS_BEFORE = String.raw`(?:${FILMS}\s+(?:that(?:\s+(?:is|are)|['’]s)\s+)?)?`;
/** Words that ask for something no rule can turn round: a limit, a decade, a company, fame, a film to be like. */
const UNREAD = [
  `(?:${LIMIT_RE.source})`,
  String.raw`(?:${SHORT_RE.source}|\b(?:shorter|newer|long|lengthy)\b)(?:\s+${FILMS}\b)?`,
  String.raw`(?:(?:from|in)\s+(?:the\s+)?(?:(?:early|mid|late)[\s-]+)?)?(?:${ERA_RE.source})(?:\s+${FILMS}\b)?`,
  String.raw`(?:(?:for|on)\s+(?:an?\s+|the\s+|my\s+)?)?(?:${[KIDS_RE, ...COMPANY_RULES.map(([, re]) => re)].map((re) => re.source).join('|')})`,
  `(?:${LESSER_KNOWN_RE.source})`,
  String.raw`(?:like|similar\s+to)\s+(?:(?!\s+(?:but|and|with|under|less|for|in|that|which|only|please)\b)[^,.;!?])+`,
];
const sticky = (source: string) => new RegExp(source, 'iy');
/** The first row that matches wins: "romantic comedy" is a romance before it is a comedy. */
const BOUND: ReadonlyArray<readonly [RegExp, Effect]> = [
  [sticky(ROMCOM), { genre: 'romance' }],
  [sticky(String.raw`\b(?:depressing|sad|bleak|dark|grim|gloomy)\b`), { applies: 'not_dark' }],
  [sticky(String.raw`\b(?:scary|creepy|spooky|frightening|horror)\b`), { applies: 'not_scary' }],
  [sticky(AXIS_WORDS.map(([re]) => re.source).join('|')), null],
  ...[...TEXT_GENRES, ...NAMED_ONLY].map(([re, genre]) => [sticky(re.source), { genre }] as const),
  [sticky(`${FILMS_BEFORE}(?:${UNREAD.join('|')})`), null],
];
const HEAD_RE = new RegExp(String.raw`(?:\bi(?:['’]m)?\s+)?${REFUSED}\s+`, 'gi');
/** New films refused: the date rules of the parser answer it, and the list behind it is refused too. */
const NEW_FILMS = sticky(String.raw`${NEW_WORDS}(?:\s+${FILMS}\b)?`);
/** What stands between two items of a list; `join` is empty after a comma alone. */
const BETWEEN = sticky(String.raw`(?:\s+${FILMS}\b)?(?<comma>\s*,)?\s*(?:(?<join>\b(?:or|nor|and)\b|[&/])\s*)?(?<article>(?:an?|any|the)\s+)?`);
/** A genre as a noun, which a refusal lists: "no westerns and musicals". "Not scary and funny" asks for a funny film. */
const isNoun = (phrase: string, effect: Effect) => effect != null && ('genre' in effect ? !/^(?:funny|romantic|animated)$/i.test(phrase) : /^horror$/i.test(phrase));

interface Hit {
  from: number;
  to: number;
  effect: Effect;
}
const boundAt = (text: string, at: number): Hit | null => {
  for (const [re, effect] of BOUND) {
    re.lastIndex = at;
    const m = re.exec(text);
    if (m) return { from: at, to: at + m[0].length, effect };
  }
  return null;
};

/**
 * The items of the list behind a refused phrase that ends at `end`. A comma alone starts a new wish
 * ("no horror, thriller"), so a list with commas counts up to its last "or", "nor" or "and", or when
 * it is only plurals ("no westerns, musicals"). `joined`: the list must start with such a word.
 */
function listAfter(text: string, end: number, joined: boolean): Hit[] {
  const hits: Hit[] = [];
  let kept = 0;
  let doubtful = false;
  for (let at = end; ; at = hits.at(-1)!.to) {
    BETWEEN.lastIndex = at;
    const m = BETWEEN.exec(text)!;
    const { comma, join, article } = m.groups!;
    if (!comma && !join) break;
    if (joined && !hits.length && !join) break;
    const start = at + m[0].length;
    const hit = boundAt(text, start);
    if (!hit) break;
    const phrase = text.slice(hit.from, hit.to);
    const either = join != null && !/^and$/i.test(join);
    if (!either && article) break;
    if (!either && !isNoun(phrase, hit.effect)) {
      // "Not scary, funny or sad" can ask for a funny film or refuse one.
      if (join) break;
      doubtful = true;
    }
    hits.push(doubtful ? { ...hit, effect: null } : hit);
    const plurals = /s$/i.test(text.slice(end - 1, end)) && hits.every((h) => /s$/i.test(text.slice(h.from, h.to))) && /^\s*(?:$|[.;!?])/.test(text.slice(hit.to));
    if (join || plurals) kept = hits.length;
  }
  return hits.slice(0, kept);
}

export interface Refusals {
  applied: AppliedWord[];
  /** The genres left out, horror as `not_scary` in `applied`. */
  genres: string[];
  /** Where the phrases that set nothing stand. */
  unread: Span[];
  /** Every span the refusals read. */
  spans: Span[];
}

/** Reads the refusals of a text whose titles are painted over. `refused`: the phrases of countries and languages already read as left out. */
export function readRefusals(untitled: string, refused: readonly Span[]): Refusals {
  const out: Refusals = { applied: [], genres: [], unread: [], spans: [] };
  const text = paint(untitled, refused, ' ');
  /** `from`: where the span that leaves the text starts; `phrase`: where the named phrase starts. */
  const take = (from: number, hit: Hit, phrase: number) => {
    out.spans.push([from, hit.to]);
    if (!hit.effect) out.unread.push([phrase, hit.to]);
    else if ('genre' in hit.effect) out.genres.push(hit.effect.genre);
    else out.applied.push(hit.effect.applies);
  };
  const takeList = (end: number, joined: boolean) => {
    let from = end;
    for (const hit of listAfter(text, end, joined)) {
      take(from, hit, hit.from);
      from = hit.to;
    }
  };
  for (const [, end] of refused) takeList(end, true);
  for (const m of text.matchAll(HEAD_RE)) {
    const end = m.index + m[0].length;
    // "I don't like Arrival" refuses the film as "not like Arrival" does.
    const like = /\blike\s+$/i.exec(m[0]);
    const hit = boundAt(text, end) ?? (like && boundAt(text, m.index + like.index));
    if (out.spans.some(([from, to]) => m.index >= from && m.index < to)) continue;
    if (!hit) {
      NEW_FILMS.lastIndex = end;
      if (NEW_FILMS.test(text)) takeList(NEW_FILMS.lastIndex, true);
      continue;
    }
    take(m.index, hit, m.index);
    takeList(hit.to, false);
  }
  return out;
}
