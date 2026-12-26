/**
 * The hard conditions of a typed request: country, language, a genre left out, a time limit and
 * "less widely known". One closed grammar reads them, each as one item with an id of its own, and
 * every item holds until the person takes that id back. A word the grammar cannot place sets
 * nothing and is named as not used.
 */
import { codesOf, countryName, LANGUAGES, languageName, PLACES, REGIONS } from '../data/wikidata/origin-table.ts';
import type { OriginLimit, RecommendRequest } from '../engine/types.ts';
import { AXIS_WORDS, COUNT, ERA_RE, LESSER_KNOWN_RE, MOOD_CUE_RE, NAMED_ONLY, NEW_WORDS, NUMBERS, paint, REFUSED, ROMCOM, type Span, TEXT_GENRES, TO_UNIT, withoutSubject } from './text-words.ts';

export type Condition =
  /** `names`: the countries or languages of `codes`, in the same order. */
  | (OriginLimit & { id: `${OriginLimit['kind']}:${string}`; names: string[] })
  /** "Not scary" keeps the id of its rule word. */
  | { id: `genre_out:${string}` | 'not_scary'; kind: 'genre_out'; genre: string }
  /** The longest runtime that passes, in minutes. */
  | { id: `minutes:${number}`; kind: 'minutes'; max: number }
  | { id: 'lesser_known'; kind: 'less_known' };
/** The ids that name one condition by its value; the others are parts of their own. */
export type ConditionId = Exclude<Condition['id'], 'not_scary' | 'lesser_known'>;

const CONDITION_ID_RE = /^(?:(?:country|language)_(?:in|out):[A-Za-z]{2,3}(?:-[A-Za-z]{2,3}){0,99}|genre_out:[a-z_]{2,20}|minutes:\d{1,6})$/;
export const isConditionId = (id: string): id is ConditionId => CONDITION_ID_RE.test(id);

export const originId = ({ kind, codes }: OriginLimit): `${OriginLimit['kind']}:${string}` => `${kind}:${codes.join('-')}`;
const originItem = (kind: OriginLimit['kind'], codes: readonly string[]): Condition => {
  const limit = { kind, codes: [...new Set(codes)].sort() };
  return { id: originId(limit), ...limit, names: limit.codes.map(kind.startsWith('country') ? countryName : languageName) };
};

/** The request fields that enforce the items; a field no item needs is absent. */
export function conditionFields(items: readonly Condition[]): Pick<RecommendRequest, 'maxRuntimeMin' | 'withoutGenres' | 'lesserKnown' | 'origins'> {
  const minutes = items.flatMap((c) => (c.kind === 'minutes' ? [c.max] : []));
  const genres = items.flatMap((c) => (c.kind === 'genre_out' ? [c.genre] : []));
  const origins = items.flatMap((c) => ('codes' in c ? [{ kind: c.kind, codes: c.codes }] : []));
  return {
    ...(minutes.length && { maxRuntimeMin: Math.min(...minutes) }),
    ...(genres.length && { withoutGenres: [...new Set(genres)].sort() }),
    ...(items.some((c) => c.kind === 'less_known') && { lesserKnown: true }),
    ...(origins.length && { origins }),
  };
}

const MINUTES = String.raw`(?:minutes?|mins?|m)(?![a-z])`;
/** A typed length: "90 minutes", "an hour and a half", "1h30", "2 hours 15 minutes". */
const AMOUNT = String.raw`(?<n>${COUNT})(?<half>\s+and\s+a\s+half)?${TO_UNIT}(?:(?<hours>hours?|hrs?|h)|${MINUTES})(?![a-z])(?:(?<halfAfter>\s+and\s+a\s+half\b)|\s*(?:and\s+)?(?<more>\d{1,2})(?:\s*${MINUTES}|(?!\d|[.,]\d|\s*[a-z])))?`;
const unnamed = (source: string) => source.replace(/\?<\w+>/g, '?:');
const LENGTH = String.raw`(?<![\d.,])\b${unnamed(AMOUNT)}`;
const STRICT = String.raw`under|less\s+than|shorter\s+than|below`;
const NOT_OVER = String.raw`${REFUSED}\s+(?:(?:films?|movies?)\s+)?(?:(?:more|longer)\s+than|over|above)`;
const INCLUSIVE = String.raw`at\s+most|${NOT_OVER}|up\s+to|within|max(?:imum)?(?:\s+of)?`;
/** A time limit with its number, before or after it: "under 90 minutes", "90 minutes or less". */
export const LIMIT_RE = new RegExp(String.raw`\b(?:${STRICT}|${INCLUSIVE})\s+${LENGTH}|${LENGTH}\s+(?:or\s+(?:less|shorter|under)|max(?:imum)?|tops|at\s+most)\b`, 'i');
/** Any other length, which is no upper limit: "about 2 hours", "over 90 minutes", "90 minutes or more". */
export const OTHER_LENGTH_RE = new RegExp(
  String.raw`(?:\b(?:about|around|roughly|approximately|nearly|almost|over|above|at\s+least|min(?:imum)?(?:\s+of)?|(?:more|longer)\s+than|between\s+\d+\s+and)\s+)?${LENGTH}(?:\s+or\s+(?:more|longer)\b)?`,
  'i',
);

/** The whole minutes a limit admits: a strict one ends below the typed length, an inclusive one at it. */
export function limitMinutes(limit: string): number {
  const { n, half, halfAfter, hours, more } = new RegExp(String.raw`(?<![\d.,])\b${AMOUNT}`, 'i').exec(limit)!.groups!;
  const typed = (NUMBERS[n!.toLowerCase().split(/\s+/).at(-1)!] ?? Number(n!.replace(',', '.'))) + (half || halfAfter ? 0.5 : 0);
  // Rounded past any digit a person types: 2.05 hours are 123 minutes, not 122.99999999999999.
  const minutes = Math.round((hours ? typed * 60 : typed) * 1e6) / 1e6 + Number(more ?? 0);
  return new RegExp(`^(?:${STRICT})`, 'i').test(limit) ? Math.max(0, Math.ceil(minutes) - 1) : Math.floor(minutes);
}
export const minutesItem = (max: number): Condition => ({ id: `minutes:${max}`, kind: 'minutes', max });

/** Where a text with its titles painted over asks for less widely known films, outside its subject. */
export const lessKnownPhrase = (text: string) => withoutSubject(text).match(LESSER_KNOWN_RE);

interface Word {
  /** The codes of a nationality adjective: "Danish", "US". */
  from?: readonly string[];
  /** The codes of a country's name: "Denmark". */
  country?: readonly string[];
  /** The codes of a language: "Danish". */
  language?: readonly string[];
}

/** Names a person types that differ from the one `countryName` gives. */
const COUNTRY_ALIASES: Readonly<Record<string, readonly string[]>> = {
  US: ['US', 'U.S.', 'USA', 'U.S.A.', 'United States of America', 'the States', 'America'],
  GB: ['UK', 'U.K.', 'Britain', 'Great Britain'],
  CZ: ['Czech Republic', 'Czechia'],
  NL: ['Holland'],
  KR: ['Korea'],
  HK: ['Hong Kong'],
  MO: ['Macau', 'Macao'],
  TR: ['Turkey'],
  MM: ['Burma', 'Myanmar'],
  PS: ['Palestine'],
  CI: ['Ivory Coast'],
  BA: ['Bosnia'],
  MK: ['Macedonia'],
  AE: ['UAE'],
  SU: ['USSR'],
};
/** Words for a place that no stored code answers, so they are only named. */
const UNPLACED = [
  ...['European', 'Asian', 'African', 'Latin American', 'South American', 'North American', 'Central American', 'Middle Eastern', 'foreign', 'Hollywood', 'Bollywood', 'Scottish'],
  ...['African American', 'Asian American', 'Native American', 'Europe', 'Asia', 'Africa', 'Latin America', 'South America', 'North America', 'Middle East', 'England', 'Scotland', 'Wales'],
];
/** Names of countries that are also something else: they count only after a word of place. */
const AMBIGUOUS = new Set(['chad', 'georgia', 'jordan', 'turkey', 'guinea', 'us', 'mali', 'niger', 'cuba']);

const WORDS = new Map<string, Word>();
const add = (name: string, word: Word) => {
  const key = name.toLowerCase();
  WORDS.set(key, { ...WORDS.get(key), ...word });
};
for (const w of UNPLACED) add(w, {});
for (const a of new Set(PLACES.flatMap((p) => p.adjectives))) add(a, { from: codesOf(PLACES.filter((p) => p.adjectives.includes(a))) });
add('West German', { from: ['DE'] });
for (const [region, codes] of Object.entries(REGIONS)) add(region, { from: codes });
add('Scandinavia', { country: REGIONS.Scandinavian! });
for (const p of PLACES) for (const name of [countryName(p.code), ...(COUNTRY_ALIASES[p.code] ?? [])]) add(name, { country: codesOf([p]) });
for (const [code, words] of [['US', ['US', 'U.S.', 'USA']], ['GB', ['UK', 'U.K.']]] as const) for (const w of words) add(w, { from: [code] });
for (const name of new Set(LANGUAGES.flatMap((l) => l.names))) add(name, { language: codesOf(LANGUAGES.filter((l) => l.names.includes(name))) });

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[\s-]+/g, '[\\s-]+');
const WORD_RE = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${[...WORDS.keys()].sort((a, b) => b.length - a.length).map(escaped).join('|')})(?![\p{L}\p{N}])`, 'giu');

const sources = (rows: ReadonlyArray<readonly [RegExp, ...unknown[]]>) => rows.map(([re]) => re.source).join('|');
/** Topics that need a film word after them: "a French war film", but not "French music". */
const TOPIC = String.raw`\b(?:war|soldiers?|sports?|music|space|trial|courtroom|gangsters?|funny|romantic|animated)\b`;
const FILM = String.raw`\b(?:hidden\s+gems?|films?|movies?|cinema|gems?|pictures?|flicks?|productions?)\b`;
/** A genre that is also a kind of film. */
const KIND = String.raw`(?!${TOPIC})(?:${ROMCOM}|${sources(TEXT_GENRES)}|${sources(NAMED_ONLY)})`;
/** Words that another rule reads: they may stand between the country and the film. */
const READ = String.raw`(?:${[TOPIC, NEW_WORDS, LESSER_KNOWN_RE.source, MOOD_CUE_RE.source, ERA_RE.source, sources(TEXT_GENRES), sources(NAMED_ONLY), sources(AXIS_WORDS)].join('|')}|\b(?:short|shorter|feature|family|silent|black[- ]and[- ]white|very|really|quite)\b)`;
const GAP = String.raw`(?:\s*,\s*(?:and\s+)?|\s+(?:and\s+)?)`;
const NOUN = String.raw`(?:${GAP}${READ})*?${GAP}(?:${KIND}|${FILM})`;
const END = String.raw`\s*(?:$|[,.;:!?)])`;
/** What may follow a condition that no film word ends. */
const FOLLOW = String.raw`(?:${END}|\s+(?:and|but|or|please|tonight|with|without|no|not|under|below|less|at|up|max|shorter|within|for|from|about|like|that|which|\d+)\b)`;
const LANGUAGE_TAIL = String.raw`[\s-]+(?:language|speaking)\b`;

const starts = (source: string) => new RegExp(`^(?:${source})`, 'iu');
const ends = (source: string) => new RegExp(`(?:${source})$`, 'iu');
/** A negated phrase leaves whole, with the kinds and the film word that end it. */
const NOUN_WHOLE = starts(String.raw`(?:${GAP}${READ})*?${GAP}(?:${KIND}|${FILM})(?:\s+(?:${READ}|${FILM}))*`);
const NOUN_AFTER = starts(NOUN);
/** "British crime, under 90 minutes": the topic alone ends the clause. */
const CRIME_AFTER = starts(String.raw`\s+(?:crime|heist)\b${END}`);
const FOLLOWED = starts(FOLLOW);
const LANGUAGE_AFTER = starts(LANGUAGE_TAIL);

const NO = String.raw`(?<!\bwhy\s+)\b(?:but\s+)?(?:not|no|nothing|never|without)`;
const NOT_A = ends(String.raw`${NO}(?:\s+(?:an?|any))?\s+`);
const NON = ends(String.raw`\bnon[-\s]\s*`);
const FILMS = String.raw`(?:(?:${READ}|${FILM}|\b(?:an?|any|anything|something|ones?))\s+)*`;
const FROM = String.raw`\bfrom\s+(?:the\s+)?`;
const IN = String.raw`\bin\s+(?:the\s+)?`;
const NOT_FROM = ends(String.raw`${NO}\s+${FILMS}${FROM}`);
const NOT_IN = ends(String.raw`${NO}\s+${FILMS}${IN}`);
const HEAD = String.raw`(?:${KIND}|${TOPIC}|${FILM}|\b(?:crime|heist|something|anything))\s+`;
const FILMS_FROM = ends(HEAD + FROM);
const FILMS_IN = ends(HEAD + IN);
const BARE_FROM = ends(FROM);
const BARE_IN = ends(IN);

/** A negation that stands before a word in its clause and that no rule reads: the word after it is never asked for. */
const REFUSAL_RE =
  /(?<!\bwhy\s+)\b(?:not|nothing|never|without|neither|nor|avoid|skip|hate|except|excluding|dislike|(?:other|rather)\s+than|instead\s+of)\b|\bno\b(?!\s+(?:more|longer|less|shorter)\s+than)|n['’]t\b/i;
const ANYTHING_BUT_RE = /\b(?:any|every)thing\s+but\s+(?:an?\s+)?$/i;
/** Where the clause of a position starts. */
const clauseStart = (text: string, at: number) => Math.max(0, ...[...text.slice(0, at).matchAll(/[,.;:!?(]|\bbut\b/gi)].map((m) => m.index + m[0].length));
/** Words that ask for nothing beside the only condition of a clause: "something Korean, please". */
const EMPTY_RE = new RegExp(String.raw`${READ}|\b(?:something|anything|an?|the|some|one|and|or|please|tonight|i|i['’]d|we|want|would|like|to|watch|see|me|show|give|maybe|preferably|ideally|bit|too)\b`, 'gi');

interface Token {
  start: number;
  end: number;
  phrase: string;
  word: Word;
}

function tokens(text: string): Token[] {
  return [...text.matchAll(WORD_RE)].flatMap((m) => {
    const key = m[0].toLowerCase();
    const word = WORDS.get(key) ?? WORDS.get(key.replace(/[\s-]+/g, ' ')) ?? WORDS.get(key.replace(/[\s-]+/g, '-')) ?? {};
    const placed = /\b(?:in|from|of|across|to)\s+(?:the\s+)?$/i.test(text.slice(0, m.index)) && (m[0] !== 'us' || /\bthe\s+$/i.test(text.slice(0, m.index)));
    // "Jordan" is a name of a person too, and "us" is the people who ask.
    if (AMBIGUOUS.has(key) && !placed && (key === 'us' ? m[0] !== 'US' : !word.from)) return [];
    return [{ start: m.index, end: m.index + m[0].length, phrase: m[0], word }];
  });
}

const LIST_RE = /^\s*(?:,\s*)?(?:(?:or|and|nor|&)\s+(?:the\s+)?)?$|^\s*\/\s*$/i;
const CHOICE_RE = /\b(?:or|and|nor)\b|[&/]/i;
/** "French films or Italian films", "from Japan or from Korea", "a French or an Italian film": the noun, the article or the "from" is typed again. */
const LIST_AGAIN_RE = new RegExp(String.raw`^(?:(?:${GAP}${READ})*?${GAP}(?:${KIND}|${FILM})(?:\s+(?:${READ}|${FILM}))*)?\s*(?:,\s*)?(?:or|nor)\s+(?:(?:maybe|perhaps|an?|any|the|something|${FILM}|from|in)\s+)*$`, 'i');
/** The codes of a token for a condition on the country or on the language. */
const codesFor = ({ word }: Token, field: keyof Word) => word[field] ?? (field === 'language' ? undefined : (word.from ?? word.country));
/**
 * The words from `i` on that one phrase lists: "Danish or Swedish", "French, Italian or Spanish".
 * `loose`: commas alone list too. A phrase of `cuts`, which another condition reads, ends the list.
 */
function listFrom(text: string, all: readonly Token[], i: number, field: keyof Word, loose: boolean, cuts: readonly Span[]): Token[] {
  const list = [all[i]!];
  let choice = false;
  for (const next of all.slice(i + 1)) {
    const end = list.at(-1)!.end;
    const between = text.slice(end, next.start);
    if (between === '' || cuts.some(([from]) => from >= end && from <= next.start)) break;
    if (!(next.word[field] && LIST_RE.test(between)) && !(codesFor(next, field) && LIST_AGAIN_RE.test(between))) break;
    choice ||= CHOICE_RE.test(between);
    list.push(next);
  }
  return loose || choice ? list : list.slice(0, 1);
}

export interface OriginReading {
  conditions: Condition[];
  /** The words of a country or a language that set nothing, as typed. */
  unused: string[];
  /** The words of the conditions, as typed. */
  read: string[];
  /** The negated phrases, which leave the text whole. */
  negated: Span[];
}

/**
 * The country and language conditions of a text. Negated phrases are read first and taken out, so
 * "no American films" is never also "American films". `named` has its titles painted over.
 * `refusals` reads the other refused phrases of the text, given these; a country is not refused by
 * the "not" of "a not too scary Japanese thriller".
 */
export function readOrigins(named: string, refusals: (refused: readonly Span[]) => readonly Span[] = () => []): OriginReading {
  const text = withoutSubject(named);
  const conditions: Array<Condition & { at: number }> = [];
  const negated: Span[] = [];
  const used: Span[] = [];
  const isUsed = (t: Token) => used.some(([from, to]) => t.start >= from && t.end <= to);
  const take = (kind: OriginLimit['kind'], list: readonly Token[], field: keyof Word, from: number, to: number) => {
    const item = originItem(kind, list.flatMap((t) => codesFor(t, field)!));
    if (!conditions.some((c) => c.id === item.id)) conditions.push({ ...item, at: list[0]!.start });
    used.push([from, to]);
    if (kind.endsWith('_out')) negated.push([from, to]);
  };

  const all = tokens(text);
  for (const [i, first] of all.entries()) {
    if (isUsed(first)) continue;
    const before = text.slice(0, first.start);
    const spanOf = (list: Token[]) => ({ list, end: list.at(-1)!.end, after: text.slice(list.at(-1)!.end) });
    const languages = first.word.language && spanOf(listFrom(text, all, i, 'language', false, []));
    const refused = NON.exec(before) ?? NOT_A.exec(before);
    if (languages && refused && LANGUAGE_AFTER.test(languages.after)) {
      const tail = LANGUAGE_AFTER.exec(languages.after)![0].length;
      const noun = NON.test(before) ? null : NOUN_WHOLE.exec(languages.after.slice(tail));
      take('language_out', languages.list, 'language', refused.index, languages.end + tail + (noun?.[0].length ?? 0));
      continue;
    }
    const notIn = languages && NOT_IN.exec(before);
    if (notIn && (FOLLOWED.test(languages.after) || LANGUAGE_AFTER.test(languages.after))) {
      take('language_out', languages.list, 'language', notIn.index, languages.end + (LANGUAGE_AFTER.exec(languages.after)?.[0].length ?? 0));
      continue;
    }
    const notFrom = first.word.country && NOT_FROM.exec(before);
    if (notFrom) {
      const { list, end } = spanOf(listFrom(text, all, i, 'country', false, []));
      take('country_out', list, 'country', notFrom.index, end);
      continue;
    }
    if (!first.word.from || !refused) continue;
    const { list, end, after } = spanOf(listFrom(text, all, i, 'from', /\bno\s+$/i.test(before), []));
    // "Non-American action movie" still asks for an action movie.
    const noun = NOUN_WHOLE.exec(after);
    if (noun || FOLLOWED.test(after)) take('country_out', list, 'from', refused.index, end + (NON.test(before) ? 0 : (noun?.[0].length ?? 0)));
  }

  const cuts = [...negated, ...refusals(negated)];
  used.push(...cuts);
  const left = paint(text, cuts, ' ');
  /** Listed behind a refused phrase: "no horror or American films". */
  const listed = (at: number) => cuts.some(([, end]) => end <= at && /^(?:\s+(?:films?|movies?))?\s*(?:,\s*)?(?:or|nor|and|&)\s+(?:(?:an?|any|the|from|in)\s+)*$/i.test(left.slice(end, at)));
  for (const [i, first] of all.entries()) {
    if (isUsed(first)) continue;
    const before = left.slice(0, first.start);
    const clause = clauseStart(left, first.start);
    if (REFUSAL_RE.test(before.slice(clause)) || ANYTHING_BUT_RE.test(before) || listed(first.start)) continue;
    const spanOf = (field: keyof Word) => {
      const list = listFrom(left, all, i, field, true, cuts);
      return { list, end: list.at(-1)!.end, after: left.slice(list.at(-1)!.end) };
    };
    /** Nothing else stands in the clause: "British but not too slow". `head`: a joining word before the list. */
    const alone = (end: number, head: RegExp | null) => {
      const until = left.slice(end).search(/[,.;:!?)]|\bbut\b/i);
      const start = head ? before.slice(clause).replace(head, '') : before.slice(clause);
      const rest = `${start} ${until < 0 ? left.slice(end) : left.slice(end, end + until)}`.replace(LIMITS, ' ').replace(EMPTY_RE, ' ');
      return rest.trim() === '';
    };
    if (first.word.language) {
      const { list, end, after } = spanOf('language');
      if (LANGUAGE_AFTER.test(after)) {
        const tail = after.slice(LANGUAGE_AFTER.exec(after)![0].length);
        if (NOUN_AFTER.test(tail) || FOLLOWED.test(tail)) take('language_in', list, 'language', first.start, end);
        continue;
      }
      if (BARE_IN.test(before)) {
        if ((FILMS_IN.test(before) && FOLLOWED.test(after)) || alone(end, BARE_IN)) take('language_in', list, 'language', first.start, end);
        continue;
      }
    }
    if (first.word.country && BARE_FROM.test(before)) {
      const { list, end } = spanOf('country');
      if (FILMS_FROM.test(before) || alone(end, BARE_FROM)) take('country_in', list, 'country', first.start, end);
      continue;
    }
    if (!first.word.from || /[-#]$/.test(before)) continue;
    const { list, end, after } = spanOf('from');
    // "Korean War drama" is about a war.
    if (/^\s+War\b/.test(after)) continue;
    if (NOUN_AFTER.test(after) || CRIME_AFTER.test(after) || alone(end, null)) take('country_in', list, 'from', first.start, end);
  }

  const typed = tokens(named);
  const phrases = typed.filter((t) => !isUsed(t)).map((t) => t.phrase);
  return {
    conditions: conditions.sort((a, b) => a.at - b.at).map(({ at: _, ...c }) => c as Condition),
    unused: phrases.filter((p, i) => phrases.findIndex((q) => q.toLowerCase() === p.toLowerCase()) === i),
    read: typed.filter(isUsed).map((t) => t.phrase),
    negated,
  };
}

const LIMITS = new RegExp(LIMIT_RE.source, 'gi');
