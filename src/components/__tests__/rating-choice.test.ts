import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { RatingLevel } from '../../server/rating.ts';
import { ratingRequest } from '../feedback-client.ts';
import { nextLevel, RatingChoice } from '../RatingChoice.tsx';
import { seriesRatingBody } from '../SeriesCard.tsx';
import { levelOf, storedRating } from '../useRatings.ts';

const render = (value: RatingLevel | null) => renderToStaticMarkup(createElement(RatingChoice, { title: 'Arrival', value, onChange: () => {} }));
/** The attributes of each level button, in order. */
const radios = (html: string) => [...html.matchAll(/<button[^>]*>/g)].map(([tag]) => ({ level: /data-level="(\w+)"/.exec(tag)?.[1], checked: /aria-checked="(\w+)"/.exec(tag)?.[1], tab: /tabindex="(-?\d)"/.exec(tag)?.[1] }));

describe('the rating control', () => {
  it('clears the rating on a tap on the checked level and moves to any other level', () => {
    expect(nextLevel('loved', 'loved')).toBeNull();
    expect(nextLevel('loved', 'ok')).toBe('ok');
    expect(nextLevel(null, 'not_for_me')).toBe('not_for_me');
  });

  it('is a labelled radio group of three levels with the chosen one checked and in the tab order', () => {
    const html = render('ok');
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain('aria-label="Your rating of Arrival"');
    expect(html).toContain('data-testid="rating-choice"');
    expect(radios(html)).toEqual([
      { level: 'loved', checked: 'false', tab: '-1' },
      { level: 'ok', checked: 'true', tab: '0' },
      { level: 'not_for_me', checked: 'false', tab: '-1' },
    ]);
    expect(html).toContain('>Loved it<');
    expect(html).toContain('>It was OK<');
    expect(html).toContain('>Not for me<');
    // The word says the level; the icon beside it is not read out.
    expect(html.match(/<svg[^>]*aria-hidden="true"/g)).toHaveLength(3);
  });

  it('puts the first level in the tab order when nothing is checked', () => {
    expect(radios(render(null)).map((r) => [r.checked, r.tab])).toEqual([
      ['false', '0'],
      ['false', '-1'],
      ['false', '-1'],
    ]);
  });

  it('saves a film level as its kind with no rating, and clears it by taking the film off the history', () => {
    expect(ratingRequest('Q1', 'loved')).toEqual({ method: 'POST', body: { filmId: 'Q1', kind: 'love' } });
    expect(ratingRequest('Q1', 'ok')).toEqual({ method: 'POST', body: { filmId: 'Q1', kind: 'seen' } });
    expect(ratingRequest('Q1', 'not_for_me', { requestId: 'r' })).toEqual({ method: 'POST', body: { filmId: 'Q1', kind: 'dislike', requestId: 'r' } });
    expect(ratingRequest('Q1', null)).toEqual({ method: 'DELETE', body: { filmId: 'Q1', list: 'history' } });
  });

  it('saves a series level as 9, 6 or 3, and clears it with null', () => {
    expect(seriesRatingBody('Q2', 'loved')).toEqual({ seriesId: 'Q2', rating: 9 });
    expect(seriesRatingBody('Q2', 'ok')).toEqual({ seriesId: 'Q2', rating: 6 });
    expect(seriesRatingBody('Q2', 'not_for_me')).toEqual({ seriesId: 'Q2', rating: 3 });
    expect(seriesRatingBody('Q2', null)).toEqual({ seriesId: 'Q2', rating: null });
  });

  it('shows a stored film by its level, an old 1-10 rating by its band', () => {
    expect(levelOf(storedRating('seen', 7))).toBe('ok');
    expect(levelOf(storedRating('seen', 9))).toBe('loved');
    expect(levelOf(storedRating('seen', 2))).toBe('not_for_me');
    expect(levelOf(storedRating('love', null))).toBe('loved');
    expect(levelOf(storedRating('dislike', null))).toBe('not_for_me');
    expect(storedRating('watchlist', null)).toBeNull();
    expect(storedRating(null, null)).toBeNull();
  });
});
