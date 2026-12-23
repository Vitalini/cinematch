import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.ts';
import type { SearchHit } from '../../server/api.ts';
import type { FilmView } from '../../server/films.ts';
import { AddedStatus, FilmSearch } from '../FilmSearch.tsx';
import { titleAndYear } from '../film-label.ts';
import { SuggestionText } from '../SimilarFilms.tsx';
import { SearchResults } from '../SearchResults.tsx';

const film = (id: string, title: string, year: number): FilmView => ({ id, title, year, runtimeMin: 116, genres: ['science_fiction'], primaryGenre: 'science_fiction', excerpt: null, wikipediaUrl: null, directors: [], criticScore: null, awardWins: 0 });
const hit = (f: FilmView): SearchHit => ({ kind: 'film', film: f, match: 'fuzzy', state: { seen: false, rating: null, seenKind: null, onList: false } });

describe('search says when it shows only the closest titles', () => {
  const results = [hit(film('Q1', 'Arrival', 2016))];

  it('puts the closest line above the hits', () => {
    const html = renderToStaticMarkup(createElement(SearchResults, { initialQuery: 'Arival', initialResults: results, initialClosest: true }));
    expect(html).toContain('data-testid="search-closest">No film called “Arival”. Closest titles:<');
    expect(html.indexOf('search-closest')).toBeLessThan(html.indexOf('data-testid="film-card"'));
    expect(html).not.toContain(t.search.count(1, 'Arival'));
  });

  it('counts the results when a title matches', () => {
    const html = renderToStaticMarkup(createElement(SearchResults, { initialQuery: 'Arrival', initialResults: results, initialClosest: false }));
    expect(html).toContain(t.search.count(1, 'Arrival'));
    expect(html).not.toContain('search-closest');
  });
});

describe('adding a film from search', () => {
  const amelie = film('Q2', 'Amélie', 2001);

  it('confirms the film with its year and offers Undo', () => {
    const html = renderToStaticMarkup(createElement(AddedStatus, { film: amelie, onUndo: () => {} }));
    expect(html).toContain('role="status"');
    expect(html).toContain('data-testid="film-search-added">Added Amélie (2001).<');
    expect(html).toMatch(/<button[^>]*aria-label="Undo adding Amélie"[^>]*data-testid="film-search-undo">Undo</);
  });

  it('keeps an empty status region before any pick, so the first one is announced', () => {
    expect(renderToStaticMarkup(createElement(AddedStatus, { film: null, onUndo: () => {} }))).toBe('<div class="film-search-status" role="status"></div>');
    const html = renderToStaticMarkup(
      createElement(FilmSearch, { label: 'L', placeholder: 'P', action: 'Add', actionLabel: (x: string) => x, doneLabel: 'Added', isPicked: () => false, onPick: () => {}, onUndo: () => {} }),
    );
    expect(html).toContain('<div class="film-search-status" role="status"></div>');
    expect(html).not.toContain('film-search-closest');
  });

  it('drops the year when the catalog has none', () => {
    expect(t.filmSearch.added('Amélie', null)).toBe('Added Amélie.');
  });
});

describe('films of one title in the pickers', () => {
  const frozen = [film('Q246283', 'Frozen', 2013), film('Q887961', 'Frozen', 2010)];

  it('shows every hit with its year in the search picker and the Similar picker', () => {
    expect(frozen.map(titleAndYear)).toEqual(['Frozen · 2013', 'Frozen · 2010']);
    for (const f of frozen) expect(renderToStaticMarkup(createElement(SuggestionText, { film: f }))).toContain(`>${f.year} · ${t.card.minutes(116)}<`);
  });
});
