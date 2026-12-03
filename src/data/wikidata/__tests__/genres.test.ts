import { asc } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { openDb } from '../../../db/client.ts';
import { film } from '../../../db/schema.ts';
import { readStep } from '../../setup-state.ts';
import type { Row, WikidataClient } from '../client.ts';
import { filmGenres, LIVE_ACTION_ANIMATED } from '../genres.ts';
import { genreClosure } from '../ingest.ts';
import { recomputeGenres } from '../recompute.ts';

const ACTION = 'Q188473';
const ADVENTURE = 'Q319221';
const COMEDY = 'Q157443';
const ANIMATED = 'Q202866';
const COMPUTER_ANIMATED = 'Q1520000';

/** The closure rows of a few genres (plus `extra`), and which items are typed an animated film. */
function client(animated: string[] = [], extra: Row[] = []): WikidataClient & { queries: string[] } {
  const queries: string[] = [];
  const closure: Row[] = [
    ...extra,
    { genre: ACTION, root: ACTION },
    { genre: ADVENTURE, root: ADVENTURE },
    { genre: COMEDY, root: COMEDY },
    { genre: ANIMATED, root: ANIMATED },
    { genre: COMPUTER_ANIMATED, root: ANIMATED },
    { genre: LIVE_ACTION_ANIMATED, root: ANIMATED },
  ];
  return {
    queries,
    stats: { requests: 0, cacheHits: 0, rateLimited: 0 },
    async query(q) {
      queries.push(q);
      if (q.includes('VALUES ?root')) return closure;
      if (q.includes('VALUES ?animatedClass')) return animated.filter((id) => q.includes(`wd:${id} `) || q.includes(`wd:${id} }`)).map((film) => ({ film }));
      throw new Error(`unexpected query: ${q.slice(0, 80)}`);
    },
  };
}

describe('animation as a format flag', () => {
  it('gives live-action/animated no animation bucket', async () => {
    const closure = await genreClosure(client());
    expect(filmGenres([LIVE_ACTION_ANIMATED, ACTION, ADVENTURE], closure, false)).toEqual({ genreBuckets: ['action', 'adventure'], primaryGenre: 'action' });
  });

  it('sets animation from the class, and the primary genre from the other genres', async () => {
    const closure = await genreClosure(client());
    expect(filmGenres([COMEDY], closure, true)).toEqual({ genreBuckets: ['animation', 'comedy'], primaryGenre: 'comedy' });
    expect(filmGenres([COMPUTER_ANIMATED, COMEDY], closure, false)).toEqual({ genreBuckets: ['animation', 'comedy'], primaryGenre: 'comedy' });
  });

  it('makes animation the primary genre only when no other bucket has a vote, also from the class alone', async () => {
    const closure = await genreClosure(client());
    expect(filmGenres([ANIMATED], closure, false)).toEqual({ genreBuckets: ['animation'], primaryGenre: 'animation' });
    expect(filmGenres([], closure, true)).toEqual({ genreBuckets: ['animation'], primaryGenre: 'animation' });
    expect(filmGenres([LIVE_ACTION_ANIMATED], closure, false)).toEqual({ genreBuckets: [], primaryGenre: null });
  });
});

describe('the genres step', () => {
  it('recomputes only films with the animation bucket and listed films, and saves the genre tree it used', async () => {
    const h = await openDb('memory:');
    try {
      const row = (id: string, genreQids: string[], genreBuckets: string[], primaryGenre: string | null) => ({ id, title: id, genreQids, genreBuckets, primaryGenre });
      await h.db.insert(film).values([
        row('Q1', [LIVE_ACTION_ANIMATED, ACTION, ADVENTURE], ['action', 'adventure', 'animation'], 'animation'),
        row('Q2', [COMEDY], ['comedy'], 'comedy'),
        row('Q3', [ACTION, COMEDY], ['action'], 'action'),
        row('Q4', [COMEDY], ['comedy'], 'comedy'),
        row('Q5', [], ['animation'], 'animation'),
      ]);
      const stub = client(['Q2', 'Q4', 'Q5']);
      const r = await recomputeGenres(h.db, stub, { listed: ['Q2', 'Q900000009'], now: new Date('2026-12-03T00:00:00Z') });
      expect(r).toEqual({ films: 3, changed: 2, primaryFromAnimation: 1, primaryFromOther: 0, animatedClass: 2, movedGenres: null });
      const after = await h.db.select({ id: film.id, b: film.genreBuckets, p: film.primaryGenre }).from(film).orderBy(asc(film.id));
      expect(after).toEqual([
        { id: 'Q1', b: ['action', 'adventure'], p: 'action' },
        { id: 'Q2', b: ['animation', 'comedy'], p: 'comedy' },
        // Out of scope: no animation bucket and not listed, so the build values stay.
        { id: 'Q3', b: ['action'], p: 'action' },
        { id: 'Q4', b: ['comedy'], p: 'comedy' },
        { id: 'Q5', b: ['animation'], p: 'animation' },
      ]);
      expect(stub.queries.some((q) => q.includes('wd:Q3 ') || q.includes('wd:Q4 '))).toBe(false);
      const step = await readStep(h.db, 'genres');
      expect(step).toMatchObject({ status: 'done', counts: { films: 3, changed: 2, closure_date: '2026-12-03', moved_genres: 'first run' } });
      expect((step!.cursor as { closure: { genres: Record<string, string[]> } }).closure.genres[COMPUTER_ANIMATED]).toEqual(['animation']);

      const later = await recomputeGenres(h.db, client(['Q2', 'Q5'], [{ genre: 'Q3327002', root: 'Q17013749' }]));
      expect(later).toMatchObject({ changed: 0, movedGenres: 1 });
    } finally {
      await h.close();
    }
  }, 60_000);
});
