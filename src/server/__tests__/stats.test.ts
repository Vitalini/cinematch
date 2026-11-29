import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import type { ReactionKind } from '../../db/schema.ts';
import { byTitle } from '../../engine/__tests__/fixture-source.ts';
import { formatDuration } from '../../i18n/index.ts';
import { handleReactionDelete, handleReactionPost, handleStats } from '../api.ts';
import { createPgSource } from '../candidates.ts';
import { createRuntime, type Runtime } from '../runtime.ts';
import { computeStats, MIN_RATED, type SeriesStatsRow, type StatsRow } from '../stats.ts';

const NOW = new Date('2026-11-25T12:00:00Z');
const NAMES = new Map([
  ['Q1', 'Ada Director'],
  ['Q2', 'Bo Director'],
  ['Q10', 'Cy Actor'],
  ['Q11', 'Di Actor'],
]);

let n = 0;
/** A seen film with defaults; `over` sets what a case is about. */
const row = (over: Partial<StatsRow> = {}): StatsRow => ({
  filmId: `Q${1000 + ++n}`,
  kind: 'seen',
  rating: null,
  seenAt: new Date('2026-11-01T00:00:00Z'),
  runtimeMin: 100,
  year: 2001,
  genres: ['drama'],
  directors: [],
  cast: [],
  ...over,
});
const stats = (rows: StatsRow[]) => computeStats(rows, NAMES, NOW);

/** A watched series with defaults. */
const seriesRow = (over: Partial<SeriesStatsRow> = {}): SeriesStatsRow => ({
  seriesId: `Q${5000 + ++n}`,
  rating: null,
  seenAt: new Date('2026-11-02T00:00:00Z'),
  startYear: 2008,
  genres: ['drama'],
  cast: [],
  episodesSeen: 10,
  minutes: 450,
  estimated: false,
  ...over,
});

describe('computeStats with series', () => {
  it('adds the series to the counts and to the total time, and flags estimates and unknown lengths', () => {
    const s = computeStats([row({ runtimeMin: 120 })], NAMES, NOW, [seriesRow({ minutes: 600, episodesSeen: 12, estimated: true }), seriesRow({ minutes: null, episodesSeen: null })]);
    expect(s.seen).toEqual({ films: 1, series: 2, episodes: 12 });
    expect(s.time).toEqual({ filmMinutes: 120, filmsMissingRuntime: 0, seriesMinutes: 600, seriesMissingTime: 1, totalMinutes: 720, estimated: true });
    expect(computeStats([row()], NAMES, NOW, [seriesRow()]).time.estimated).toBe(false);
  });

  it('spans films and series in ratings, genres, actors, decades and the timeline; directors stay films only', () => {
    const s = computeStats(
      [row({ rating: 8, genres: ['comedy'], cast: ['Q10'], directors: ['Q1'], year: 1999 }), row({ rating: 6, genres: ['comedy'], cast: ['Q10'], directors: ['Q1'] })],
      NAMES,
      NOW,
      [seriesRow({ rating: 10, genres: ['comedy'], cast: ['Q10', 'Q1'], startYear: 2008 })],
    );
    expect(s.rated).toBe(3);
    expect(s.mostLoved).toEqual([{ genre: 'comedy', loved: 2, rated: 3 }]);
    expect(s.genres[0]).toEqual({ genre: 'comedy', films: 3 });
    expect(s.actors[0]).toMatchObject({ name: 'Cy Actor', films: 3 });
    expect(s.directors).toEqual([expect.objectContaining({ name: 'Ada Director', films: 2 })]);
    expect(s.decades).toEqual([
      { decade: 1990, films: 1 },
      { decade: 2000, films: 2 },
    ]);
    expect(s.timeline.at(-1)).toEqual({ month: '2026-11', films: 3 });
  });

  it('counts series toward the favourites minimum, and series alone are not an empty profile', () => {
    expect(computeStats([], NAMES, NOW, [seriesRow(), seriesRow(), seriesRow(), seriesRow(), seriesRow()]).lowData).toBe(false);
    expect(computeStats([], NAMES, NOW, [seriesRow()]).seen).toEqual({ films: 0, series: 1, episodes: 10 });
  });
});

describe('computeStats', () => {
  it('counts seen, loved and disliked films and their time; a film with no runtime adds 0', () => {
    const s = stats([row({ runtimeMin: 120 }), row({ kind: 'love', runtimeMin: 95 }), row({ kind: 'dislike', runtimeMin: null }), row({ kind: 'watchlist' }), row({ kind: 'hide' }), row({ kind: 'not_seen' })]);
    expect(s.seen.films).toBe(3);
    expect(s.time).toEqual({ filmMinutes: 215, filmsMissingRuntime: 1, seriesMinutes: 0, seriesMissingTime: 0, totalMinutes: 215, estimated: false });
  });

  it('counts the three levels of films and series; an old 1-10 rating counts in its band', () => {
    // A re-rating reaches computeStats as one latest row: 9, not 7 and 9.
    const s = computeStats(
      [row({ kind: 'love' }), row({ rating: 9 }), row(), row({ rating: 6 }), row({ rating: 3 }), row({ kind: 'dislike' }), row({ kind: 'watchlist' })],
      NAMES,
      NOW,
      [seriesRow({ rating: 9 }), seriesRow({ rating: 6 }), seriesRow({ rating: 4 }), seriesRow()],
    );
    expect(s.levels).toEqual({ films: { loved: 2, ok: 2, notForMe: 2 }, series: { loved: 1, ok: 1, notForMe: 1 } });
    expect(s.rated).toBe(9);
  });

  it('ranks genres by count, and the most loved by loved share among genres with three rated titles', () => {
    const s = stats([
      row({ genres: ['comedy'], kind: 'love' }),
      row({ genres: ['drama', 'war'], kind: 'dislike' }),
      row({ genres: ['drama'], kind: 'love' }),
      row({ genres: ['drama', 'war'], kind: 'love' }),
      row({ genres: ['war'], rating: 9 }),
      row({ genres: ['horror'] }),
      row({ genres: ['horror'] }),
      row({ genres: ['horror'], kind: 'dislike' }),
    ]);
    expect(s.genres.map((g) => [g.genre, g.films])).toEqual([
      ['drama', 3],
      ['horror', 3],
      ['war', 3],
      ['comedy', 1],
    ]);
    // One loved comedy does not top the list: it has fewer than three ratings. Horror has none loved.
    // War's old 9/10 counts as loved; a tie goes by genre id.
    expect(s.mostLoved).toEqual([
      { genre: 'drama', loved: 2, rated: 3 },
      { genre: 'war', loved: 2, rated: 3 },
    ]);
    // A share beats a count: 2 of 3 loved ranks above 3 of 6.
    const kinds = (genre: string, list: ReactionKind[]) => list.map((kind) => row({ genres: [genre], kind }));
    const byShare = stats([...kinds('music', ['love', 'love', 'love', 'seen', 'seen', 'seen']), ...kinds('romance', ['love', 'love', 'seen'])]).mostLoved;
    expect(byShare.map((g) => g.genre)).toEqual(['romance', 'music']);
    for (const g of s.mostLoved) expect(g.rated).toBeGreaterThanOrEqual(MIN_RATED);
  });

  it('lists a person after two films; a person with no name is left out', () => {
    const s = stats([
      row({ directors: ['Q1'], cast: ['Q10', 'Q99'], rating: 8 }),
      row({ directors: ['Q1'], cast: ['Q10', 'Q99'], rating: 6 }),
      row({ directors: ['Q2'], cast: ['Q11', 'Q99'], rating: 9 }),
      row({ directors: ['Q2'], cast: ['Q11'], rating: 9 }),
      row({ directors: ['Q2'], cast: ['Q11'] }),
      row({ directors: ['Q3'], cast: ['Q10'], rating: 10 }),
    ]);
    expect(s.directors.map((p) => [p.name, p.films])).toEqual([
      ['Bo Director', 3],
      ['Ada Director', 2],
    ]);
    expect(s.actors.map((p) => [p.name, p.films])).toEqual([
      ['Cy Actor', 3],
      ['Di Actor', 3],
    ]);
    expect(JSON.stringify(s)).not.toContain('Q99');
  });

  it('breaks ties by name', () => {
    const s = stats([row({ directors: ['Q2'] }), row({ directors: ['Q2'] }), row({ directors: ['Q1'] }), row({ directors: ['Q1'] })]);
    expect(s.directors.map((p) => p.name)).toEqual(['Ada Director', 'Bo Director']);
  });

  it('counts decades and films with no year', () => {
    const s = stats([row({ year: 1999 }), row({ year: 1990 }), row({ year: 2023 }), row({ year: null })]);
    expect(s.decades).toEqual([
      { decade: 1990, films: 2 },
      { decade: 2020, films: 1 },
    ]);
    expect(s.unknownYear).toBe(1);
  });

  it('counts the twelve months up to this one by the first seen mark, and older marks apart', () => {
    const s = stats([row({ seenAt: new Date('2026-11-24T23:00:00Z') }), row({ seenAt: new Date('2025-12-01T00:00:00Z') }), row({ seenAt: new Date('2025-11-30T23:59:59Z') })]);
    expect(s.timeline).toHaveLength(12);
    expect(s.timeline[0]).toEqual({ month: '2025-12', films: 1 });
    expect(s.timeline[11]).toEqual({ month: '2026-11', films: 1 });
    expect(s.timeline.slice(1, 11).every((m) => m.films === 0)).toBe(true);
    expect(s.timelineEarlier).toBe(1);
  });

  it('flags low data under five seen films', () => {
    expect(stats([]).lowData).toBe(true);
    expect(stats(Array.from({ length: 4 }, () => row())).lowData).toBe(true);
    expect(stats(Array.from({ length: 5 }, () => row())).lowData).toBe(false);
  });

  it('keeps its sums whole on any reaction log', () => {
    const kinds: ReactionKind[] = ['love', 'dislike', 'not_seen', 'watchlist', 'watch_now', 'seen', 'not_this', 'hide'];
    const anyRow = fc.record({
      kind: fc.constantFrom(...kinds),
      rating: fc.option(fc.integer({ min: 1, max: 10 })),
      runtimeMin: fc.option(fc.integer({ min: 60, max: 300 })),
      genres: fc.subarray(['drama', 'comedy', 'war', 'horror']),
      directors: fc.subarray(['Q1', 'Q2']),
      cast: fc.subarray(['Q10', 'Q11']),
    });
    fc.assert(
      fc.property(fc.array(anyRow, { maxLength: 40 }), fc.nat(), (parts, drop) => {
        const rows = parts.map((p) => row({ ...p, rating: p.kind === 'seen' || p.kind === 'love' ? p.rating : null }));
        const s = stats(rows);
        const seen = rows.filter((r) => ['seen', 'love', 'dislike'].includes(r.kind));
        const { loved, ok, notForMe } = s.levels.films;
        expect(loved + ok + notForMe).toBe(s.rated);
        expect(s.rated).toBe(seen.length);
        expect(s.time.filmMinutes).toBe(seen.reduce((a, r) => a + (r.runtimeMin ?? 0), 0));
        for (const g of s.mostLoved) expect(g.rated >= MIN_RATED && g.loved > 0 && g.loved <= g.rated).toBe(true);
        if (rows.length === 0) return;
        // Un-marking a film never raises a count.
        const after = stats(rows.filter((_, i) => i !== drop % rows.length));
        expect(after.seen.films).toBeLessThanOrEqual(s.seen.films);
        expect(after.time.filmMinutes).toBeLessThanOrEqual(s.time.filmMinutes);
        expect(after.rated).toBeLessThanOrEqual(s.rated);
      }),
    );
  });
});

describe('formatDuration', () => {
  it('writes minutes, hours and days', () => {
    expect([0, 59, 60, 1439, 1440, 3000].map(formatDuration)).toEqual(['0 min', '59 min', '1 h', '23 h 59 min', '1 d', '2 d 2 h']);
    expect(formatDuration(320)).toBe('5 h 20 min');
  });
});

describe('GET /api/v1/stats', () => {
  const stub: Embedder = { model: 'stub', dim: EMBEDDING_DIM, embed: async (texts) => texts.map(() => new Float32Array(EMBEDDING_DIM)) };
  let h: DbHandle;
  let rt: Runtime;
  beforeAll(async () => {
    h = await openDb('memory:');
    await loadFixtureCatalog(h.db);
    rt = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: 'test-secret-test-secret-test-secret', loadEmbedder: async () => stub });
  }, 60_000);
  afterAll(async () => {
    await h.close();
  });

  const call = (method: string, path: string, body?: unknown, cookie?: string) =>
    new Request(`http://localhost/api/v1${path}`, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const read = (res: Response): Promise<any> => res.json();

  it('follows a rating, a re-rating and a cleared rating', async () => {
    const first = await handleStats(rt, call('GET', '/stats'));
    const cookie = first.headers.get('set-cookie')!.split(';')[0]!;
    expect((await read(first)).seen.films).toBe(0);

    const memento = byTitle('Memento');
    await handleReactionPost(rt, call('POST', '/reactions', { filmId: memento, kind: 'seen' }, cookie));
    let s = await read(await handleStats(rt, call('GET', '/stats', undefined, cookie)));
    expect(s).toMatchObject({ seen: { films: 1 }, time: { filmMinutes: 113 }, rated: 1, levels: { films: { loved: 0, ok: 1, notForMe: 0 } }, lowData: true });

    await handleReactionPost(rt, call('POST', '/reactions', { filmId: memento, kind: 'seen', rating: 7 }, cookie));
    await handleReactionPost(rt, call('POST', '/reactions', { filmId: memento, kind: 'love' }, cookie));
    s = await read(await handleStats(rt, call('GET', '/stats', undefined, cookie)));
    expect(s).toMatchObject({ rated: 1, levels: { films: { loved: 1, ok: 0, notForMe: 0 } } });
    expect(s.seen.films).toBe(1);

    await handleReactionDelete(rt, call('DELETE', '/reactions', { filmId: memento, list: 'history' }, cookie));
    s = await read(await handleStats(rt, call('GET', '/stats', undefined, cookie)));
    expect(s).toMatchObject({ seen: { films: 0 }, time: { filmMinutes: 0 }, rated: 0 });
  });
});
