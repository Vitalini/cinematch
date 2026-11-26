/** Longest "why" line the check accepts. */
export const MAX_WHY_LENGTH = 180;

/** Words that may start a sentence without appearing in the facts. */
const STARTERS = new Set(
  'a an the this that these it its if when with for and but so yet you your here there one two like close fits short long quiet warm dark light slow fast just perfect great ideal another all both from on in at as by of to after before since while tonight'.split(
    ' ',
  ),
);

const tokens = (text: string) => text.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) ?? [];
/** "Arrival's" counts as "Arrival". */
const bare = (w: string) => w.replace(/['’]s$/u, '');
const hasDigit = (w: string) => /\p{N}/u.test(w);
const isCapitalised = (w: string) => /^\p{Lu}/u.test(w);

/** True when `token` opens a sentence in `line`. */
function opensSentence(line: string, index: number): boolean {
  const before = line.slice(0, index).trimEnd();
  return before === '' || /[.!?:;—–-]$/u.test(before) || /["'“‘(]$/u.test(before);
}

/**
 * Accepts a "why" line only when it states nothing beyond the given facts. Every number must
 * appear in the facts, every capitalised word inside a sentence must be a capitalised word of
 * the facts (a film, a person or a mood name), and a sentence may open only with a common word
 * or a word of the facts. A line that names any other film, person or figure is rejected.
 */
export function checkWhy(line: string, facts: readonly string[]): boolean {
  const text = line.trim();
  if (text === '' || text.length > MAX_WHY_LENGTH || /[\n\r]|https?:|www\./i.test(text)) return false;
  const factTokens = facts.flatMap((f) => tokens(f).map(bare));
  const names = new Set(factTokens.filter(isCapitalised));
  const words = new Set(factTokens.map((w) => w.toLowerCase()));
  const numbers = new Set(factTokens.filter(hasDigit));

  let from = 0;
  for (const raw of tokens(text)) {
    const index = text.indexOf(raw, from);
    from = index + raw.length;
    const w = bare(raw);
    if (hasDigit(w)) {
      if (!numbers.has(w)) return false;
      continue;
    }
    if (!isCapitalised(w)) continue;
    if (names.has(w)) continue;
    const lower = w.toLowerCase();
    if (opensSentence(text, index) && (STARTERS.has(lower) || words.has(lower))) continue;
    return false;
  }
  return true;
}
