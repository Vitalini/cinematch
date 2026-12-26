/**
 * What a text refuses. A refusal ("no", "not", "without", "I don't want") binds the word or phrase
 * right after it and every item of the list that follows, and nothing else. The other words of its
 * scope set nothing (`negation-scope.ts`).
 */
import { isDoubled, REFUSED } from './negation-scope.ts';
import type { AppliedWord } from './parse-text.ts';
import { AXIS_WORDS, NAMED_ONLY, NEW_WORDS, paint, ROMCOM, TEXT_GENRES, type Span } from './text-words.ts';

/** What a bound word does: it applies a rule word, leaves a genre out, or only keeps its place in the list. */
type Effect = { applies: AppliedWord } | { genre: string } | null;

const FILMS = String.raw`(?:films?|movies?|ones?|stuff)`;
const sticky = (source: string) => new RegExp(source, 'iy');
/** The first row that matches wins: "romantic comedy" is a romance before it is a comedy. */
const BOUND: ReadonlyArray<readonly [RegExp, Effect]> = [
  [sticky(ROMCOM), { genre: 'romance' }],
  [sticky(String.raw`\b(?:depressing|sad|bleak|dark|grim|gloomy)\b`), { applies: 'not_dark' }],
  [sticky(String.raw`\b(?:scary|creepy|spooky|frightening|horror)\b`), { applies: 'not_scary' }],
  [sticky([...AXIS_WORDS.map(([re]) => re.source), NEW_WORDS].join('|')), null],
  ...[...TEXT_GENRES, ...NAMED_ONLY].map(([re, genre]) => [sticky(re.source), { genre }] as const),
];
const HEAD_RE = new RegExp(String.raw`${REFUSED}\s+`, 'giu');
/** What stands between two items of a list; `join` is empty after a comma alone. */
const BETWEEN = sticky(String.raw`(?:\s+${FILMS}\b)?(?<comma>\s*,)?\s*(?:(?<join>\b(?:or|nor|and)\b|[&/])\s*)?(?<article>(?:an?|any|the)\s+)?`);
/** A genre as a noun, which a refusal lists: "no westerns and musicals". */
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
    // "Not scary, funny or sad" can ask for a funny film or refuse one.
    if (!either && (article || !isNoun(phrase, hit.effect))) break;
    hits.push(hit);
    const plurals = /s$/i.test(text.slice(end - 1, end)) && hits.every((h) => /s$/i.test(text.slice(h.from, h.to))) && /^\s*(?:$|[.;!?])/.test(text.slice(hit.to));
    if (join || plurals) kept = hits.length;
  }
  return hits.slice(0, kept);
}

export interface Refusals {
  applied: AppliedWord[];
  /** The genres left out, horror as `not_scary` in `applied`. */
  genres: string[];
  /** Every span the refusals read. */
  spans: Span[];
}

/** Reads the refusals of a text whose titles are painted over. `refused`: the phrases of countries and languages already read as left out. */
export function readRefusals(untitled: string, refused: readonly Span[]): Refusals {
  const out: Refusals = { applied: [], genres: [], spans: [] };
  const text = paint(untitled, refused, ' ');
  const take = (from: number, { to, effect }: Hit) => {
    if (!effect) return;
    out.spans.push([from, to]);
    if ('genre' in effect) out.genres.push(effect.genre);
    else out.applied.push(effect.applies);
  };
  const takeList = (end: number, joined: boolean) => {
    let from = end;
    for (const hit of listAfter(text, end, joined)) {
      take(from, hit);
      from = hit.to;
    }
  };
  for (const [, end] of refused) takeList(end, true);
  for (const m of text.matchAll(HEAD_RE)) {
    const hit = boundAt(text, m.index + m[0].length);
    if (!hit || isDoubled(untitled, m.index) || out.spans.some(([from, to]) => m.index >= from && m.index < to)) continue;
    take(m.index, hit);
    takeList(hit.to, false);
  }
  return out;
}
