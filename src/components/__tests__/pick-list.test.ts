import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.ts';
import type { Understood } from '../../server/recommend-core.ts';
import type { Pick } from '../../server/recommend-service.ts';
import { outOfPicks, PickList } from '../PickList.tsx';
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
  failed,
  around,
}: {
  understood?: Partial<Understood>;
  request?: RecommendRequestBody;
  items?: Pick[];
  /** The cards on the page when a replacement changed them; the answer's items otherwise. */
  shown?: Pick[];
  page?: number;
  more?: boolean;
  replacing?: string | null;
  failed?: 'request' | 'page';
  /** What the page puts around the cards. */
  around?: { unread: string; notes: string };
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
        ...(failed && { failed }),
      },
      onRetry: async () => true,
      onMore: async () => true,
      onRestart: async () => true,
      onReplace: async () => null,
      onRestore: () => false,
      onChangeLimits: () => {},
      onDidYouMean: () => {},
      ...around,
    }),
  );
const answer = (understood: Partial<Understood>, request?: RecommendRequestBody) => render({ understood, request });
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => pick(from + i));

describe('a request answered with no picks', () => {
  it('says a series is no film and links to it in search', () => {
    const html = answer({ series: { id: 'Q1', title: 'Breaking Bad' } });
    expect(html).toContain('data-testid="series-notice">Breaking Bad is a series. Picks cover films only.<');
    expect(html).toContain('data-testid="series-search" href="/search?q=Breaking%20Bad">Find Breaking Bad in search<');
    expect(html).not.toContain('film-card');
  });

  it('offers the close title as a link', () => {
    const html = answer({ didYouMean: { phrase: 'Arival', filmId: 'Q2', title: 'Arrival', year: 2016 } }, { text: 'like Arival' });
    expect(html).toMatch(/<button[^>]*data-testid="did-you-mean">Did you mean Arrival\?</);
  });

  it('says it did not understand, and links to a search for the text', () => {
    const html = answer({ unclear: true }, { text: 'asdfgh' });
    expect(html).toContain(`data-testid="unclear">${t.tonight.unclear}<`);
    expect(html).toContain('data-testid="unclear-search" href="/search?q=asdfgh">');
  });

  it('names each limit of the request, without a number', () => {
    const html = answer({
      genres: ['western'],
      conditions: [{ id: 'minutes:99', kind: 'minutes', max: 99 }],
      limits: ['era', 'genres', 'minutes:99', 'company', 'lesser_known'],
    });
    expect(html).toContain('>No film fits all five</h3>');
    expect(html).toContain('Take one away and look again.');
    const rows = [...html.matchAll(/data-testid="without-([\w:]+)"><span class="link-row-text">(.*?)<\/span><svg/g)].map((m) => [m[1], m[2]!.replace(/<[^>]*>/g, '|')]);
    expect(rows).toEqual([
      ['era', '|Any year|'],
      ['genres', '|Any genre|'],
      ['minutes:99', '|Any length|'],
      ['company', '|Without kids|'],
      ['lesser_known', '|Include better-known films|'],
    ]);
  });

  it('says the real number of limits', () => {
    expect(answer({ limits: ['runtime'] })).toContain('>No film fits this<');
    expect(answer({ limits: ['runtime', 'not_scary'] })).toContain('>No film fits both<');
    const none = answer({}, { moodId: 'cozy' });
    expect(none).toContain('>No film fits this<');
    expect(none).toContain(t.nothingFits.other);
    expect(none).not.toContain('link-rows');
  });

  it('names only the limit a row takes away when another one of its kind stays', () => {
    const minutes = [99, 60].map((max) => ({ id: `minutes:${max}` as const, kind: 'minutes' as const, max }));
    const both = answer({ conditions: [...minutes, { id: 'lesser_known', kind: 'less_known' }], limits: ['runtime', 'minutes:99', 'minutes:60', 'lesser_known', 'familiarity'] });
    for (const row of ['Without the typed limit of 99 min', 'Without the typed limit of 60 min', 'Without the length in the limits', t.nothingFits.typedLesserKnown, t.nothingFits.formLesserKnown]) expect(both).toContain(row);
    for (const row of [t.nothingFits.runtime, t.nothingFits.lesserKnown]) expect(both).not.toContain(row);
    const kids = answer({ limits: ['company', 'form_company'] });
    for (const row of [t.nothingFits.typedCompany, t.nothingFits.formCompany]) expect(kids).toContain(row);
    expect(kids).not.toContain('>Without kids<');
    for (const one of ['company', 'form_company'] as const) expect(answer({ limits: [one] })).toContain('Without kids');
    expect(answer({ limits: ['runtime'] })).toContain('Any length');
    expect(answer({ limits: ['familiarity'] })).toContain('Include better-known films');
  });

  it('says that the countries are not read yet, with the way to go on without them', () => {
    const html = answer({ conditions: [{ id: 'country_out:US', kind: 'country_out', codes: ['US'], names: ['the United States'] }], notReady: ['country_out:US'], limits: ['country_out:US'] });
    expect(html).toContain(`>${t.nothingFits.notReady}</h3>`);
    expect(html).toContain('data-testid="without-country_out:US"');
  });
});

describe('the open film', () => {
  it('is the first one: the other cards are in the page and hidden, and a row names all five', () => {
    const html = render({ items: range(1, 5) });
    expect(html.match(/<li[^>]*>/g)!.map((li) => li.includes('hidden'))).toEqual(expect.arrayContaining([false, true]));
    expect(html.match(/<li hidden="">/g)).toHaveLength(4);
    expect(html.match(/class="card-scene"/g)).toHaveLength(1);
    const thumbs = [...html.matchAll(/<button[^>]*class="pick-thumb"[^>]*>/g)].map((m) => m[0]);
    expect(thumbs.map((b) => b.match(/aria-label="([^"]*)"/)?.[1])).toEqual(range(1, 5).map((p) => p.film.title));
    expect(thumbs.map((b) => b.includes('aria-current="true"'))).toEqual([true, false, false, false, false]);
  });

  it('has no row when it is the only film', () => {
    expect(render({ items: range(1, 1) })).not.toContain('pick-thumbs');
  });
});

describe('pages of picks', () => {
  it('offers five more under a full first page, with no page line', () => {
    const html = render({ items: range(1, 5), more: true });
    expect(html).toMatch(/<button[^>]*data-testid="more-picks">Show five more</);
    expect(html.indexOf('more-picks')).toBeGreaterThan(html.indexOf('data-testid="pick-thumbs"'));
    expect(html).not.toContain('picks-page');
    expect(html).not.toContain('picks-restart');
    expect(html).toMatch(/<ol class="card-list" start="1"/);
  });

  it('says how many films a short first page shows, with no next page', () => {
    const html = render({ items: range(1, 3), more: false });
    expect(html).not.toContain('more-picks');
    const line = html.slice(html.indexOf('data-testid="short-set"'), html.indexOf('</p>', html.indexOf('data-testid="short-set"')));
    expect(line.replace(/<[^>]*>/g, '')).toContain('Only 3 films here meet all your limits.');
    expect(render({ items: range(1, 1) })).toContain('Only 1 film here meets all your limits.');
    expect(render({ items: range(1, 5) })).not.toContain('short-set');
  });

  it.each([
    ['a word the catalogue does not know', { unknown: ['on Netflix'] }],
    ['a phrase that was left out', { dropped: [{ phrase: 'newer', reason: 'needs_film' as const }] }],
  ])('h14: claims only the limits that were used beside %s', (_, understood) => {
    const pages = [render({ items: range(1, 3), understood }), render({ items: range(6, 6), page: 2, understood }), render({ items: [], page: 2, understood })];
    expect(pages[0]).toContain('Only 3 films here meet the limits CineMatch used.');
    expect(pages[1]).toContain('1 more film meets the limits CineMatch used.');
    expect(pages[2]).toContain('No more films meet the limits CineMatch used.');
    for (const html of pages) expect(html).not.toContain('all your limits');
  });

  it('says how many films fit the mood with kids of a page filled from close moods, on the first page only', () => {
    const html = render({ items: range(1, 5), understood: { company: 'kids', moodId: 'scary', kidsFill: { fit: 1, moods: ['dark_gritty'] } } });
    expect(html).toContain(`data-testid="kids-fill">${t.tonight.kidsFill(1, true)}<`);
    expect(t.tonight.kidsFill(3, true)).toBe('Only 3 films fit this mood with kids. Close ones follow.');
    // No film that follows fits a close mood.
    expect(render({ items: range(1, 5), understood: { company: 'kids', moodId: 'scary', kidsFill: { fit: 0, moods: [] } } })).toContain('No film fits this mood with kids. Other films for kids follow.');
    expect(html.indexOf('kids-fill')).toBeGreaterThan(html.indexOf('data-testid="pick-thumbs"'));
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

  it('says how many more films a short last page shows', () => {
    const html = render({ items: range(11, 12), page: 3, more: false });
    expect(html).toContain('Picks 11–12 for this request');
    expect(html).toContain('data-testid="short-set">2 more films meet all your limits.<');
    expect(html).not.toContain('more-picks');
  });

  it('offers less widely known films under the picks only when the answer says so', () => {
    const html = render({ items: range(1, 5), understood: { offerLessKnown: true } });
    expect(html.slice(html.indexOf('data-testid="less-known-offer"')).replace(/<[^>]*>/g, '')).toContain('Know these already? Show less widely known films.');
    expect(render({ items: range(1, 5) })).not.toContain('less-known-offer');
  });

  it('says when no film is left, with the way back', () => {
    const html = render({ items: [], page: 2, understood: { limits: ['genres'] } });
    expect(html).toContain(`data-testid="no-more">${t.tonight.noMore('all your limits')}<`);
    expect(html).toContain('No more films meet all your limits.');
    expect(html).toContain('data-testid="without-genres"');
    expect(html).toContain('data-testid="picks-restart"');
    expect(html).not.toContain('data-testid="empty"');
  });

  it('keeps the chips and the words that were not used over the end of the list', () => {
    const around = { unread: 'Not used: on Netflix', notes: 'Without romance' };
    const html = render({ items: [], page: 2, understood: { limits: ['genre_out:romance'] }, around });
    for (const line of Object.values(around)) expect(html.indexOf(line), line).toBeGreaterThan(-1);
    expect(html.indexOf(around.notes)).toBeLessThan(html.indexOf('data-testid="no-more"'));
  });
});

describe('a request that failed', () => {
  it('keeps the last good cards under the message, with "Try again"', () => {
    const html = render({ items: range(1, 5), more: true, failed: 'request' });
    expect(html).toMatch(/role="alert"[^>]*data-testid="picks-error"/);
    expect(html).toContain(t.tonight.failed);
    expect(html.indexOf('picks-error')).toBeLessThan(html.indexOf('Film 1'));
    expect(html.match(/data-testid="film-card"/g)).toHaveLength(5);
  });

  it('puts the message of a next page where it was asked for, under the films', () => {
    const html = render({ items: range(1, 5), more: true, failed: 'page' });
    expect(html.indexOf('picks-error')).toBeGreaterThan(html.indexOf('data-testid="pick-thumbs"'));
    expect(html.indexOf('picks-error')).toBeLessThan(html.indexOf('more-picks'));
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

  it('shows the cards on the page, not the answer that first filled it', () => {
    const items = range(1, 5);
    const html = render({ request: { moodId: 'cozy' }, items, shown: [items[0]!, pick(9), ...items.slice(2)] });
    expect(html).toContain('Film 9<');
    expect(html).not.toContain('Film 2<');
    expect(html.indexOf('Film 9')).toBeLessThan(html.indexOf('Film 3'));
  });
});

describe('the message over the film that took a slot', () => {
  it('names the film that left, its title marked', () => {
    const { text, mark } = outOfPicks('Heat');
    expect(text).toBe('Heat is out of these picks.');
    expect(text.slice(mark!.start, mark!.start + mark!.length)).toBe('Heat');
  });
});
