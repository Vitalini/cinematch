import { t } from '../i18n/index.ts';

/**
 * What the Tonight page shows under its lead before the profile summary arrives: the first-visit
 * banner, the "tuned by" line, or nothing. The choice is made from the last summary this browser
 * saw, by a head script before the first paint, so neither block jumps in after load.
 */
export type Visitor = 'new' | 'tuned' | 'none';

export const SUMMARY_KEY = 'cinematch.summary';
export const DISMISS_KEY = 'cinematch.first-run-dismissed';
/** Set once the year step was answered in this browser: saved or skipped. It never holds the year. */
export const AGE_ASKED_KEY = 'cinematch.ageAsked';

export interface Summary {
  marked: number;
  tasteFilms: number;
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

/** Keeps the summary for the next visit and switches the block on this page. */
export function rememberSummary(s: Summary): void {
  const stored = `${s.marked},${s.tasteFilms}`;
  try {
    localStorage.setItem(SUMMARY_KEY, stored);
  } catch {
    // Private mode: the next visit decides from no summary, as a first visit does.
  }
  showVisitor(visitorOf(stored, isDismissed()));
}

export function isDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissFirstRun(): void {
  try {
    localStorage.setItem(DISMISS_KEY, '1');
  } catch {
    // Private mode: the banner comes back next visit.
  }
  showVisitor(visitorOf(storedSummary(), true));
}

/** The summary this browser saw last, as stored: the head script decided from this value. */
export function storedSummary(): string | null {
  try {
    return localStorage.getItem(SUMMARY_KEY);
  } catch {
    return null;
  }
}

export function parseSummary(stored: string | null): Summary | null {
  const [marked, tasteFilms] = (stored ?? '').split(',').map(Number);
  return stored && Number.isFinite(marked) && Number.isFinite(tasteFilms) ? { marked: marked!, tasteFilms: tasteFilms! } : null;
}

const showVisitor = (v: Visitor) => {
  document.documentElement.dataset.visitor = v;
};

/** The year step shows while the profile has no year and this browser has not answered it. */
export const showAgeStep = (year: number | null, asked: boolean) => year == null && !asked;

export function ageAsked(): boolean {
  try {
    return localStorage.getItem(AGE_ASKED_KEY) === '1';
  } catch {
    return false;
  }
}

export function markAgeAsked(): void {
  try {
    localStorage.setItem(AGE_ASKED_KEY, '1');
  } catch {
    // Private mode: the step comes back next visit.
  }
}

/** After a profile reset the fresh profile is asked again. */
export function forgetAgeAsked(): void {
  try {
    localStorage.removeItem(AGE_ASKED_KEY);
  } catch {
    // Private mode: nothing was kept.
  }
}
