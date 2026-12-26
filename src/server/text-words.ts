import type { Axes, Company } from '../engine/types.ts';
import type { AppliedWord } from './parse-text.ts';
import type { GenreTheme } from './theme-ids.ts';

/** The word lists of the text grammar, shared by the parser (`parse-text.ts`) and the hard conditions (`conditions.ts`). */

export const SHORT_RE = /\bshort\b/i;

/** Asking for lesser-known films swaps the popularity and novelty weights. "Less obscure" asks for the contrary. */
export const LESSER_KNOWN_RE = /(?<!\bless\s+)\b(?:less(?:er)?[- ](?:widely[- ])?known|little[- ]known|hidden gems?|obscure|underrated|under the radar)\b/i;

/** Words that name who watches. "With kids" has rules of its own (`kids-words.ts`). */
export const COMPANY_RULES: Array<[Company, RegExp]> = [
  ['couple', /\b(?:for two|for the two of us|date(?: night)?|couple|with my (?:partner|girlfriend|boyfriend|wife|husband))\b/i],
  ['solo', /\b(?:alone|by myself|on my own|solo)\b/i],
];

/** Words that refuse what follows: "no films from 2025", "I don't want new movies", "anything but new films". Not "why not a new comedy". */
export const REFUSED = String.raw`(?:(?<!\bwhy\s+)\bnot|\b(?:no|nothing|without|never|neither|nor|avoid|skip|hate|dislike|except(?:\s+for)?|excluding|(?:any|every)thing\s+but|(?:other|rather)\s+than|instead\s+of|(?:do\s+not|don['’]?t)\s+(?:want|like|need|show(?:\s+me)?)))(?:\s+(?:an?|any|anything|the|more|into|really|particularly|especially|too|very|so|overly|to\s+(?:see|watch)))*`;

/** Words in free text that name a genre bucket: a topic, not a mood. */
export const TEXT_GENRES: Array<[RegExp, string]> = [
  [/\bhorror\b/i, 'horror'],
  [/\bwar\b|\bsoldiers?\b/i, 'war'],
  [/\bsports?\b/i, 'sport'],
  [/\bmusic(?:al)?s?\b/i, 'music'],
  [/\bdocumentar(y|ies)\b/i, 'documentary'],
  [/\bheist\b|\bcrime\b|\bgangsters?\b/i, 'crime'],
  [/\bcourtroom\b|\btrial\b|\bdramas?\b/i, 'drama'],
  [/\bspace\b|\bsci[- ]?fi\b|\bscience fiction\b/i, 'science_fiction'],
  [/\bfunny\b|\bcomed(y|ies)\b/i, 'comedy'],
  [/\broman(ces?|tic)\b/i, 'romance'],
  [/\bthrillers?\b/i, 'thriller'],
  [/\badventures?\b|\broad trip\b/i, 'adventure'],
  [/\bmyster(y|ies)\b/i, 'mystery'],
  [/\bwesterns?\b/i, 'western'],
  [/\bfantasy\b/i, 'fantasy'],
];

/** Genre themes the text can name that `TEXT_GENRES` leaves out, so they never become a genre filter. */
export const NAMED_ONLY: Array<[RegExp, GenreTheme]> = [
  [/\baction\b/i, 'action'],
  [/\banimat(?:ed|ion)\b|\bcartoons?\b|\banime\b/i, 'animation'],
];

export const DECADE_WORDS: Record<string, number> = { thirties: 1930, forties: 1940, fifties: 1950, sixties: 1960, seventies: 1970, eighties: 1980, nineties: 1990 };
/**
 * A decade: "1970s" (1920s to 2020s), "'70s" ('20s to '90s), "70s" (30s to 90s, 00s, 10s) or
 * "seventies". After "her", "his", "my" and the like it is an age ("a woman in her 30s"), not a decade.
 */
export const ERA_RE = /(?<!\b(?:her|his|my|their|your|our)\s+)(?<![\w'’])(?:(19[2-9]0|20[0-2]0)s|['’]([2-9]0)s|['’]?(00|10|[3-9]0)s|(thirties|forties|fifties|sixties|seventies|eighties|nineties))\b/i;

const LOW = 0;
const HIGH = 1;
/**
 * Common words for how a film feels, mapped onto the axes, and the rule word some of them apply.
 * Mapping terms through the embedding read "gritty war" as fast and "a clever twist" as fast and
 * easy, so the axes come from these words only. Without a seed, "lighter", "darker" and "faster"
 * read as "light", "dark" and "fast" (with a seed they are its modifiers and leave the text).
 */
export const AXIS_WORDS: Array<[RegExp, Partial<Axes>, AppliedWord?]> = [
  [/\b(?:gritty|grim|bleak|brutal|dark|darker|grimy|sinister|disturbing|depressing|violent)\b/i, { tone: HIGH }],
  [/\b(?:sad|heartbreaking|tragic|tear-?jerker|melancholy|melancholic|weepy)\b/i, { tone: 0.75, intensity: HIGH }],
  [/\b(?:light|lighter|light-?hearted|upbeat|cheerful|happy|sunny|silly|goofy|wholesome|uplifting)\b/i, { tone: LOW }],
  [/\bslow(?!-burn)\b/i, { pace: LOW }, 'slow'],
  [/\b(?:quiet|contemplative|meditative|unhurried)\b/i, { pace: LOW }],
  [/\bslow-burn\b/i, { pace: 0.25 }, 'slow'],
  [/\bfast[- ]paced\b/i, { pace: HIGH }, 'fast'],
  [/\b(?:fast(?![- ]paced)|faster|action-packed|frantic|energetic|non-?stop|high-octane)\b/i, { pace: HIGH }],
  [/\b(?:intense|harrowing|gripping|heavy|devastating|draining)\b/i, { intensity: HIGH }],
  [/\btired\b|\b(?:relaxing|chill|easy|low-?key|breezy|lazy|undemanding|mindless)\b/i, { intensity: LOW, complexity: LOW }],
  [/\bmakes? (?:me|you|us) think\b|\b(?:thought-?provoking|cerebral|complex|clever|twist(?:s|y)?|mind-?bending|puzzling|philosophical|smart)\b/i, { complexity: HIGH }],
  [/\b(?:simple|straightforward|predictable|easy to follow)\b/i, { complexity: LOW }],
];

/** "romcom", "rom-com", "romantic comedy" and their plurals: not wanting one leaves romance out and comedy in. */
export const ROMCOM = String.raw`(?:rom[- ]?coms?|romantic\s+comed(?:y|ies))\b`;

/** Words that ask for a mood. A text needs one of them, a feel word or a genre of the mood to keep a nearest mood. */
export const MOOD_CUE_RE =
  /\b(?:cozy|cosy|laugh|adrenaline|edge|scary|scare|think|cry|dark|gritty|epic|calm|beautiful|fun|warm|heartwarming|sweet|gentle|tense|suspenseful|exciting|thrilling|creepy|spooky|moving|touching|emotional|inspiring|feel[- ]good)\b/i;

export const NEW_WORDS = String.raw`\b(?:(?:brand[- ])?new|(?:most\s+)?recent|latest)\b`;

export type Span = readonly [start: number, end: number];
/** The text with each span painted over, so every other position stays where it was. */
export const paint = (text: string, spans: readonly Span[], ch: string) => spans.reduce((t, [from, to]) => t.slice(0, from) + ch.repeat(to - from) + t.slice(to), text);
/** Stands for a protected word: it is no word, no space and no end of a clause. */
export const PROTECTED = '#';

export const NUMBERS: Readonly<Record<string, number>> = { an: 1, a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 };
/** A typed number: "90", "1.5", "two", "a hundred". */
export const COUNT = String.raw`(?:\d+(?:[.,]\d+)?|(?:a\s+|one\s+)?hundred|${Object.keys(NUMBERS).join('|')})`;
/** Between a number and its unit: "90min", but never the "a" and "m" of "I am". */
export const TO_UNIT = String.raw`(?:(?<=\d)[\s-]*|[\s-]+)`;
const LENGTH = String.raw`${COUNT}${TO_UNIT}(?:minutes?|mins?|hours?|hrs?|h)\b`;
/** The words after "about" name what the film is about, up to the end of the clause. "How about a comedy" and "about 2 hours" name no subject. */
const SUBJECT_RE = new RegExp(String.raw`(?<!\b(?:how|what)\s+)\babout\s+(?!${LENGTH})(?:(?!\bbut\b)[^,.;!?])+`, 'gi');
export const withoutSubject = (text: string) => paint(text, [...text.matchAll(SUBJECT_RE)].map((m) => [m.index, m.index + m[0].length]), PROTECTED);
