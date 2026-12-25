import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeStrip, forgetVisits, isNewSince, newFilms, noteListed, noteUse } from '../visits.ts';

const MIN = 60_000;
const FIRST = Date.parse('2026-12-14T19:00:00Z');
const LATER = Date.parse('2026-12-24T19:00:00Z');
const film = (day: string) => ({ listedAt: `2026-12-${day}T06:00:00.000Z` });

describe('the visits of a browser', () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('has no visit before on the first one, and the first one after it', () => {
    expect(noteUse(FIRST)).toBeNull();
    expect(newFilms([film('20')], null)).toBe(0);
    expect(noteUse(LATER)).toBe(FIRST);
    // A reload is the same visit, so the marks stay.
    expect(noteUse(LATER + MIN)).toBe(FIRST);
    expect(noteUse(LATER + 60 * MIN)).toBe(LATER);
  });

  it('ends a visit after 30 minutes without use, not 30 minutes after its start', () => {
    for (const at of [0, 29, 58]) expect(noteUse(FIRST + at * MIN)).toBeNull();
    expect(noteUse(FIRST + 89 * MIN)).toBe(FIRST);
  });

  it('counts the films since the visit before, and after Close only a later one', () => {
    const films = [film('10'), film('16'), film('18'), film('23'), { listedAt: null }];
    expect(newFilms(films, FIRST)).toBe(3);
    closeStrip(films);
    expect(newFilms(films, FIRST)).toBe(0);
    // The marks do not depend on the strip.
    expect(films.filter((f) => isNewSince(f.listedAt, FIRST))).toHaveLength(3);
    expect(newFilms([...films, film('24')], FIRST)).toBe(1);
  });

  it('closes the strip for the films shown before a shorter list too', () => {
    const all = [film('15'), film('17'), film('23')];
    noteListed(all);
    // "With kids" leaves one film, which joined first.
    closeStrip([film('15')]);
    expect(newFilms(all, FIRST)).toBe(0);
    expect(newFilms([...all, film('24')], FIRST)).toBe(1);
    forgetVisits();
    closeStrip([film('15')]);
    expect(newFilms(all, FIRST)).toBe(2);
  });

  it('starts over after a reset, and with a damaged value', () => {
    noteUse(FIRST);
    closeStrip([film('23')]);
    forgetVisits();
    expect(store.size).toBe(0);
    store.set('cinematch.visits', '{"start":"x"');
    expect(noteUse(LATER)).toBeNull();
  });

  it('has no marks and no strip when the storage is blocked', () => {
    vi.stubGlobal('localStorage', undefined);
    noteUse(FIRST);
    expect(noteUse(LATER)).toBeNull();
    closeStrip([film('23')]);
  });
});
