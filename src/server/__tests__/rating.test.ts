import { describe, expect, it } from 'vitest';
import { levelKind, ratingLevel, seriesLevel, SERIES_LEVEL_RATING } from '../rating.ts';

describe('rating levels', () => {
  it('stores Loved it as love, It was OK as seen and Not for me as dislike', () => {
    expect([levelKind('loved'), levelKind('ok'), levelKind('not_for_me')]).toEqual(['love', 'seen', 'dislike']);
  });

  it('reads stored film reactions, old 1-10 ratings in bands', () => {
    expect(ratingLevel('love', null)).toBe('loved');
    expect(ratingLevel('love', 9)).toBe('loved');
    expect(ratingLevel('dislike', null)).toBe('not_for_me');
    expect(ratingLevel('seen', null)).toBe('ok');
    expect([5, 6, 7].map((r) => ratingLevel('seen', r))).toEqual(['ok', 'ok', 'ok']);
    expect([8, 9, 10].map((r) => ratingLevel('seen', r))).toEqual(['loved', 'loved', 'loved']);
    expect([1, 2, 3, 4].map((r) => ratingLevel('seen', r))).toEqual(['not_for_me', 'not_for_me', 'not_for_me', 'not_for_me']);
  });

  it('gives no level to a kind that rates nothing', () => {
    for (const kind of ['watched', 'watchlist', 'watch_now', 'not_this', 'hide', 'not_seen'] as const) expect(ratingLevel(kind, null)).toBeNull();
  });

  it('stores series levels as 9, 6 and 3 and reads series ratings in bands, null as seen and not rated', () => {
    expect(SERIES_LEVEL_RATING).toEqual({ loved: 9, ok: 6, not_for_me: 3 });
    expect([10, 8, 7, 5, 4, 1].map(seriesLevel)).toEqual(['loved', 'loved', 'ok', 'ok', 'not_for_me', 'not_for_me']);
    expect(seriesLevel(null)).toBeNull();
  });
});
