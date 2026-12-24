import { AXES, normalisePoint, type Axis } from '../engine/moods.ts';
import type { Axes, ReasonFact } from '../engine/types.ts';
import { axisLevel, axisPhrase, capitalised, joinWords, t, type AxisLevel } from '../i18n/index.ts';
import type { FilmView } from './films.ts';
import { metAxes, PRIVATE_FACTS, renderReason, type ReasonContext } from './reason-templates.ts';

/** One pick of a page: what the card shows about the film, and the engine's reason facts. */
export interface CardPick {
  film: Pick<FilmView, 'id' | 'title' | 'year' | 'runtimeMin' | 'primaryGenre' | 'look'>;
  facts: readonly ReasonFact[];
}

export interface CardContext extends ReasonContext {
  /** The film the request compares with. */
  seed?: Pick<FilmView, 'year' | 'runtimeMin'>;
}

/** The place of a film title inside a line, in UTF-16 units as `String.slice` counts them. */
export interface TitleMark {
  start: number;
  length: number;
}

/** The line on a card. */
export interface CardLine {
  why: string;
  /** What the line leads with, as a short code: no two cards of a page share one. */
  key: string;
  title?: TitleMark;
  /** Carries a fact from what the viewer told about themselves. */
  private: boolean;
  /** What a reworded line must still say: the film title or both feel words. Empty when the line is not reworded. */
  lead: string[];
}

/** A card that stays on the page, and the key of its line. */
export interface TakenLine {
  filmId: string;
  key: string;
}

const AXIS_LEVEL = `(?:${AXES.join('|')})-(?:low|mid|high)`;
/**
 * Every key a line can have: a film id (loved, seed or the film itself), a pair of feel words, a
 * kind of "About you" answer, or a genre with a length (0 when unknown).
 */
export const KEY_RE = new RegExp(`^(?:(?:loved|seed|title):Q\\d{1,15}|feel:${AXIS_LEVEL}\\+${AXIS_LEVEL}|about:(?:${[...PRIVATE_FACTS].join('|')})|(?:plain|year):[a-z_]{1,40}:\\d{1,5})$`);

/** True for a line with no loved film, no word of the request, no answer and no feel word. */
export const isWeakKey = (key: string) => /^(?:plain|year|title):/.test(key);

/** The first four words of a line, without case and punctuation: two cards of a page never share them. */
export const opening = (line: string) => (line.toLowerCase().match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? []).slice(0, 4).join(' ');

type Text = Pick<CardLine, 'why' | 'title'>;
/** A line a card may take: its forms say the same, and the first one with a free opening is used. */
interface Candidate extends Pick<CardLine, 'key' | 'private' | 'lead'> {
  forms: Text[];
}
const candidate = (key: string, forms: Text[], more: Partial<Candidate> = {}): Candidate => ({ key, forms, private: false, lead: [], ...more });

/** A line with a film title, and the place the template puts it. */
const titled = (template: (title: string) => string, title: string): Text => ({ why: template(title), title: { start: template('\0').indexOf('\0'), length: title.length } });

type FeelWord = readonly [Axis, AxisLevel];
const feelKey = (pair: readonly FeelWord[]) => `feel:${pair.map((w) => w.join('-')).join('+')}`;
const sentence = (words: readonly string[]) => capitalised(joinWords(words));
/** "Light tone and slow pace.", then the same pair the other way round. */
const feelForms = (pair: readonly FeelWord[]): Text[] => [pair, [...pair].reverse()].map((p) => ({ why: t.reasons.feel(sentence(p.map(([a, l]) => axisPhrase(a, l)))) }));
/** "Light and slow, as you asked.", then the same pair the other way round. */
const askedForms = (pair: readonly FeelWord[]): Text[] => [pair, [...pair].reverse()].map((p) => ({ why: t.reasons.asked(sentence(p.map(([a, l]) => t.axes[a][l]))) }));
const leadWords = (pair: readonly FeelWord[]) => pair.map(([a, l]) => t.axes[a][l]);

/** Every pair of the four feel words, the pair farthest from the middle first: first by its weaker word, then by both. */
function feelPairs(axes: Axes): FeelWord[][] {
  const far = (a: Axis) => Math.abs(axes[a] - 0.5);
  return AXES.flatMap((a, i) => AXES.slice(i + 1).map((b) => [a, b] as const))
    .sort((p, q) => Math.min(far(q[0]), far(q[1])) - Math.min(far(p[0]), far(p[1])) || far(q[0]) + far(q[1]) - far(p[0]) - far(p[1]))
    .map((pair) => pair.map((a) => [a, axisLevel(axes[a])] as const));
}

/** What truly sets the film apart from the seed: later years and fewer minutes, each only when both films have the number. */
function seedDifferences(film: CardPick['film'], seed: CardContext['seed']): string[] {
  const years = film.year != null && seed?.year != null ? film.year - seed.year : 0;
  const minutes = film.runtimeMin != null && seed?.runtimeMin != null ? seed.runtimeMin - film.runtimeMin : 0;
  return [...(years > 0 ? [t.reasons.yearsNewer(years)] : []), ...(minutes > 0 ? [t.reasons.minutesShorter(minutes)] : [])];
}

/** The lines a card may lead with, the strongest first; the last one belongs to this film alone. */
function candidates({ film, facts }: CardPick, ctx: CardContext): Candidate[] {
  const r = t.reasons;
  const out: Candidate[] = [];
  for (const f of facts) {
    if (f.kind !== 'similar_to_liked') continue;
    for (const id of f.filmIds) out.push(candidate(`loved:${id}`, [titled(r.similarToLiked, ctx.title(id))], { lead: [ctx.title(id)] }));
  }
  for (const f of facts) {
    if (f.kind !== 'similar_to_seed') continue;
    const apart = joinWords(seedDifferences(film, ctx.seed));
    const title = ctx.title(f.filmId);
    out.push(candidate(`seed:${f.filmId}`, [titled(apart ? (x) => r.similarToSeedApart(x, apart) : r.similarToSeed, title)], { lead: [title] }));
  }
  const axes = film.look && normalisePoint(film.look);
  const pairs = axes ? feelPairs(axes) : [];
  // A kids fill pick fits a close mood, not the one asked for, so it never says "as you asked".
  if (axes && !facts.some((f) => f.kind === 'close_mood')) {
    const met = metAxes(axes, ctx.asked).slice(0, 2);
    const pair = met.length === 2 && pairs.find((p) => p.every(([a]) => met.includes(a)));
    if (pair) out.push(candidate(feelKey(pair), askedForms(pair), { lead: leadWords(pair) }));
  }
  for (const f of facts) if (PRIVATE_FACTS.has(f.kind)) out.push(candidate(`about:${f.kind}`, [{ why: renderReason(f, ctx)! }], { private: true }));
  for (const pair of pairs) out.push(candidate(feelKey(pair), feelForms(pair), { lead: leadWords(pair) }));

  const noun = (film.primaryGenre && t.genreNouns[film.primaryGenre]) || r.film;
  const code = `${film.primaryGenre ?? 'film'}:${film.runtimeMin ?? 0}`;
  out.push(candidate(`plain:${code}`, [{ why: r.plain(noun, film.runtimeMin, film.year) }]));
  if (film.year != null) out.push(candidate(`year:${code}`, [{ why: r.plainFromYear(noun, film.runtimeMin, film.year) }]));
  out.push(candidate(`title:${film.id}`, [titled((x) => r.plainTitled(x, noun), film.title)]));
  return out;
}

/** The lines a card that stays may show under its key, so a new card does not open like it. */
function linesOfKey(key: string, ctx: ReasonContext): string[] {
  const [kind, value] = key.split(':') as [string, string];
  if (kind === 'loved') return [t.reasons.similarToLiked(ctx.title(value))];
  if (kind !== 'feel') return [];
  const pair = value.split('+').map((w) => w.split('-') as unknown as FeelWord);
  return [...feelForms(pair), ...askedForms(pair)].map((f) => f.why);
}

/**
 * The reason line of each pick on a page, chosen after the ranking and in rank order. A key leads
 * one card at most, and no two lines share their first four words. The cards that stay on the page
 * (`taken`) hold their keys: a new card takes none of them, and a card that stays keeps its own.
 */
export function cardLines(page: readonly CardPick[], ctx: CardContext, taken: readonly TakenLine[] = []): CardLine[] {
  const own = new Map(taken.map((l) => [l.filmId, l.key]));
  const keys = new Set(own.values());
  const openings = new Set(taken.flatMap((l) => linesOfKey(l.key, ctx).map(opening)));
  return page.map((pick) => {
    const all = candidates(pick, ctx);
    const free = all.filter((c) => !keys.has(c.key)).flatMap((c) => c.forms.filter((f) => !openings.has(opening(f.why))).slice(0, 1).map((form) => ({ c, form })));
    const kept = all.find((c) => c.key === own.get(pick.film.id));
    const last = all.at(-1)!;
    const { c, form } = kept ? { c: kept, form: kept.forms[0]! } : (free[0] ?? { c: last, form: last.forms[0]! });
    keys.add(c.key);
    openings.add(opening(form.why));
    return { ...form, key: c.key, private: c.private, lead: c.lead };
  });
}
