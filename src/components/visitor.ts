import type { Axes } from '../engine/types.ts';
import { t } from '../i18n/index.ts';
import type { AboutYou } from '../server/about-answers.ts';

/**
 * What the Tonight page shows under its lead before the profile summary arrives: the first-visit
 * line, the "tuned by" line, or nothing. The choice is made from the last summary this browser
 * saw, by a head script before the first paint, so neither block jumps in after load.
 */
export type Visitor = 'new' | 'tuned' | 'none';

export const SUMMARY_KEY = 'cinematch.summary';
export const DISMISS_KEY = 'cinematch.first-run-dismissed';
/**
 * Set once the About you step was answered in this browser: saved or skipped. It never holds an
 * answer. The key is the one the earlier year step set, so a browser that answered that step is
 * not asked again.
 */
export const ABOUT_ASKED_KEY = 'cinematch.ageAsked';

export interface Summary {
  marked: number;
  tasteFilms: number;
  /** The average mood of the loved films, from five on. This page only: the browser never stores it. */
  lovedAxes?: Axes;
}

/** The block for a stored summary ("<marked>,<tasteFilms>", or null on a first visit). */
export function visitorOf(stored: string | null, dismissed: boolean): Visitor {
  const [marked, tasteFilms] = (stored ?? '0,0').split(',').map(Number);
  if (marked === 0 && !dismissed) return 'new';
  return (tasteFilms ?? 0) > 0 ? 'tuned' : 'none';
}

/** The "tuned by" text with `#` in place of the count, built from the dictionary. */
const NOTE_ONE = t.tonight.tasteNote(1);
const NOTE_MANY = t.tonight.tasteNote(1e9).replace('1000000000', '#');

/**
 * Runs in <head>: sets `data-visitor` on <html>, which the CSS in screens.css reads, and keeps the
 * count for the "tuned by" text, which the script after that text writes in before the first paint.
 */
export const VISITOR_SCRIPT = `try{var s=localStorage.getItem('${SUMMARY_KEY}'),d=localStorage.getItem('${DISMISS_KEY}')==='1';document.documentElement.dataset.visitor=(${visitorOf.toString()})(s,d);document.documentElement.dataset.tasteFilms=(s||'0,0').split(',')[1]}catch(e){}`;

/** Fills the "tuned by" text from the count the head script kept; placed right after that text. */
export const TASTE_NOTE_SCRIPT = `try{var n=document.documentElement.dataset.tasteFilms,e=document.currentScript.previousElementSibling;if(n&&n!=='0')e.textContent=n==='1'?${JSON.stringify(NOTE_ONE)}:${JSON.stringify(NOTE_MANY)}.replace('#',n)}catch(e){}`;

/** localStorage throws in some private modes: a failed read counts as nothing stored, a failed write is dropped. */
export function readKey(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeKey(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

export function removeKey(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {}
}

/** A new value each time a page of this browser asks to delete the profile. */
const DELETION_KEY = 'cinematch.deletion';
export const lastDeletion = (): string | null => readKey(DELETION_KEY);
/** Marks a deletion that is about to be asked for. Call the answer when the server refused it: the mark before it comes back. */
export function noteDeletion(): () => void {
  const before = lastDeletion();
  const mine = Math.random().toString(36).slice(2);
  writeKey(DELETION_KEY, mine);
  return () => {
    if (lastDeletion() !== mine) return;
    if (before === null) removeKey(DELETION_KEY);
    else writeKey(DELETION_KEY, before);
  };
}

/** Keeps the summary for the next visit and switches the block on this page. */
export function rememberSummary(s: Summary): void {
  const stored = `${s.marked},${s.tasteFilms}`;
  writeKey(SUMMARY_KEY, stored);
  showVisitor(visitorOf(stored, isDismissed()));
}

export const isDismissed = (): boolean => readKey(DISMISS_KEY) === '1';

export function dismissFirstRun(): void {
  writeKey(DISMISS_KEY, '1');
  showVisitor(visitorOf(storedSummary(), true));
}

/** The summary this browser saw last, as stored: the head script decided from this value. */
export const storedSummary = (): string | null => readKey(SUMMARY_KEY);

export function parseSummary(stored: string | null): Summary | null {
  const [marked, tasteFilms] = (stored ?? '').split(',').map(Number);
  return stored && Number.isFinite(marked) && Number.isFinite(tasteFilms) ? { marked: marked!, tasteFilms: tasteFilms! } : null;
}

const showVisitor = (v: Visitor) => {
  document.documentElement.dataset.visitor = v;
};

/** The About you step shows for a profile with no answers and no year, until this browser answers it. */
export const showAboutStep = (profile: { birthYear: number | null; about: AboutYou | null }, asked: boolean) => profile.birthYear == null && profile.about == null && !asked;

export const aboutAsked = (): boolean => readKey(ABOUT_ASKED_KEY) === '1';

export const markAboutAsked = (): void => writeKey(ABOUT_ASKED_KEY, '1');

/** After a profile reset the fresh profile is asked again. */
export const forgetAboutAsked = (): void => removeKey(ABOUT_ASKED_KEY);
