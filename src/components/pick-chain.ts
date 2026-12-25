/**
 * "Show five more" pages through one request. The server keeps no chain: each page is the same request
 * with every film the chain has shown, and every film rejected with "Not this", in `exclude`.
 */

/** Films on one page of picks. */
export const PICKS_K = 5;
/** The most film ids one request may exclude (the API's limit): twenty pages of five. */
export const MAX_EXCLUDE = 100;

export interface Chain {
  /** The request the pages answer: mood or text, runtime and company. */
  key: string;
  /** The films each page has shown; a page asked again after a reaction keeps the films it showed before. */
  pages: ReadonlyArray<readonly string[]>;
  /** Films rejected with "Not this": no page brings them back. */
  rejected: readonly string[];
}

/** The same request gives the same key, whatever the order of its fields; `exclude` is not part of it. */
export const requestKey = (body: object): string => JSON.stringify(Object.entries(body).filter(([k]) => k !== 'exclude').sort(([a], [b]) => (a < b ? -1 : 1)));

export const newChain = (key: string, rejected: readonly string[] = []): Chain => ({ key, pages: [], rejected });

const unique = (ids: Iterable<string>) => [...new Set(ids)];

/**
 * The films page `index` (0-based) must leave out: every film of the pages before it and every
 * rejected film, the latest kept when there are more than the API takes.
 */
export const excludeFor = (chain: Chain, index: number): string[] => unique([...chain.pages.slice(0, index).flat(), ...chain.rejected]).slice(-MAX_EXCLUDE);

/** The chain once page `index` showed `ids`; asked again, the page keeps the films it showed before. */
export const withPage = (chain: Chain, index: number, ids: readonly string[]): Chain => ({ ...chain, pages: [...chain.pages.slice(0, index), unique([...(chain.pages[index] ?? []), ...ids])] });

/** The chain a failed page is asked again with: `now`, the chain on screen, when it is still that request's; a first page starts it over. */
export const retryChain = (failed: Chain, now: Chain, index: number): Chain => (now.key !== failed.key ? failed : index === 0 ? newChain(now.key, now.rejected) : now);

/** "Not this" leaves a film out of every page; Undo lets it back. */
export const withRejected = (chain: Chain, change: { reject?: string; restore?: string }): Chain => ({
  ...chain,
  rejected: unique([...chain.rejected, ...(change.reject ? [change.reject] : [])]).filter((id) => id !== change.restore),
});

/**
 * An `exclude` that keeps every `required` id (the latest when there are more than the API takes),
 * then as many `optional` ids as fit, in their order.
 */
export function capExclude(required: readonly string[], optional: readonly string[] = []): string[] {
  const head = unique(required).slice(-MAX_EXCLUDE);
  const taken = new Set(head);
  return [...head, ...unique(optional).filter((id) => !taken.has(id))].slice(0, MAX_EXCLUDE);
}

/** The film that takes a rejected card's place: the first of a fresh answer that is not already on the page. */
export const replacementOf = <T extends { film: { id: string } }>(items: readonly T[], onPage: readonly string[]): T | null =>
  items.find((i) => !onPage.includes(i.film.id)) ?? null;

/**
 * The cards once Undo puts `old` back: in the place of `next`, the film that took its slot, when
 * that is still on the page, else in `slot` while the page has room. Null when it cannot go back:
 * it is on the page already, or the page is full.
 */
export function restoredItems<T extends { film: { id: string } }>(items: readonly T[], r: { old: T; slot: number; next: T | null }): T[] | null {
  if (items.some((i) => i.film.id === r.old.film.id)) return null;
  const at = r.next ? items.findIndex((i) => i.film.id === r.next!.film.id) : -1;
  if (at >= 0) return items.map((i, n) => (n === at ? r.old : i));
  return items.length < PICKS_K ? [...items.slice(0, r.slot), r.old, ...items.slice(r.slot)] : null;
}

/** A film that took a card's slot, and the card its Undo brings back. */
type Swapped<T> = { old: T; next: T };

/**
 * The lines a new card must not repeat when the card of `leaving` goes: those of the cards that stay,
 * and those of the cards an Undo still on the page can bring back. An Undo stands on the card that
 * took the slot, so it goes with it.
 */
export function heldLines<T extends { film: { id: string }; whyKey: string }>(items: readonly T[], swaps: ReadonlyArray<Swapped<T>>, leaving: string): Array<{ filmId: string; key: string }> {
  const stay = items.filter((i) => i.film.id !== leaving);
  const undoable = swaps.filter((s) => stay.some((i) => i.film.id === s.next.film.id)).map((s) => s.old);
  return [...stay, ...undoable].map((i) => ({ filmId: i.film.id, key: i.whyKey }));
}

/** A next page can be asked for: the last one was full, and the films to leave out fit the API's limit. */
export const canAskMore = (chain: Chain, shown: number): boolean => shown >= PICKS_K && unique([...chain.pages.flat(), ...chain.rejected]).length <= MAX_EXCLUDE;

/**
 * The request a rating of a card is saved with: the one that brought the card. A replaced card came from a
 * later one, which is none when its answer was not stored. A card that is gone counts to the page.
 */
export const requestOfCard = (items: readonly { film: { id: string }; requestId: string | null }[] | null, page: { requestId: string | null } | null | undefined, id: string): string | undefined =>
  (items?.find((i) => i.film.id === id) ?? page)?.requestId ?? undefined;
