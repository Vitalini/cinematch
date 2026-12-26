import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.ts';
import type { SearchAnswer, SearchHit, SeedFilm } from '../../server/api.ts';
import type { FilmView } from '../../server/films.ts';
import type { PersonHit } from '../../server/search.ts';
import { AddedStatus, FilmSearch } from '../FilmSearch.tsx';
import { filmFacts, titleAndYear } from '../film-label.ts';
import { SearchResults } from '../SearchResults.tsx';

const film = (id: string, title: string, year: number): FilmView => ({ id, title, year, runtimeMin: 116, genres: ['science_fiction'], primaryGenre: 'science_fiction', excerpt: null, wikipediaUrl: null, directors: [], criticScore: null, awardWins: 0 });
type FilmHit = Extract<SearchHit, { kind: 'film' }>;
const hit = (f: FilmView): FilmHit => ({ kind: 'film', film: f, match: 'fuzzy', state: { seen: false, rating: null, seenKind: null, onList: false } });

const search = (answer: Partial<SearchAnswer>, props: { person?: PersonHit; loved?: SeedFilm[] } = {}) =>
  renderToStaticMarkup(createElement(SearchResults, { initial: { query: '', results: [], people: [], closest: false, ...answer }, loved: [], ...props }));
const villeneuve: PersonHit = { id: 'Q5', name: 'Denis Villeneuve', role: 'director', films: 4 };

describe('search says when it shows only the closest titles', () => {
  const results = [hit(film('Q1', 'Arrival', 2016))];

  it('puts the closest line above the hits', () => {
    const html = search({ query: 'Arival', results, closest: true });
    expect(html).toContain(`data-testid="search-closest">${t.search.closest}<`);
    expect(html.indexOf('search-closest')).toBeLessThan(html.indexOf('data-testid="search-film"'));
    expect(html).not.toContain(t.search.count(1, 'Arival'));
  });

  it('counts the results when a title matches', () => {
    const html = search({ query: 'Arrival', results });
    expect(html).toContain(t.search.count(1, 'Arrival'));
    expect(html).not.toContain('search-closest');
  });

  it('calls no person a near miss', () => {
    const html = search({ query: 'villeneuve', results, people: [villeneuve], closest: true });
    expect(html).not.toContain('search-closest');
    expect(html).toContain('href="/search?person=Q5"');
    expect(html).toContain('Director · 4 films');
  });

  it('says that nothing was found, with a way to Tonight', () => {
    const html = search({ query: 'zzzz' });
    expect(html).toContain('data-testid="search-empty"');
    expect(html).toContain(t.search.toTonight);
  });
});

describe('the start and the rows of Search', () => {
  it('says which titles a profile under 18 finds, before a search, with results, with none and for a person', () => {
    const scope = (html: string) => /data-testid="search-scope">([^<]*)</.exec(html)?.[1];
    const results = [hit(film('Q1', 'Arrival', 2016))];
    for (const suitability of ['child', 'teen'] as const) {
      const line = t.search.limited[suitability];
      for (const html of [search({ suitability }), search({ suitability, query: 'arrival', results }), search({ suitability, query: 'zzzz' }), search({ suitability, results }, { person: villeneuve })]) expect(scope(html)).toBe(line);
    }
    expect(scope(search({ query: 'zzzz' }))).toBe(t.search.help);
  });

  it('offers the loved films before a search, and nothing for a new profile', () => {
    const html = search({}, { loved: [{ id: 'Q1', title: 'Arrival', year: 2016 }] });
    expect(html).toContain(t.search.loved);
    expect(html).toContain('href="/?like=Q1"');
    expect(search({})).not.toContain('<h2');
  });

  it('shows a listed film, a rating over it and the way a film was found', () => {
    const f = film('Q1', 'Arrival', 2016);
    const row = (state: Partial<FilmHit['state']>, via?: FilmHit['via']) => search({ query: 'arrival', results: [{ ...hit(f), state: { ...hit(f).state, ...state }, ...(via && { via }) }] });
    expect(row({})).toMatch(/<button[^>]*aria-pressed="false"[^>]*data-action="watchlist"[^>]*>.*?<span>Add to list</);
    const listed = row({ onList: true });
    expect(listed).toContain(`data-testid="row-line">${t.search.onList}<`);
    expect(listed).toMatch(/aria-pressed="true"[^>]*data-action="watchlist"/);
    expect(row({ seen: true, seenKind: 'love' })).toContain(`data-testid="row-line">${t.search.rated.loved}<`);
    expect(row({ seen: true, seenKind: 'watched' })).toContain(`data-testid="row-line">${t.search.seen}<`);
    const found = row({}, { personId: 'Q5', role: 'director', name: 'Denis Villeneuve' });
    expect(found).toContain(t.search.directedBy('Denis Villeneuve'));
    expect(found).not.toContain('search-like');
    expect(row({})).toContain('data-testid="search-like"');
  });

  it('puts the films of one person under the name', () => {
    const html = search({ results: [{ ...hit(film('Q1', 'Arrival', 2016)), via: { personId: 'Q5', role: 'director', name: 'Denis Villeneuve' } }] }, { person: villeneuve });
    expect(html).toContain('>Denis Villeneuve</h2>');
    expect(html).not.toContain(t.search.directedBy('Denis Villeneuve'));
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

describe('films of one title', () => {
  it('are told apart by the year', () => {
    const frozen = [film('Q246283', 'Frozen', 2013), film('Q887961', 'Frozen', 2010)];
    expect(frozen.map(titleAndYear)).toEqual(['Frozen · 2013', 'Frozen · 2010']);
    const html = search({ query: 'frozen', results: frozen.map(hit) });
    for (const f of frozen) expect(html).toContain(`>${filmFacts({ ...f, runtimeMin: 116 })}`);
  });
});
