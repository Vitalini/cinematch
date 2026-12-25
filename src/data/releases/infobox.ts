import type { ReleaseStatement } from '../../db/schema.ts';
import { placesOf } from './places.ts';

/**
 * One date of a source. `date` is as exact as the source: `2026-12-04`, `2026-12` or `2026`; only the first is a day.
 * `evidence` is what states the channel: the item of a Wikidata P437 or the name of the platform.
 */
export type SourceDate = Pick<ReleaseStatement, 'country' | 'placeKind' | 'channel'> & { date: string; evidence: string | null };

export interface Infobox {
  /** Whether the field `released` holds anything. */
  hasRelease: boolean;
  dates: SourceDate[];
  /** What was not read as a date, for the log. */
  unread: string[];
  /** The sum of money in the field `gross`, or null. */
  gross: string | null;
  runtimeMin: number | null;
}

interface Template {
  name: string;
  /** The parts between the pipes, without the name. */
  parts: string[];
  start: number;
  end: number;
}

/** The template that starts at `start`, or null when it is not closed. A pipe inside a link or an inner template splits nothing. */
function templateAt(text: string, start: number): Template | null {
  const open: string[] = [];
  const parts: string[] = [];
  let from = start + 2;
  for (let i = start; i < text.length; i++) {
    const two = text.slice(i, i + 2);
    if (two === '{{' || two === '[[') {
      open.push(two);
      i++;
    } else if (two === '}}') {
      // A link that is not closed ends with the template around it.
      while (open.at(-1) === '[[') open.pop();
      open.pop();
      if (open.length === 0) {
        parts.push(text.slice(from, i));
        return { name: parts[0]!.replace(/[\s_]+/g, ' ').trim().toLowerCase(), parts: parts.slice(1), start, end: i + 2 };
      }
      i++;
    } else if (two === ']]') {
      if (open.at(-1) === '[[') open.pop();
      i++;
    } else if (text[i] === '|' && open.length === 1) {
      parts.push(text.slice(from, i));
      from = i + 1;
    }
  }
  return null;
}

/** `text` with every outer template replaced. A template that is not closed stays as it is. */
function replaceTemplates(text: string, replace: (t: Template) => string): string {
  let out = '';
  let at = 0;
  for (let start = text.indexOf('{{'); start >= 0; start = text.indexOf('{{', at)) {
    const template = templateAt(text, start);
    if (!template) break;
    out += text.slice(at, start) + replace(template);
    at = template.end;
  }
  return out + text.slice(at);
}

/** Template parameters as MediaWiki numbers them: `4=Poland` sets slot 4, a part without a name takes the next slot. */
function parameters(parts: readonly string[]): { slots: string[]; named: Map<string, string> } {
  const slots: string[] = [];
  const named = new Map<string, string>();
  let next = 0;
  for (const part of parts) {
    const equals = part.indexOf('=');
    const name = part.slice(0, Math.max(equals, 0)).trim();
    if (!/^[\w -]+$/.test(name)) slots[next++] = part.trim();
    else {
      const value = part.slice(equals + 1).trim();
      if (/^[1-9]\d?$/.test(name)) slots[Number(name) - 1] = value;
      else named.set(name.toLowerCase(), value);
    }
  }
  return { slots: Array.from(slots, (s) => s ?? ''), named };
}

const withoutNotes = (text: string) =>
  text
    .replace(/<!--[\s\S]*?(-->|$)/g, '')
    .replace(/<ref\b[^<>]*\/>/gi, '')
    .replace(/<ref\b[^<>]*>[\s\S]*?<\/ref\s*>/gi, '');

const NOTE_TEMPLATE = /^(efn|refn|sfn|r|rp|cn|citation needed|cite .*|end ?plain ?list)$/;
const WRAPPER = /^(plain ?list|unbulleted list|ubl|ublist|flat ?list|hlist|nowrap|nobr|small|smaller|flag|flagcountry)$/;
/** Stands for a template that is not known. It is no date and no place, so what holds it is not read. */
const UNKNOWN = '\uFFFC';
/** Lists inside lists that are read; a real field has two or three. */
const MAX_DEPTH = 20;

/** Wikitext as plain text: links by their label, lists by their items. */
function plain(text: string, template: (t: Template) => string | null = () => null): string {
  const visit = (t: Template, depth = 0): string => {
    const own = template(t);
    if (own !== null) return own;
    if (t.name === 'nbsp' || t.name === 'space') return ' ';
    if (NOTE_TEMPLATE.test(t.name)) return '';
    return WRAPPER.test(t.name) && depth < MAX_DEPTH ? parameters(t.parts).slots.map((s) => replaceTemplates(s, (inner) => visit(inner, depth + 1))).join('\n') : UNKNOWN;
  };
  return replaceTemplates(text, (t) => visit(t))
    .replace(/\[\[(?:[^[\]|]*\|)?([^[\]|]*)\]\]/g, '$1')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[a-z][^<>]*>/gi, '')
    .replace(/'{2,}/g, '')
    .replace(/&nbsp;|\u00a0/g, ' ')
    .trim();
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function monthNumber(text: string): number | null {
  if (/^\d{1,2}$/.test(text)) return Number(text);
  const at = MONTHS.findIndex((m) => m.toLowerCase() === text.toLowerCase());
  return at < 0 ? null : at + 1;
}

/** The date of a year, a month and a day as the source writes them, less exact without the last ones; null when it is no date. */
function dateOf(year: string, month: string, day: string): string | null {
  if (!/^\d{4}$/.test(year)) return null;
  if (month === '') return day === '' ? year : null;
  const m = monthNumber(month);
  if (m === null || m < 1 || m > 12) return null;
  const yearMonth = `${year}-${String(m).padStart(2, '0')}`;
  if (day === '') return yearMonth;
  if (!/^\d{1,2}$/.test(day)) return null;
  const date = `${yearMonth}-${day.padStart(2, '0')}`;
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date) ? date : null;
}

function placed(date: string, text: string): SourceDate[] {
  const none = { date, country: null, channel: null, evidence: null };
  if (text === '') return [{ ...none, placeKind: 'none' }];
  return placesOf(text).map((place) => {
    if (place.kind === 'country') return { ...none, placeKind: 'country', country: place.country };
    return place.kind === 'platform' ? { ...none, placeKind: 'platform', channel: 'streaming', evidence: text } : { ...none, placeKind: place.kind };
  });
}

/** The dates of `{{Film date}}`: groups of year, month, day and place. One bad group refuses all, because the groups after it can be shifted. */
function filmDates(slots: readonly string[]): SourceDate[] | null {
  const out: SourceDate[] = [];
  for (let i = 0; i < slots.length; i += 4) {
    const [year = '', month = '', day = '', place = ''] = slots.slice(i, i + 4).map((s) => plain(s));
    if (year + month + day + place === '') continue;
    const date = dateOf(year, month, day);
    if (!date) return null;
    out.push(...placed(date, place));
  }
  return out;
}

const MONTH = `(?:${MONTHS.join('|')})`;
/** "4 December 2026", "December 4, 2026", "December 2026" or "2026", with a place in brackets after it. */
const PLAIN_DATE = new RegExp(`(?<![\\w/.–-])(?:(\\d{1,2}) (${MONTH}),? (\\d{4})|(${MONTH}) (\\d{1,2}), (\\d{4})|(${MONTH}) (\\d{4})|(\\d{4}))(?![\\w/–-])(?:\\s*\\(([^()]*)\\))?`, 'gi');

/** The dates of plain text, or null when any word or number of it is left over: its meaning is then not certain. */
function plainDates(text: string): SourceDate[] | null {
  const out: SourceDate[] = [];
  let bad = false;
  const rest = text.replace(PLAIN_DATE, (_, d1?: string, m1?: string, y1?: string, m2?: string, d2?: string, y2?: string, m3?: string, y3?: string, y4?: string, place?: string) => {
    const date = dateOf((y1 ?? y2 ?? y3 ?? y4)!, m1 ?? m2 ?? m3 ?? '', d1 ?? d2 ?? '');
    if (date) out.push(...placed(date, place?.trim() ?? ''));
    else bad = true;
    return ' ';
  });
  return bad || /[^\s*,;•·]/.test(rest) ? null : out;
}

const FILM_DATE = /^film ?(release )?date$/;
const START_DATE = /^(start|release) date( and age)?$/;

function releaseDates(field: string): Pick<Infobox, 'dates' | 'unread'> {
  const dates: SourceDate[] = [];
  const unread: string[] = [];
  const text = plain(field, ({ name, parts }) => {
    const { slots } = parameters(parts);
    if (START_DATE.test(name) || (FILM_DATE.test(name) && slots.slice(3).every((s) => s === ''))) {
      // As text, so that a place in brackets after the template is read with it.
      const [year = '', month = '', day = ''] = slots.map((s) => plain(s));
      const date = dateOf(year, month, day);
      if (!date) return UNKNOWN;
      const [y, m, d] = date.split('-');
      return `\n${[d && Number(d), m && MONTHS[Number(m) - 1], y].filter(Boolean).join(' ')}`;
    }
    if (!FILM_DATE.test(name)) return null;
    const found = filmDates(slots);
    if (!found) return UNKNOWN;
    dates.push(...found);
    return '\n';
  });
  const rest = plainDates(text);
  if (rest) dates.push(...rest);
  if (!rest || dates.length === 0) unread.push(field.replace(/\s+/g, ' ').trim().slice(0, 200));
  return { dates, unread };
}

const CURRENCY = String.raw`(?:\p{Sc}|\b(?:USD|EUR|GBP|INR|JPY|CNY|KRW|RMB|Rs\.?)(?![a-z]))`;
const NUMBER = String.raw`\d[\d,]*(?:\.\d+)?`;
const MONEY = new RegExp(`${CURRENCY}\\s*(${NUMBER})|(${NUMBER})\\s*(?:(?:thousand|million|billion|lakh|crore)\\s*)?${CURRENCY}(?!\\s*\\d)`, 'giu');
/** Templates that write a sum, with the sign that they show. */
const MONEY_TEMPLATES: Readonly<Record<string, string>> = { inrconvert: '₹', 'inr convert': '₹', inr: '₹', 'indian rupee': '₹', us$: '$', usd: '$', gbp: '£', eur: '€', euro: '€', jpy: '¥', cny: '¥', krw: '₩' };

/** The money of the field `gross` as plain text, or null when it names no sum above zero. */
function grossOf(field: string): string | null {
  const text = plain(field, (t) => (t.name in MONEY_TEMPLATES ? MONEY_TEMPLATES[t.name] + parameters(t.parts).slots.slice(0, 2).join(' ') : null)).slice(0, 1000);
  const sums = [...text.matchAll(MONEY)].map((m) => Number((m[1] ?? m[2])!.replaceAll(',', '')));
  return sums.some((n) => n > 0) ? text.replaceAll(UNKNOWN, '').replace(/\s+/g, ' ').trim().slice(0, 100) : null;
}

function runtimeOf(field: string): number | null {
  const m = /(?:(?<![\d.,–-])(\d)\s*(?:hours?|hrs?|h)\b[\s,]*(?:and\s+)?)?(?<![\d.,–-])(\d{1,3})\s*min/i.exec(plain(field));
  const minutes = m ? Number(m[1] ?? 0) * 60 + Number(m[2]) : 0;
  return minutes > 0 ? minutes : null;
}

/** The film infobox of an article's first section; null when it has none. It never throws. */
export function parseInfobox(wikitext: string): Infobox | null {
  const text = withoutNotes(wikitext);
  const start = text.search(/\{\{\s*infobox[ _](film|movie)\s*[|}]/i);
  if (start < 0) return null;
  const template = templateAt(text, start);
  if (!template) return { hasRelease: true, dates: [], unread: ['the infobox is not closed'], gross: null, runtimeMin: null };
  const { named } = parameters(template.parts);
  const released = named.get('released') ?? '';
  return {
    hasRelease: released !== '',
    ...(released === '' ? { dates: [], unread: [] } : releaseDates(released)),
    gross: grossOf(named.get('gross') ?? ''),
    runtimeMin: runtimeOf(named.get('runtime') ?? ''),
  };
}
