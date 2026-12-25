import { describe, expect, it } from 'vitest';
import { buildProfile, type Reaction } from '../build-profile.ts';
import { withEarlierRatings, type EarlierRating } from '../profile.ts';

const vectors = new Map(['Q1', 'Q2', 'Q3'].map((id, i) => [id, Float32Array.from([1, i, i * i])]));
const none = (filmId: string): EarlierRating => ({ filmId, kind: null, rating: null });
const profileOf = (reactions: Reaction[], earlier: EarlierRating[] = []) => buildProfile(withEarlierRatings(reactions, earlier), vectors);

describe('the profile with earlier ratings', () => {
  const love = (filmId: string): Reaction => ({ filmId, kind: 'love', rating: null });
  const before = [love('Q1'), love('Q2')];

  it.each<[string, Reaction[], Reaction[], EarlierRating[]]>([
    ['a new rating', before, [...before, love('Q3')], [none('Q3')]],
    ['a changed rating', before, [...before, { filmId: 'Q1', kind: 'dislike' }], [{ filmId: 'Q1', kind: 'love', rating: null }]],
    ['a cleared rating', before, [love('Q2')], [{ filmId: 'Q1', kind: 'love', rating: null }]],
    ['an old 1-10 rating', [{ filmId: 'Q1', kind: 'seen', rating: 9 }], [{ filmId: 'Q1', kind: 'seen', rating: 9 }, love('Q1')], [{ filmId: 'Q1', kind: 'seen', rating: 9 }]],
    ['a rating of a film on the list', [{ filmId: 'Q3', kind: 'watchlist' }], [{ filmId: 'Q3', kind: 'watchlist' }, love('Q3')], [none('Q3')]],
    ['a rating of a film marked as seen', [{ filmId: 'Q3', kind: 'watched' }], [{ filmId: 'Q3', kind: 'watched' }, love('Q3')], [{ filmId: 'Q3', kind: 'watched', rating: null }]],
    ['a rating of a hidden film', [{ filmId: 'Q3', kind: 'hide' }], [{ filmId: 'Q3', kind: 'hide' }, love('Q3')], [none('Q3')]],
  ])('undoes %s', (_, earlier, now, record) => {
    expect(profileOf(now)).not.toEqual(profileOf(earlier));
    expect(profileOf(now, record)).toEqual(profileOf(earlier));
  });

  it('keeps a later reaction that is not a rating', () => {
    const hidden: Reaction = { filmId: 'Q1', kind: 'hide' };
    expect(profileOf([love('Q1'), { filmId: 'Q1', kind: 'dislike' }, hidden], [{ filmId: 'Q1', kind: 'love', rating: null }])).toEqual(profileOf([love('Q1'), hidden]));
  });
});
