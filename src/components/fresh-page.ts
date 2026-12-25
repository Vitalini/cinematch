/**
 * One rule keeps a page from showing what another year of birth or another profile brought: such a
 * change ends with a full page load, in the tab that made it and in every other tab of this browser.
 * A mark in the storage tells the tabs. `PwaRegister` in the root layout brings this module to every page.
 */
import { readKey, removeKey, writeKey } from './visitor.ts';

const MARK = 'cinematch.request-forgotten';
const NOTE = 'cinematch.after-load';
/** The longest a page waits for the saves on their way before it loads again. */
export const SAVE_LIMIT_MS = 10_000;

/** The mark when this page loaded; null when the storage is blocked. */
let pageMark: string | null = null;
let note: string | null = null;
let notePath = '';
/** This page already ends: a write of another tab must not load it at another address or before its time. */
let ending = false;

/** Whether the year or the profile has changed since this page loaded. */
export const pageHasEnded = (): boolean => readKey(MARK) !== pageMark;
/** Whether this page may still use what it kept: without a mark nobody could tell it of a change. */
export const pageIsCurrent = (): boolean => pageMark !== null && !pageHasEnded();

/** Ends this page and those of the other tabs. They load again by themselves; this one calls `loadAfresh`. */
export function endPages(): void {
  ending = true;
  removeKey(MARK);
  writeKey(MARK, Math.random().toString(36).slice(2));
}

const saves = new Set<Promise<unknown>>();
/** Notes a save that a page load must not cut off. */
export function onItsWay<T>(save: Promise<T>): Promise<T> {
  const done = () => void saves.delete(save);
  saves.add(save);
  save.then(done, done);
  return save;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
async function savesSettled(): Promise<void> {
  do {
    await Promise.allSettled(saves);
    // The next save of a queue starts only now.
    await wait(0);
  } while (saves.size > 0);
}

/**
 * Loads the page in full, at `to` or where it is, once the saves on their way are done. The page then
 * finds `message` with `takeNote`. It never settles, so the caller stays as it is until the load.
 */
export async function loadAfresh(to?: string, message?: string): Promise<never> {
  await Promise.race([savesSettled(), wait(SAVE_LIMIT_MS)]);
  try {
    if (message) sessionStorage.setItem(NOTE, message);
  } catch {}
  if (to) window.location.replace(to);
  else window.location.reload();
  return new Promise<never>(() => {});
}

/** What `loadAfresh` left for the page it loaded; once, and not for a screen opened later from there. */
export function takeNote(): string | null {
  const taken = typeof window !== 'undefined' && window.location.pathname === notePath ? note : null;
  note = null;
  return taken;
}

if (typeof window !== 'undefined') {
  if (readKey(MARK) === null) writeKey(MARK, 'first');
  pageMark = readKey(MARK);
  notePath = window.location.pathname;
  try {
    note = sessionStorage.getItem(NOTE);
    sessionStorage.removeItem(NOTE);
  } catch {}
  window.addEventListener('storage', () => {
    if (ending || !pageHasEnded()) return;
    ending = true;
    void loadAfresh();
  });
  // A page from the back-forward cache heard nothing while it was away.
  window.addEventListener('pageshow', (e) => {
    if (e.persisted && !pageIsCurrent()) window.location.reload();
  });
}
