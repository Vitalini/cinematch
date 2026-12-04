import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.ts';
import type { Pick, Understood } from '../../server/recommend-service.ts';
import { PickList } from '../PickList.tsx';
import type { RecommendRequestBody } from '../usePicks.ts';

const pick = (n: number): Pick => ({
  film: { id: `Q${n}`, title: `Film ${n}`, year: 2000 + n, runtimeMin: 100, genres: ['drama'], primaryGenre: 'drama', excerpt: null, wikipediaUrl: null },
  why: 'A reason',
  reasons: ['A reason'],
  score: 1,
  onList: false,
});

const render = ({ understood = {}, request = { text: 'like Breaking Bad' }, items = [], page = 1, more = false }: { understood?: Partial<Understood>; request?: RecommendRequestBody; items?: Pick[]; page?: number; more?: boolean }) =>
  renderToStaticMarkup(
    createElement(PickList, {
      view: { status: 'done', request, data: { requestId: 'r1', items, understood: { company: 'solo', ...understood }, engineVersion: 'e', catalogVersion: 'c' }, page, more, refreshing: false },
      idle: '',
      onRefresh: async () => true,
      onMore: async () => true,
      onRestart: async () => true,
      onDidYouMean: () => {},
    }),
  );
const answer = (understood: Partial<Understood>, request?: RecommendRequestBody) => render({ understood, request });
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => pick(from + i));

describe('a request answered with no picks', () => {
  it('says a series is no film and links to it in search', () => {
    const html = answer({ series: { id: 'Q1', title: 'Breaking Bad' } });
    expect(html).toContain('data-testid="series-notice">“Breaking Bad” is a series. Picks cover films only.<');
    expect(html).toContain('data-testid="series-search" href="/search?q=Breaking%20Bad">Find Breaking Bad in search<');
    expect(html).not.toContain('film-card');
  });

  it('offers the close title as a button', () => {
    const html = answer({ didYouMean: { phrase: 'Arival', filmId: 'Q2', title: 'Arrival', year: 2016 } }, { text: 'like Arival' });
    expect(html).toMatch(/<button[^>]*data-testid="did-you-mean">Did you mean Arrival \(2016\)\?</);
  });

  it('quotes text it could not read and links to a search for it', () => {
    const html = answer({ unclear: true }, { text: 'asdfgh' });
    expect(html).toContain(`data-testid="unclear">${t.tonight.unclear('asdfgh')}<`);
    expect(html).toContain('I could not read “asdfgh”. Pick a mood or try a genre, a director or a film title.');
    expect(html).toContain('data-testid="unclear-search" href="/search?q=asdfgh">');
  });

  it('says nothing fits when no film passes the limits', () => {
    const html = answer({}, { moodId: 'cozy' });
    expect(html).toContain(`data-testid="empty">${t.tonight.empty}<`);
    expect(html).not.toContain('unclear');
  });
});

describe('pages of picks', () => {
  it('offers five more under a full first page, with no page line', () => {
    const html = render({ items: range(1, 5), more: true });
    expect(html).toMatch(/<button[^>]*data-testid="more-picks">Five more</);
    expect(html.indexOf('more-picks')).toBeGreaterThan(html.lastIndexOf('Film 5'));
    expect(html).not.toContain('picks-page');
    expect(html).not.toContain('picks-restart');
    expect(html).toContain(t.card.firstPick);
  });

  it('hides the button when fewer than five films came', () => {
    const html = render({ items: range(1, 3), more: false });
    expect(html).not.toContain('more-picks');
    expect(html).toContain(t.tonight.fewer(3));
  });

  it('names the picks of a later page and leads back to the first five', () => {
    const html = render({ items: range(6, 10), page: 2, more: true });
    expect(html).toContain('data-testid="picks-page">Picks 6–10 for this request<');
    expect(html).toMatch(/<button[^>]*data-testid="picks-restart">Back to the first five</);
    expect(html).toContain('more-picks');
    expect(html).toContain('>06<');
    expect(html).not.toContain(t.card.firstPick);
  });

  it('counts a short last page and does not call it fewer than the limits allow', () => {
    const html = render({ items: range(11, 12), page: 3, more: false });
    expect(html).toContain('Picks 11–12 for this request');
    expect(html).not.toContain(t.tonight.fewer(2));
    expect(html).not.toContain('more-picks');
  });

  it('says when no film is left, with the way back', () => {
    const html = render({ items: [], page: 2 });
    expect(html).toContain(`data-testid="no-more">${t.tonight.noMore}<`);
    expect(html).toContain('No more films fit this request. Change the mood, the runtime or the company.');
    expect(html).toContain('data-testid="picks-restart"');
    expect(html).not.toContain('data-testid="empty"');
  });
});
