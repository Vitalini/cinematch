/**
 * Where a text refuses something. The scope of a negation goes from the negation word to the end of
 * its clause, and no rule reads a wish inside it: a refusal the grammar knows applies
 * (`refusals.ts`, `conditions.ts`), and every other word there is named as not used. So a way to
 * refuse that no rule knows can lose a wish, with a note, and never becomes its opposite.
 */
import { AXIS_WORDS, LENGTH, NUMBERS, paint, type Span } from './text-words.ts';

const NOT_WHY = String.raw`(?<!\bwhy\s+)`;
/** The words between a negation and what it refuses. */
const FILLERS = String.raw`(?:\s+(?:an?|any|anything|the|more|into|really|particularly|especially|too|very|so|overly|to\s+(?:see|watch)|in\s+the\s+mood\s+for|up\s+for))*`;
/**
 * The negations a refusal is read after: "no films from 2025", "I don't want new movies", "anything
 * but new films", "not in the mood for horror". Not "why not a new comedy".
 */
export const REFUSED = String.raw`(?:${NOT_WHY}\b(?:not|(?:do\s+not|don['’]?t)\s+(?:want|like|need|feel\s+like|show(?:\s+me)?))|\b(?:no|nothing|without|never|neither|nor|avoid|skip|hate|dislike|except(?:\s+for)?|excluding|(?:any|every)thing\s+but|(?:other|rather)\s+than|instead\s+of))${FILLERS}`;

/** Every negation word, also one that no refusal is read after: "it shouldn't be", "tired of". */
const NEGATION = [
  String.raw`${NOT_WHY}\b(?:(?:is|are|do|does|did|has|have|should|would|could|can|must|will)\s+)?not\b`,
  String.raw`${NOT_WHY}\b(?:\p{L}+n['’]t|(?:do|does|did|is|are|was|were|has|have|had|would|should|could|ca|wo)nt|cannot)\b`,
  String.raw`\b(?:no|nothing|none|nobody|without|never|neither|nor|avoid(?:s|ing)?|skip(?:s|ping)?|hate[sd]?|hating|dislike[sd]?|except|exclud(?:e|es|ing)|minus)\b`,
  String.raw`\b(?:(?:any|every)thing\s+but|(?:other|rather)\s+than|instead\s+of|(?:apart|aside)\s+from|free\s+(?:of|from)|(?:sick|tired|bored|fed\s+up)\s+(?:of|with)|(?:stay|keep|steer)\s+(?:away|clear)\s+(?:from|of)|(?:leave|rule)\s+out)\b`,
].join('|');
const ADVERBS = String.raw`(?:(?:really|just|also|definitely|certainly|absolutely|rather|please|would|am|are|is|was)\s+)*`;
/** "I'm not into horror", "definitely not a western": the words before a negation that ask for nothing without it. */
export const SPEAKER = String.raw`(?:\b(?:i|we|it|that|this)(?:['’](?:m|re|d|ve|s))?\s+)?(?:\b${ADVERBS})?`;
/** "Non-American" and "horror-free" refuse one word. */
const ONE_WORD = String.raw`\bnon(?!-?stop\b)[-\s]\s*[^\s,.;!?]+|(?<![\p{L}\p{N}-])[\p{L}\p{N}]+-free\b`;
const NEGATION_RE = new RegExp(String.raw`(?<speaker>${SPEAKER})(?:(?<word>${ONE_WORD})|${NEGATION})`, 'giu');

/** The end of a clause. No point of a name or a number is one: "J.J. Abrams", "Mr. Hitchcock", "1.5 hours", "1,5 hours". */
const CLAUSE_END_RE = /(?<!\b(?:\p{L}|mr|mrs|ms|dr|st|jr|sr))\.(?!\d)|(?<!\d),|,(?!\d)|[;!?\n]|\bbut\b/giu;
/** Words that start a new wish after a comma: "no horror, a comedy or a thriller". */
const WISH = String.raw`(?:an?|the|some|something|any|anything|maybe|perhaps|just|only|prefer\p{L}*|ideally|i|i['’]\p{L}+|we|please|give|show|find|with|for|from|in|under|over|below|less|more|up|at|max\p{L}*|about|like|similar|${Object.keys(NUMBERS).join('|')}|\p{L}*\d\S*)\b`;
const ITEM = String.raw`(?!${WISH})[^\s,.;:!?]+(?:\s+(?!(?:or|nor)\b)[^\s,.;:!?]+){0,2}`;
/** A comma stays inside the scope when a list goes on behind it up to "or": "no westerns, dark thrillers or horror". */
const LIST_GOES_ON_RE = new RegExp(String.raw`^,\s*(?:${ITEM}\s*,\s*)*(?:${ITEM}\s+)?(?:or|nor)\s`, 'iu');

const FEEL = String.raw`(?:${AXIS_WORDS.map(([re]) => re.source).join('|')}|\b(?:scary|creepy|spooky|frightening|long|lengthy|short)\b)`;
const NOT_THIS = String.raw`(?:(?:is|are)\s+)?(?:not|(?:is|are)n['’]?t)\s+`;
/** The forms that refuse less than their clause. Nothing else narrows a scope. */
const NARROW: readonly RegExp[] = [
  // "a not too scary Japanese thriller": the feel word belongs to the noun phrase behind it.
  String.raw`${NOT_THIS}(?:too|so|very|overly|really|particularly|especially)\s+${FEEL}(?=\s+(?!(?:and|or|nor|please|tonight|that|which|like|about|to|as|than|enough)\b)[\p{L}\p{N}#'’])`,
  // "something not scary from Japan": what follows belongs to "something".
  String.raw`${NOT_THIS}${FEEL}(?=\s+(?:from|in|with|by|for|under|below|within|less\s+than|up\s+to|at\s+most)\b)`,
  // "no more than two hours" is a time limit.
  String.raw`(?:no|not)\s+(?:(?:more|longer)\s+than|over|above)\s+${LENGTH}(?!\s+(?:or|nor)\b)`,
].map((source) => new RegExp(`(?:${source})`, 'iuy'));

interface Scope {
  /** Where the span that leaves the text starts: "I'm" of "I'm not into horror". */
  from: number;
  /** Where the refused words start. */
  inside: number;
  to: number;
}

function clauseEnd(text: string, from: number): number {
  CLAUSE_END_RE.lastIndex = from;
  for (let m = CLAUSE_END_RE.exec(text); m; m = CLAUSE_END_RE.exec(text)) if (!LIST_GOES_ON_RE.test(text.slice(m.index))) return m.index;
  return text.length;
}

const scopes = (text: string): Scope[] =>
  [...text.matchAll(NEGATION_RE)].map((m) => {
    const at = m.index + m.groups!.speaker!.length;
    const inside = m.index + m[0].length;
    if (m.groups!.word) return { from: at, inside, to: inside };
    const narrow = NARROW.map((re) => {
      re.lastIndex = at;
      return re.exec(text);
    }).find((hit) => hit);
    return { from: m.index, inside, to: narrow ? at + narrow[0].length : clauseEnd(text, inside) };
  });

/** The scopes of the negations of a text whose titles are painted over, joined where they overlap. */
export function negationScopes(text: string): Span[] {
  const out: Array<[number, number]> = [];
  for (const { from, to } of scopes(text)) {
    const last = out.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/** What stands between two refusals of one clause: "no westerns and no musicals". Not a relative clause: "nothing that is slow and without horror". */
const JOINED_RE = new RegExp(String.raw`^(?!.*\b(?:that|which|who|where|with)\b).*(?:[,;/&]|\b(?:and|or|nor|but)\b)\s*${SPEAKER}$`, 'isu');
/** True when the negation at `at` stands inside another one, so it refuses nothing: "I don't want a film without horror". */
export const isDoubled = (text: string, at: number) =>
  scopes(text).some((s) => at >= s.inside && at < s.to && !/^nor\b/i.test(text.slice(at)) && !JOINED_RE.test(text.slice(s.inside, at)));

/** The text with its refused parts painted over. */
export const outsideNegations = (text: string) => paint(text, negationScopes(text), ' ');
