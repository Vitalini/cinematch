import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Tonight } from '../Tonight.tsx';
import { en as t } from '../../i18n/en.ts';
import { hasEarlierRatings, keepRequest, lastRequest, likeQuery, noteRating, takeEarlierRatings } from '../tonight-session.ts';

// The page keeps a request only where the storage works; the module reads it as it loads.
vi.hoisted(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  vi.stubGlobal('window', { addEventListener: () => {}, location: { pathname: '/' } });
});

const render = () => renderToStaticMarkup(createElement(Tonight));

describe('the last request of a visit', () => {
  afterEach(() => keepRequest(null));

  it('is none until one is kept', () => {
    expect(lastRequest()).toBeNull();
    const request = { query: { kind: 'mood', moodId: 'cozy' }, runtime: '120', company: 'solo', preset: null, drop: [] } as const;
    keepRequest(request);
    expect(lastRequest()).toEqual(request);
  });

  it('opens Tonight folded, with the mood and the limits in the bar', () => {
    expect(render()).not.toContain('folded-request');
    keepRequest({ query: { kind: 'mood', moodId: 'cozy' }, runtime: '120', company: 'solo', preset: null, drop: [] });
    const html = render();
    expect(html).toContain('data-testid="folded-name">Cozy<');
    expect(html).toContain('Solo · up to 120 min');
    expect(html).toMatch(/<button[^>]*aria-label="Change the mood: Cozy"[^>]*data-testid="request-change"/);
    expect(html).toContain('>Change<');
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*data-mood="cozy"/);
  });

  it('quotes a typed request in the bar and keeps it in the field', () => {
    keepRequest({ query: { kind: 'text', text: 'like Arrival, but newer' }, runtime: 'any', company: null, preset: null, drop: [] });
    const html = render();
    expect(html).toContain('data-testid="folded-name">“like Arrival, but newer”<');
    expect(html).toMatch(/<button[^>]*aria-label="Edit the request: “like Arrival, but newer”"[^>]*data-testid="request-change"/);
    expect(html).toContain('>Edit<');
    expect(html).toContain('value="like Arrival, but newer"');
  });

  it('names the film in the bar, and keeps its toggles only for the same film', () => {
    const arrival = { id: 'Q1', title: 'Arrival', year: 2016 };
    keepRequest({ query: { ...likeQuery(arrival), modifiers: ['newer'] }, runtime: 'any', company: null, preset: null, drop: [] });
    const html = render();
    expect(html).toContain('data-testid="folded-name">Like Arrival (2016)<');
    expect(html).toMatch(/<button[^>]*aria-label="Change the request: Like Arrival \(2016\)"[^>]*data-testid="request-change"/);
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*data-modifier="newer"/);
    expect(likeQuery(arrival).modifiers).toEqual(['newer']);
    expect(likeQuery({ id: 'Q2', title: 'Dune', year: 2021 }).modifiers).toEqual([]);
    keepRequest(null);
    expect(lastRequest()).toBeNull();
  });

  it('opens the chooser with a note for a film the catalog does not hold', () => {
    const html = renderToStaticMarkup(createElement(Tonight, { unknown: true }));
    expect(html).toContain(t.tonight.unknownFilm);
    expect(html).not.toContain('folded-request');
  });
});

describe('the ratings Taste changed', () => {
  afterEach(() => {
    keepRequest(null);
    takeEarlierRatings();
  });
  const loved = { kind: 'love', rating: null } as const;
  const no = { kind: 'dislike', rating: null } as const;
  const oldLoved = { kind: 'seen', rating: 9 } as const;

  it('keeps the first earlier rating of each film and is used up once', () => {
    noteRating('Q1', null, loved);
    noteRating('Q1', loved, no);
    noteRating('Q2', oldLoved, null);
    expect(takeEarlierRatings()).toEqual([
      { filmId: 'Q1', kind: null, rating: null },
      { filmId: 'Q2', kind: 'seen', rating: 9 },
    ]);
    expect(hasEarlierRatings()).toBe(false);
  });

  it('holds nothing for a film rated and cleared again, or rated back as it was', () => {
    noteRating('Q1', null, loved);
    noteRating('Q1', loved, null);
    noteRating('Q2', no, loved);
    noteRating('Q2', loved, no);
    expect(hasEarlierRatings()).toBe(false);
  });

  it('holds the place of the line from the first render only when a rating changed', () => {
    keepRequest({ query: { kind: 'mood', moodId: 'cozy' }, runtime: 'any', company: null, preset: null, drop: [] });
    expect(render()).not.toContain('data-waiting');
    noteRating('Q1', null, loved);
    expect(render()).toMatch(/data-testid="ratings-line" data-waiting="true"><\/p>/);
  });

  it('has its own sentence for a set the ratings did not change', () => {
    expect(t.tonight.changedByRatings(2, 5)).toBe('Your ratings changed 2 of these 5 picks.');
    expect(t.tonight.changedByRatings(1, 1)).toBe('Your ratings changed this pick.');
    expect(t.tonight.changedByRatings(0, 5)).toBe('These five are the same as before your new ratings.');
    expect(t.tonight.changedByRatings(0, 3)).toBe('This set is the same as before your new ratings.');
  });
});
