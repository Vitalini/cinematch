import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.ts';
import type { Pick, Understood } from '../../server/recommend-service.ts';
import { PickList, replacedText } from '../PickList.tsx';
import type { RecommendRequestBody } from '../usePicks.ts';

const pick = (n: number): Pick => ({
  film: { id: `Q${n}`, title: `Film ${n}`, year: 2000 + n, runtimeMin: 100, genres: ['drama'], primaryGenre: 'drama', excerpt: null, wikipediaUrl: null, directors: [], criticScore: null, awardWins: 0 },
  why: 'A reason',
  whyKey: 'title:Q1',
  reasons: ['A reason'],
  score: 1,
  onList: false,
});

const render = ({
  understood = {},
  request = { text: 'like Breaking Bad' },
  items = [],
  shown = items,
  page = 1,
  more = false,
  replacing = null,
  noReplacement = null,
  placed,
}: {
  understood?: Partial<Understood>;
  request?: RecommendRequestBody;
  items?: Pick[];
  /** The cards on the page when a replacement changed them; the answer's items otherwise. */
  shown?: Pick[];
  page?: number;
  more?: boolean;
  replacing?: string | null;
  /** The slot of a card that left with no film to take its place. */
  noReplacement?: number | null;
  placed?: string[];
}) =>
  renderToStaticMarkup(
    createElement(PickList, {
      view: {
        status: 'done',
        request,
        data: { requestId: 'r1', items, understood: { company: 'solo', ...understood }, engineVersion: 'e', catalogVersion: 'c' },
        items: shown.map((i) => ({ ...i, requestId: 'r1' })),
        page,
        more,
        refreshing: false,
        replacing,
        noReplacement,
        placed,
      },
      idle: '',
      onRefresh: async () => true,
      onMore: async () => true,
      onRestart: async () => true,
      onReplace: async () => null,
      onRestore: () => false,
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
    expect(html).toMatch(/<ol class="card-list" start="1"/);
  });

  it('hides the button when fewer than five films came', () => {
    const html = render({ items: range(1, 3), more: false });
    expect(html).not.toContain('more-picks');
    expect(html).toContain(t.tonight.fewer(3));
  });

  it('says how many films fit the mood with kids above a page filled from close moods, on the first page only', () => {
    const html = render({ items: range(1, 5), understood: { company: 'kids', moodId: 'scary', kidsFill: { fit: 1, moods: ['dark_gritty'] } } });
    expect(html).toContain(`data-testid="kids-fill">${t.tonight.kidsFill(1)}<`);
    expect(t.tonight.kidsFill(3)).toBe('Only 3 films fit this mood with kids. Close ones follow.');
    expect(html.indexOf('kids-fill')).toBeLessThan(html.indexOf('Film 1'));
    expect(render({ items: range(6, 10), page: 2, understood: { kidsFill: { fit: 1, moods: ['dark_gritty'] } } })).not.toContain('kids-fill');
    expect(render({ items: range(1, 5) })).not.toContain('kids-fill');
  });

  it('names the picks of a later page and leads back to the first five', () => {
    const html = render({ items: range(6, 10), page: 2, more: true });
    expect(html).toContain('data-testid="picks-page">Picks 6–10 for this request<');
    expect(html).toMatch(/<button[^>]*data-testid="picks-restart">Back to the first five</);
    expect(html).toContain('more-picks');
    expect(html).toMatch(/<ol class="card-list" start="6"/);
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

describe('a card replaced in place', () => {
  /** The markup of the card whose title is `title`. */
  const cardOf = (html: string, title: string) => {
    const at = html.indexOf(`>${title}</h3>`);
    return html.slice(html.lastIndexOf('<article', at), html.indexOf('</article>', at));
  };

  it('marks the card being replaced busy, with its actions off, and keeps the others', () => {
    const html = render({ request: { moodId: 'cozy' }, items: range(1, 5), replacing: 'Q2' });
    const busy = cardOf(html, 'Film 2');
    expect(busy).toContain('aria-busy="true"');
    expect(busy).toContain(`data-testid="card-replacing">${t.tonight.replacing}<`);
    expect(busy).not.toContain('film-why');
    expect(busy).toMatch(/<button[^>]*disabled=""[^>]*data-action="watchlist"/);
    expect(busy).toMatch(/<button[^>]*disabled=""[^>]*data-action="not_this"/);
    expect(busy).toMatch(/<button[^>]*disabled=""[^>]*data-action="hide"/);
    const other = cardOf(html, 'Film 3');
    expect(other).not.toContain('aria-busy');
    expect(other).toContain('data-testid="film-why"');
    expect(other).not.toMatch(/<button[^>]*disabled=""[^>]*data-action="watchlist"/);
    // One replacement at a time: "Not this" and "Hide" wait on every card.
    expect(other).toMatch(/<button[^>]*disabled=""[^>]*data-action="not_this"/);
    expect(other).toMatch(/<button[^>]*disabled=""[^>]*data-action="hide"/);
    expect(html.match(/data-testid="film-card"/g)).toHaveLength(5);
  });

  it('says no other film fits in the slot of the card that left, among the four cards left', () => {
    const items = range(1, 5);
    const html = render({ request: { moodId: 'cozy' }, items, shown: items.filter((i) => i.film.id !== 'Q2'), noReplacement: 1 });
    expect(html.match(/data-testid="film-card"/g)).toHaveLength(4);
    expect(html).not.toContain('Film 2<');
    expect(html).toContain(`data-testid="no-replacement">${t.tonight.noReplacement}<`);
    // In the second slot: after the first card, before the third, inside the list.
    expect(html.indexOf('no-replacement')).toBeGreaterThan(html.indexOf('Film 1<'));
    expect(html.indexOf('no-replacement')).toBeLessThan(html.indexOf('Film 3<'));
    expect(html.indexOf('no-replacement')).toBeLessThan(html.lastIndexOf('</ol>'));
    // The last slot: after every card.
    const last = render({ request: { moodId: 'cozy' }, items, shown: items.slice(0, 4), noReplacement: 4 });
    expect(last.indexOf('no-replacement')).toBeGreaterThan(last.indexOf('Film 4<'));
    expect(last.indexOf('no-replacement')).toBeLessThan(last.lastIndexOf('</ol>'));
    // The answer was five films: the page does not claim fewer fit.
    expect(html).not.toContain(t.tonight.fewer(4));
  });

  it('keeps a card being replaced or put in its slot out of the list announcements, which name the others', () => {
    const items = range(1, 5);
    const slotOf = (html: string, title: string) => {
      const at = html.indexOf(`>${title}</h3>`);
      return html.slice(Math.max(html.lastIndexOf('<li>', at), html.lastIndexOf('<li ', at)), at);
    };
    const busy = render({ request: { moodId: 'cozy' }, items, replacing: 'Q2' });
    expect(slotOf(busy, 'Film 2')).toContain('aria-live="off"');
    expect(slotOf(busy, 'Film 3')).not.toContain('aria-live');
    const placed = render({ request: { moodId: 'cozy' }, items, shown: [items[0]!, pick(9), ...items.slice(2)], placed: ['Q9'] });
    expect(slotOf(placed, 'Film 9')).toContain('aria-live="off"');
    expect(slotOf(placed, 'Film 1')).not.toContain('aria-live');
    expect(placed).toMatch(/^<div aria-live="polite">/);
  });

  it('shows the cards on the page, not the answer that first filled it', () => {
    const items = range(1, 5);
    const html = render({ request: { moodId: 'cozy' }, items, shown: [items[0]!, pick(9), ...items.slice(2)] });
    expect(html).toContain('Film 9<');
    expect(html).not.toContain('Film 2<');
    expect(html.indexOf('Film 9')).toBeLessThan(html.indexOf('Film 3'));
    expect(html).not.toContain('no-replacement');
  });
});

describe('the status line of a replaced card', () => {
  it('names the film that took its place', () => {
    expect(replacedText('not_this', 'Heat', 'Ronin')).toBe('Fewer films like Heat from now on. Ronin took its place.');
    expect(replacedText('hide', 'Heat', 'Ronin')).toBe('Heat is hidden and will not come back. Ronin took its place.');
  });

  it('says only what was saved when no film took its place', () => {
    expect(replacedText('not_this', 'Heat', null)).toBe(t.actions.notThisNoted('Heat'));
    expect(replacedText('hide', 'Heat', null)).toBe(t.actions.hidden('Heat'));
  });
});
