import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.ts';
import { aboutSentence } from '../about-sentence.ts';
import { EMPTY_ABOUT, type AboutYou } from '../../server/about-answers.ts';
import type { Stats } from '../../server/stats.ts';
import { ratingShares, StatsView, type StatsLoad } from '../Stats.tsx';

const stats = (): Stats => ({
  seen: { films: 5, series: 1, episodes: 8 },
  time: { filmMinutes: 500, filmsMissingRuntime: 0, seriesMinutes: 240, seriesMissingTime: 0, totalMinutes: 740, estimated: true },
  levels: { films: { loved: 3, ok: 1, notForMe: 1 }, series: { loved: 0, ok: 1, notForMe: 0 } },
  rated: 6,
  mostLoved: [{ genre: 'drama', loved: 3, rated: 5 }],
  genres: [{ genre: 'drama', films: 5 }],
  directors: [{ id: 'D1', name: 'A Director', films: 2 }],
  actors: [{ id: 'A1', name: 'An Actor', films: 3 }],
  decades: [{ decade: 2000, films: 6 }], unknownYear: 0,
  timeline: [{ month: '2026-11', films: 6 }], timelineEarlier: 0, lowData: false,
  minimums: { favourites: 5, rated: 3, personFilms: 2 },
});
const render = (load: StatsLoad) => renderToStaticMarkup(createElement(StatsView, { load, onRetry: () => {} }));
const ready = (s = stats()) => render({ status: 'ready', about: null, stats: s, badges: [] });

describe('Stats formatting and screen', () => {
  it('reuses the starting-point sentence and edit link without a birth year', () => {
    const about: AboutYou = { ...EMPTY_ABOUT, lovedGenres: ['comedy'], neverGenres: ['thriller'] };
    const html = render({ status: 'ready', stats: stats(), badges: [], about });
    expect(html).toContain('<div data-testid="stats-about"><section class="about-summary"');
    expect(html).toContain(aboutSentence(about));
    expect(html).toContain('href="/onboarding?about=edit"');
    expect(html).toContain(t.aboutYou.edit);
    expect(html).not.toContain(t.age.label);
  });
  it('invites answers in both rated and empty states', () => {
    for (const rated of [0, 6]) {
      const html = ready({ ...stats(), rated });
      expect(html).toContain('data-testid="stats-about"');
      expect(html).toContain(t.aboutYou.inviteLead);
      expect(html).toContain(t.aboutYou.invite);
      expect(html).toContain('href="/onboarding?about=edit"');
    }
  });
  it('shows saved answers even before the first rating', () => {
    const about: AboutYou = { ...EMPTY_ABOUT, intensity: 'gentle' };
    const s = stats();
    const html = render({ status: 'ready', stats: { ...s, rated: 0, seen: { ...s.seen, films: 0 } }, badges: [], about });
    expect(html).toContain('data-testid="stats-empty"');
    expect(html).toContain(aboutSentence(about));
  });
  it('rounds whole shares without exceeding 100, including ties and zeros', () => {
    expect(ratingShares({ loved: 1, ok: 1, notForMe: 1 }).map((r) => r.percent)).toEqual([34, 33, 33]);
    for (let loved = 0; loved < 10; loved++) for (let ok = 0; ok < 10; ok++) for (let notForMe = 0; notForMe < 10; notForMe++) {
      const rows = ratingShares({ loved, ok, notForMe });
      expect(rows.reduce((sum, r) => sum + r.percent, 0)).toBe(loved + ok + notForMe ? 100 : 0);
      expect(rows.every((r) => Number.isInteger(r.percent))).toBe(true);
    }
  });
  it('invites rating on Taste when there are no ratings, even with watched unrated series', () => {
    const s = stats(); s.rated = 0; s.seen.films = 0;
    const html = ready(s);
    expect(html).toContain('data-testid="stats-empty"');
    expect(html).toContain(t.stats.emptyTitle);
    expect(html).toContain('href="/onboarding"');
    expect(html).toContain('Rate films you know');
    expect(html).not.toContain('data-testid="stats"');
  });
  it('shows the numbers of films seen without a rating, and no split of ratings', () => {
    const none = { loved: 0, ok: 0, notForMe: 0 };
    const html = ready({ ...stats(), rated: 0, levels: { films: none, series: none } });
    expect(html).toContain('data-testid="stat-films"');
    expect(html).not.toContain('data-testid="stats-film-ratings"');
    expect(html).not.toContain(t.stats.emptyTitle);
  });
  it('shows separate ordered film and series levels, counts and percentages', () => {
    const html = ready();
    expect(html).toContain('data-testid="stats-film-ratings"');
    expect(html).toContain('data-testid="stats-series-ratings"');
    expect(html).toContain('3 · 60%');
    expect(html).toContain('1 · 100%');
    expect([...html.matchAll(/data-level="([^"]+)"/g)].map((m) => m[1])).toEqual(['loved', 'ok', 'not_for_me', 'loved', 'ok', 'not_for_me']);
    for (const label of ['Loved it', 'It was OK', 'Not for me']) expect(html).toContain(label);
    expect(html).not.toMatch(/stats-histogram|stat-average|Best rated/);
  });
  it('keeps series-only ratings visible, with no empty-split line', () => {
    const s = stats(); s.seen.films = 0; s.levels.films = { loved: 0, ok: 0, notForMe: 0 }; s.rated = 1;
    expect(ready(s)).toContain('data-testid="stats-series-ratings"');
    expect(ready(s)).not.toContain(t.stats.emptyTitle);
  });
  it('shows no series split when no series is rated, and no empty-split line', () => {
    const s = stats(); s.seen.series = 0; s.levels.series = { loved: 0, ok: 0, notForMe: 0 };
    const html = ready(s);
    expect(html).toContain('data-testid="stats-film-ratings"');
    expect(html).not.toContain('stats-series-ratings');
    expect(html).not.toContain('Series ratings');
    expect(html).not.toContain(t.stats.emptyTitle);
  });
  it('hides most loved below five ratings, regardless of seen titles', () => {
    const s = stats(); s.rated = 4;
    expect(ready(s)).not.toContain('data-testid="stats-most-loved"');
    s.rated = 5;
    expect(ready(s)).toContain('data-testid="stats-most-loved"');
    expect(ready(s)).toContain('3/5 loved · 60%');
  });
  it('explains the per-genre threshold when no genre qualifies', () => {
    const s = stats(); s.mostLoved = [];
    expect(ready(s)).toContain('Rate at least 3 titles in a genre');
  });
  it('renders the flat favourites and retained time, decade and timeline payloads', () => {
    const html = ready();
    for (const id of ['stats-genres', 'stats-directors', 'stats-actors', 'stats-time-split', 'stats-decades', 'stats-timeline']) expect(html).toContain(`data-testid="${id}"`);
    expect(html).toContain('A Director'); expect(html).toContain('An Actor');
    expect(html).toContain('2000s'); expect(html).toContain('8 episodes');
    expect(html).toContain('Series time is an estimate');
  });
  it('shows the low-data prompt and hides seen favourites before their threshold', () => {
    const s = stats(); s.lowData = true; s.seen = { films: 1, series: 0, episodes: 0 }; s.rated = 1;
    expect(ready(s)).toContain('Rate 4 more titles');
    expect(ready(s)).not.toContain('data-testid="stats-genres"');
  });
  it('reuses badges in both states with capped progress and a Taste link', () => {
    const html = render({ status: 'ready', about: null, stats: stats(), badges: [
      { themeId: 'drama', kind: 'rated', count: 12, goal: 10, earned: true },
      { themeId: 'drama', kind: 'loved', count: 7, goal: 10, earned: false },
    ] });
    expect(html).toContain('data-earned="true"'); expect(html).toContain('data-earned="false"');
    expect(html).toContain('>10/10<'); expect(html).toContain('>7/10<');
    expect(html).toContain('data-testid="stats-earn-badges"');
    expect(html).toContain('Earn more badges on Taste');
  });
  it('announces loading and renders only two headline placeholders', () => {
    const html = render({ status: 'loading' });
    expect(html).toContain('role="status"');
    expect(html.match(/stat-tile skeleton/g)).toHaveLength(2);
    // The words take no room, and the summary has its place over the numbers.
    expect(html).toContain(`<p class="visually-hidden">${t.stats.loading}</p><div class="about-summary about-summary-loading" aria-hidden="true">`);
  });
  it('announces an error with a retry button', () => {
    const html = render({ status: 'error', message: t.stats.error });
    expect(html).toContain('role="alert"'); expect(html).toContain('Your stats did not load.');
    expect(html).toContain('<button'); expect(html).toContain('Try again');
  });
});
