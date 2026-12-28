import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.ts';
import type { FilmView } from '../../server/films.ts';
import type { Pick } from '../../server/recommend-service.ts';
import { filmFacts } from '../film-label.ts';
import { FilmCard, type CardControls } from '../FilmCard.tsx';
import { FilmDetail } from '../FilmDetail.tsx';
import { FilmImagesProvider, TmdbLogoProvider } from '../film-image.ts';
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

const idle: CardControls = { listed: false, seen: false, level: null, busy: false, onList() {}, onSeen() {}, onNotThis() {}, onRate() {}, onHide() {} };
/** The card as text; a space that keeps a fact whole reads as any other. */
const card = (f: FilmView, over: Partial<ComponentProps<typeof FilmCard>> = {}) =>
  renderToStaticMarkup(createElement(FilmCard, { film: f, reasons: ['94% critic score, 6 award wins'], controls: idle, ...over })).replaceAll('\u00a0', ' ');

/** The opening tag of the element that carries `testId`. */
const tagOf = (html: string, testId: string) => html.match(new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`))?.[0] ?? '';

describe('the film card', () => {
  const look = { tone: 1, pace: 2, intensity: 2, complexity: 2 };

  it('reads in the order title, facts, reason, actions, detail', () => {
    const html = card(film({ look }), { why: 'A good match.' });
    const order = ['>The Apartment</h3>', '1960 · 125 min · Romance', 'A good match.', t.actions.watchlist, t.actions.seen, t.actions.notThis, t.detail.feels].map((text) => html.indexOf(text));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(html).not.toContain('Comedy');
    expect(html).not.toMatch(/cover|<img/);
  });

  it('gives a title of more than 11 letters the smaller size', () => {
    expect(card(film({ title: 'Roman Holid' }))).toContain('class="card-name"');
    expect(card(film({ title: 'Roman Holida' }))).toContain('class="card-name card-name-long"');
  });

  it('shows Animation for an animated film, whatever its primary genre', () => {
    const html = card(film({ title: 'The Lion King', genres: ['music', 'animation', 'family', 'drama'], primaryGenre: 'music' }));
    expect(html).toContain('1960 · 125 min · Animation<');
    expect(html).not.toContain('Music');
  });

  it('falls back to the first genre when the film has no primary genre, and to none when it has neither', () => {
    expect(card(film({ primaryGenre: null, genres: ['comedy', 'drama'] }))).toContain('1960 · 125 min · Comedy<');
    expect(card(film({ primaryGenre: null, genres: [] }))).toContain('<span>1960 · 125 min</span>');
  });

  it('keeps each fact whole and leaves out the ones nobody knows', () => {
    expect(filmFacts(film({}))).toBe('1960 ·\u00a0125\u00a0min ·\u00a0Romance');
    expect(filmFacts(film({ runtimeMin: null }))).toBe('1960 ·\u00a0Romance');
  });

  it('marks a fresh film, and no other film', () => {
    expect(card(film({ year: 2026, fresh: true }))).toContain('<span>2026 · 125 min · Romance</span><span class="card-fresh">Fresh</span>');
    expect(card(film())).not.toContain(t.card.fresh);
  });

  it('shows the reason line with its film title in bold, and leaves it out when there is none', () => {
    const html = card(film(), { why: 'Close to Sabrina, which you loved.', whyTitle: { start: 9, length: 7 } });
    expect(html).toContain(`data-testid="film-why"><span class="visually-hidden">${t.card.whyIntro}</span>Close to <strong>Sabrina</strong>, which you loved.</p>`);
    expect(card(film())).not.toContain('film-why');
  });

  it('starts with the details open, under a button that names the film and points at them', () => {
    const html = card(film());
    const more = tagOf(html, 'card-more');
    expect(more).toContain('aria-expanded="true"');
    expect(more).toContain('aria-controls="card-details-Q1"');
    expect(html).toContain(`${t.card.less}</span><span class="visually-hidden">${t.card.aboutTitle('The Apartment')}</span>`);
    const details = tagOf(html, 'card-details');
    expect(details).toContain('id="card-details-Q1"');
    expect(details).not.toContain('hidden');
    expect(details).toContain(`aria-label="${t.card.moreAbout('The Apartment')}"`);
    expect(html).toContain('id="film-Q1" tabindex="-1">The Apartment</h3>');
  });

  it('shows the rating in place of the actions once the film is rated, one rating control on the card', () => {
    const html = card(film(), { controls: { ...idle, seen: true, level: 'loved' } });
    expect(html.match(/data-testid="rating-choice"/g)).toHaveLength(1);
    expect(html).not.toContain('data-action="watchlist"');
    expect(html).toContain(`data-action="not_seen">${t.actions.notSeen}<`);
    expect(html).not.toContain(t.detail.seen);
  });

  it('offers the three ratings, none chosen, and "Not seen" for a film marked as seen', () => {
    const html = card(film(), { controls: { ...idle, seen: true } });
    expect(html.match(/data-testid="rating-choice"/g)).toHaveLength(1);
    expect(html).not.toContain('aria-checked="true"');
    expect(html).not.toContain('data-action="watchlist"');
    expect(html).toContain(`data-action="not_seen">${t.actions.notSeen}<`);
  });

  it('shows a failure in the row as an alert with a way to try again, and a change silently', () => {
    const failed = card(film(), { message: { id: 1, text: t.actions.failed, tone: 'error', onRetry() {} } });
    expect(failed).toContain(`<p role="alert">${t.actions.failed}</p>`);
    expect(failed).toContain(`data-action="retry">${t.actions.tryAgain}<`);
    const changed = card(film(), { message: { id: 2, text: t.actions.removedHere, onUndo() {} } });
    expect(changed).toContain(`<p>${t.actions.removedHere}</p>`);
    expect(changed).toContain(`data-action="undo">${t.actions.undo}<`);
  });
});

describe('the detail of a film', () => {
  const light = { tone: 0.2, pace: 0.5, intensity: 0.8, complexity: 0 };
  const detail = (over: Partial<ComponentProps<typeof FilmDetail>> = {}) => renderToStaticMarkup(createElement(FilmDetail, { film: film({ look: { tone: 2, pace: 3, intensity: 4, complexity: 1 } }), ...over }));

  it('lists the reasons the card does not show already', () => {
    const html = detail({ reasons: ['Shown line.', 'Another reason.'], shownReason: 'Shown line.' });
    expect(html).toContain('<li>Another reason.</li>');
    expect(html).not.toContain('Shown line.');
    expect(detail({ reasons: ['Shown line.'], shownReason: 'Shown line.' })).not.toContain(t.detail.why);
  });

  it('draws four scales of five steps, one step filled in each, and says them in words', () => {
    const html = detail();
    expect(html.match(/class="feel-step[ "]/g)).toHaveLength(20);
    expect(html.match(/feel-step is-film/g)).toHaveLength(4);
    expect(html).toContain('>Tone: light, step 2 of 5.<');
    expect(html).toContain('>Story: easy to follow, step 1 of 5.<');
    expect(html).not.toContain(t.detail.lovedFilms);
  });

  it('marks the average of the loved films, with a legend', () => {
    const html = detail({ lovedAxes: { ...light, tone: 0.5 } });
    expect(html).toContain('>Tone: light, step 2 of 5. Films you loved: step 3 of 5.<');
    // One mark on each scale and one in the legend.
    expect(html.match(/class="feel-loved"/g)).toHaveLength(5);
    expect(html).toContain(t.detail.lovedFilms);
  });

  it('keeps the plot, the facts and the source, and leaves out what is not known', () => {
    const html = detail();
    expect(html).toContain('A clerk lends his flat to his bosses.');
    expect(html).toContain('<dt>Director</dt><dd>Billy Wilder</dd>');
    expect(html).toContain('<dt>Critics</dt><dd>94% liked it</dd>');
    expect(html).toContain('<dt>Awards</dt><dd>6 wins</dd>');
    expect(html).toContain(t.card.readMore);
    const bare = renderToStaticMarkup(createElement(FilmDetail, { film: film({ excerpt: null, wikipediaUrl: null, directors: [], criticScore: null, awardWins: 0 }) }));
    expect(bare).not.toContain('detail-section');
    expect(bare).toMatch(/^<p class="card-source"><a[^>]*data-testid="films-like-this"[^>]*href="\/\?like=Q\w+"/);
  });

  it('credits a TMDB rating in words, and with the logo only where its file is in place', () => {
    const rated = createElement(FilmDetail, { film: film({ tmdb: { voteAverage: 7.4, voteCount: 1200 } }) });
    const words = renderToStaticMarkup(rated);
    expect(words).toContain(t.card.tmdbCredit);
    expect(words).not.toContain('<img');
    expect(renderToStaticMarkup(createElement(TmdbLogoProvider, { value: true }, rated))).toContain('<img src="/tmdb-logo.svg"');
  });

  it('has the poster beside the facts only with film images on and a film that has one', () => {
    const about = (on: boolean, images?: FilmView['images']) => renderToStaticMarkup(createElement(FilmImagesProvider, { value: on }, createElement(FilmDetail, { film: film({ images }) })));
    const plain = about(false);
    expect(plain).not.toMatch(/detail-about|detail-poster/);
    expect(about(false, { poster: 'aa', backdrop: 'bb' })).toBe(plain);
    expect(about(true, { backdrop: 'bb' })).toBe(plain);
    expect(renderToStaticMarkup(createElement(FilmImagesProvider, { value: true }, createElement(FilmDetail, { film: film({ images: { poster: 'aa' } }), poster: false })))).toBe(plain);
    const html = about(true, { poster: 'aa' });
    const order = ['data-testid="detail-poster"', 'A clerk lends his flat to his bosses.', '<dt>Director</dt>', 'data-testid="films-like-this"'].map((part) => html.indexOf(part));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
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
      onRetry: async () => true,
      onMore: async () => true,
      onRestart: async () => true,
      onReplace: async () => null,
      onRestore: () => false,
    }),
  );
  const row = html.slice(html.indexOf('class="card-actions"'), html.indexOf('data-testid="card-details"'));
  const details = html.slice(html.indexOf('data-testid="card-details"'));

  it('has its three actions in the row', () => {
    for (const action of ['watchlist', 'not_this', 'seen']) expect(row).toContain(`data-action="${action}"`);
    expect(row).not.toContain('data-action="hide"');
    expect(row).not.toContain('rating-choice');
  });

  it('keeps the rating and Hide in the details', () => {
    expect(details).toContain(t.detail.seen);
    expect(details).toContain('data-testid="rating-choice"');
    expect(details).toContain('data-action="hide"');
  });
});
