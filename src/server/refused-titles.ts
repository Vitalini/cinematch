import { otherWords, titleSpan, type DroppedPhrase } from './parse-text.ts';
import type { TextNames, TitleHit } from './text-names.ts';
import type { Span } from './text-words.ts';

/** What stands where a title was. */
const GAP = '…';
const YEAR_RE = /^\(?(?:19|20)\d\d\)?$/;
const isCapital = (word: string) => /^[^\p{L}\p{N}]*\p{Lu}/u.test(word);
const bare = (word: string) => word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

/** Where `phrase` names a film or a series that `refuses`: after "like", or as whole words, the longest title first. */
function refusedSpan(phrase: string, names: TextNames, refuses: (hit: TitleHit) => boolean): Span | null {
  const named = (hit: TitleHit | null) => hit != null && refuses(hit);
  const seed = titleSpan(phrase, names);
  if (seed && named(names.title(phrase.slice(...seed)))) return seed;
  const tokens = [...phrase.matchAll(/\S+/g)].map((m) => ({ raw: m[0], at: m.index, end: m.index + m[0].length }));
  // "not for kids" asks for a company, although a film has the title "Kids": there a title needs its capital.
  const unread = new Set(otherWords(phrase));
  for (let n = tokens.length; n > 0; n--) {
    for (let i = 0; i + n <= tokens.length; i++) {
      const span = tokens.slice(i, i + n);
      if (!span.some((t, k) => unread.has(bare(t.raw)) || (i + k > 0 && isCapital(t.raw)))) continue;
      const words = phrase.slice(span[0]!.at, span.at(-1)!.end);
      const start = n > 1 && span.every((t) => isCapital(t.raw));
      if (!named(names.wholeTitle(words)) && !(start && named(names.title(words)))) continue;
      const year = tokens[i + n];
      return [span[0]!.at, year && YEAR_RE.test(year.raw) ? year.end : span.at(-1)!.end];
    }
  }
  return null;
}

/** `phrase` with "…" in place of every title that `refuses`; undefined when no word is left. */
function withoutTitles(phrase: string, names: TextNames, refuses: (hit: TitleHit) => boolean): string | undefined {
  let left = phrase;
  for (let span = refusedSpan(left, names, refuses); span; span = refusedSpan(left, names, refuses)) left = `${left.slice(0, span[0])}${GAP}${left.slice(span[1])}`;
  return /[\p{L}\p{N}]/u.test(left) ? left : undefined;
}

/**
 * The typed phrases an answer repeats, without the titles the viewer may not see: the edge every
 * such phrase passes. A film the text asks for is refused before this, with the whole request
 * (`recommendCore`); here the text only names one, as in "a comedy, nothing like <title>".
 */
export function shownPhrases(typed: { dropped?: readonly DroppedPhrase[]; unused?: readonly string[] }, names: TextNames, refuses: (hit: TitleHit) => boolean): { dropped: DroppedPhrase[]; unused: string[] } {
  const clean = (phrase: string) => withoutTitles(phrase, names, refuses);
  return {
    dropped: (typed.dropped ?? []).flatMap((d) => {
      const phrase = clean(d.phrase);
      return phrase == null ? [] : [{ ...d, phrase, ...(d.with != null && { with: clean(d.with) ?? GAP }) }];
    }),
    unused: (typed.unused ?? []).flatMap((phrase) => clean(phrase) ?? []),
  };
}
