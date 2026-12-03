import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.ts';
import type { Understood } from '../../server/recommend-service.ts';
import { PickList } from '../PickList.tsx';
import type { RecommendRequestBody } from '../usePicks.ts';

const answer = (understood: Partial<Understood>, request: RecommendRequestBody = { text: 'like Breaking Bad' }) =>
  renderToStaticMarkup(
    createElement(PickList, {
      view: { status: 'done', request, data: { requestId: 'r1', items: [], understood: { company: 'solo', ...understood }, engineVersion: 'e', catalogVersion: 'c' }, refreshing: false },
      idle: '',
      onRefresh: async () => true,
      onDidYouMean: () => {},
    }),
  );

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
