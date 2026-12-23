import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.ts';
import type { FilmView } from '../../server/films.ts';
import type { Pick } from '../../server/recommend-service.ts';
import { FilmCard } from '../FilmCard.tsx';
import { PickList } from '../PickList.tsx';

const film = (over: Partial<FilmView> = {}): FilmView => ({
  id: 'Q1',
  title: 'The Apartment',
  year: 1960,
  runtimeMin: 125,
  genres: ['romance', 'comedy', 'drama'],
  primaryGenre: 'romance',
  excerpt: 'A clerk lends his flat to his bosses.',
  wikipediaUrl: 'https://en.wikipedia.org/wiki/The_Apartment',
  directors: ['Billy Wilder'],
  criticScore: 0.94,
  awardWins: 6,
  ...over,
});

const card = (f: FilmView, why?: string) => renderToStaticMarkup(createElement(FilmCard, { film: f, why, reasons: ['94% critic score, 6 award wins'], actions: null }));

/** The opening tag of the element that carries `testId`. */
const tagOf = (html: string, testId: string) => html.match(new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`))?.[0] ?? '';

describe('the compact film card', () => {
  it('shows the year, the runtime and one genre: the primary genre', () => {
    const html = card(film());
    expect(html).toContain('<p class="card-meta">1960 · 125 min · Romance</p>');
    expect(html).not.toContain('Comedy');
  });

  it('shows Animation for an animated film, whatever its primary genre', () => {
    const html = card(film({ title: 'The Lion King', genres: ['music', 'animation', 'family', 'drama'], primaryGenre: 'music' }));
    expect(html).toContain('<p class="card-meta">1960 · 125 min · Animation</p>');
    expect(html).not.toContain('Music');
    expect(card(film({ primaryGenre: null, genres: ['comedy', 'animation'] }))).toContain('1960 · 125 min · Animation<');
  });

  it('falls back to the first genre when the film has no primary genre, and to none when it has neither', () => {
    expect(card(film({ primaryGenre: null, genres: ['comedy', 'drama'] }))).toContain('1960 · 125 min · Comedy<');
    expect(card(film({ primaryGenre: null, genres: [] }))).toContain('<p class="card-meta">1960 · 125 min</p>');
  });

  it('marks a fresh film beside its year, and no other film', () => {
    expect(card(film({ year: 2026, fresh: true }))).toContain('<p class="card-meta">2026 · Fresh · 125 min · Romance</p>');
    expect(card(film())).not.toContain(t.card.fresh);
  });

  it('shows the reason line, named for assistive tech, and leaves it out when there is none', () => {
    const html = card(film(), 'Close to Sabrina, which you loved.');
    expect(html).toContain(`data-testid="film-why"><span class="visually-hidden">${t.card.whyIntro}</span>Close to Sabrina, which you loved.</p>`);
    expect(card(film())).not.toContain('film-why');
  });

  it('opens the details from a More button that names the film and points at them', () => {
    const html = card(film());
    const more = tagOf(html, 'card-more');
    expect(more).toContain('aria-expanded="false"');
    expect(more).toContain('aria-controls="card-details-Q1"');
    expect(html).toContain(`${t.card.more}</span><span class="visually-hidden">${t.card.aboutTitle('The Apartment')}</span>`);
    const details = tagOf(html, 'card-details');
    expect(details).toContain('id="card-details-Q1"');
    expect(details).toContain('hidden=""');
    expect(details).toContain(`aria-label="${t.card.moreAbout('The Apartment')}"`);
  });

  it('keeps the reasons, the plot and the source in the details', () => {
    const html = card(film());
    const details = html.slice(html.indexOf('data-testid="card-details"'));
    expect(details).toContain('94% critic score, 6 award wins');
    expect(details).toContain('A clerk lends his flat to his bosses.');
    expect(details).toContain(t.card.fromWikipedia);
    expect(html.indexOf('A clerk lends')).toBeGreaterThan(html.indexOf('card-details'));
  });

  it('has a heading that can take the focus, and no genre pills or pick number', () => {
    const html = card(film());
    expect(html).toContain('<h3 class="card-title" id="film-Q1" tabindex="-1">The Apartment</h3>');
    expect(html).not.toMatch(/card-genres|card-kicker|card-index/);
  });
});

describe('a pick card', () => {
  const pick: Pick = { film: film(), why: 'Light tone and slow pace.', whyKey: 'feel:tone-low+pace-low', reasons: ['A reason'], score: 1, onList: false };
  const html = renderToStaticMarkup(
    createElement(PickList, {
      view: {
        status: 'done',
        request: { moodId: 'cozy' },
        data: { requestId: 'r1', items: [pick], understood: { company: 'solo' }, engineVersion: 'e', catalogVersion: 'c' },
        items: [{ ...pick, requestId: 'r1' }],
        page: 1,
        more: false,
        refreshing: false,
      },
      idle: '',
      onRefresh: async () => true,
      onMore: async () => true,
      onRestart: async () => true,
      onReplace: async () => null,
      onRestore: () => false,
    }),
  );
  const row = html.slice(html.indexOf('class="card-actions"'), html.indexOf('data-testid="card-details"'));
  const details = html.slice(html.indexOf('data-testid="card-details"'));

  it('has Add to list, Not this and More in its row', () => {
    expect(row).toContain('data-action="watchlist"');
    expect(row).toContain('data-action="not_this"');
    expect(row).toContain('data-testid="card-more"');
    expect(row).not.toContain('data-action="hide"');
    expect(row).not.toContain('rating-choice');
  });

  it('keeps the rating and Hide in the closed details', () => {
    expect(details).toContain('data-testid="rating-choice"');
    expect(details).toContain(t.rating.prompt);
    expect(details).toContain('data-action="hide"');
  });
});
