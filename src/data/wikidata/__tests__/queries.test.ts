import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { seriesCapKey } from '../../film-facts.ts';
import type { Row } from '../client.ts';
import { bucketOfRoot, bucketsFor, primaryGenreFor, type GenreBucket } from '../genres.ts';
import { datedFilmsQuery, normalizeScore, parseAwards, parseCore, parseLabels, parseRelations, parseReleased, parseReleaseFacts, parseReviews, releasedQuery, releaseFactsQuery, strictestMpa } from '../queries.ts';

const recorded = JSON.parse(readFileSync(new URL('./fixtures/wdqs-recorded.json', import.meta.url), 'utf8')) as Record<string, Row[]>;

describe('normalizeScore', () => {
  it.each([
    ['93%', 0.93],
    ['85/100', 0.85],
    ['7.9/10', 0.79],
    [' 100 % ', 1],
    ['A+', null],
    ['', null],
  ])('%s -> %s', (raw, expected) => {
    expect(normalizeScore(raw)).toBe(expected);
  });
});

describe('parsers on recorded WDQS responses', () => {
  const core = parseCore(recorded.core!);
  const rel = parseRelations(recorded.relations!);

  it('falls back to the mul label when there is no English label', () => {
    expect(core.get('Q105598')).toMatchObject({ title: 'Die Hard', year: 1988, mpaRating: 'R', imdbId: 'tt0095016', tmdbId: 562 });
    expect(core.get('Q27590871')?.title).toBe('Paddington 2');
  });

  it('fills the core facts for every film', () => {
    for (const c of core.values()) {
      expect(c.title).toBeTruthy();
      expect(c.releaseDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(c.wdRevid).toBeGreaterThan(0);
    }
  });

  it('collects genres, directors, at most 8 cast members, series and franchise', () => {
    const lotr = rel.get('Q127367')!;
    expect(lotr.genreQids.length).toBeGreaterThan(0);
    expect(lotr.directorQids).toEqual(['Q4465']);
    expect(lotr.castQids.length).toBeLessThanOrEqual(8);
    expect(lotr.seriesQid).toBe('Q190214');
    expect(rel.get('Q17738')!.franchiseQid).toBe('Q462');
  });

  it('keeps only film series as series', () => {
    expect(rel.get('Q20382729')!.seriesQid).toBeNull();
  });

  it('never takes a studio canon as the series, and keeps a real series next to one', () => {
    const series = (film: string, ...values: string[]): Row[] => values.map((value) => ({ film, kind: 'series', value }));
    // Lady and the Tramp: the Disney canon and its own series; Frozen (2013): the canon only.
    const r = parseRelations([...series('Q172284', 'Q56070713', 'Q123289855'), ...series('Q246283', 'Q56070713'), ...series('Q2', 'Q104830727', 'Q26196748')]);
    expect(r.get('Q172284')!.seriesQid).toBe('Q123289855');
    expect(r.get('Q246283')!.seriesQid).toBeNull();
    expect(r.get('Q2')!.seriesQid).toBeNull();
  });

  it('counts awards and picks one headline score per reviewer', () => {
    expect(parseAwards(recorded.awards!).get('Q127367')).toEqual({ wins: 6, noms: 14 });
    expect(parseReviews(recorded.reviews!).get('Q105598')).toEqual([
      { source: 'rotten_tomatoes', value: 0.94 },
      { source: 'metacritic', value: 0.72 },
    ]);
  });

  it('maps genres to buckets through the subclass closure', () => {
    const roots = bucketOfRoot();
    const closure = new Map<string, Set<GenreBucket>>();
    for (const r of recorded.closure!) {
      const set = closure.get(r.genre!) ?? new Set();
      set.add(roots.get(r.root!)!);
      closure.set(r.genre!, set);
    }
    expect(bucketsFor(rel.get('Q127367')!.genreQids, closure)).toEqual(expect.arrayContaining(['adventure', 'fantasy']));
  });

  it('reads English labels with the mul fallback', () => {
    const labels = parseLabels(recorded.labels!);
    expect(labels.get('Q105584')).toBe('Rotten Tomatoes');
    expect(labels.get('Q4465')).toBe('Peter Jackson');
  });
});

describe('film facts', () => {
  it('keeps the strictest of several MPA ratings', () => {
    expect(strictestMpa('PG|PG-13')).toBe('PG-13');
    expect(strictestMpa('Approved')).toBeNull();
  });

  it('picks the primary genre by votes, breaking ties toward the specific bucket', () => {
    const closure = new Map<string, Set<GenreBucket>>([
      ['Q1', new Set(['crime'])],
      ['Q2', new Set(['crime', 'thriller'])],
      ['Q3', new Set(['history'])],
      ['Q4', new Set(['drama'])],
    ]);
    expect(primaryGenreFor(['Q1', 'Q2', 'Q3', 'Q4'], closure)).toBe('crime');
    expect(primaryGenreFor(['Q3', 'Q4'], closure)).toBe('history');
    expect(primaryGenreFor(['Q9'], closure)).toBeNull();
  });

  it('falls back from series to franchise for the cap key', () => {
    expect(seriesCapKey({ seriesQid: 'Q1', franchiseQid: 'Q2' })).toBe('Q1');
    expect(seriesCapKey({ seriesQid: null, franchiseQid: 'Q2' })).toBe('Q2');
    expect(seriesCapKey({ seriesQid: null, franchiseQid: null })).toBeNull();
  });
});

describe('films by release date', () => {
  const row = (film: string, date: string, precision: number, over: Row = {}): Row => ({ film, title: film, date: `${date}T00:00:00Z`, precision: String(precision), dur: '100', label: film, ...over });

  it('takes the earliest date, and a more precise date of the same year over a bare year', () => {
    const rows = [
      row('Q1', '2023-05-19', 11),
      row('Q1', '2022-09-01', 11),
      row('Q2', '2023-01-01', 9),
      row('Q2', '2023-06-01', 10),
      row('Q3', '2022-01-01', 9),
      row('Q3', '2023-06-01', 11),
    ];
    expect(parseReleased(rows).map((f) => [f.id, f.releaseDate])).toEqual(expect.arrayContaining([['Q1', '2022-09-01'], ['Q2', '2023-06-01'], ['Q3', '2022-01-01']]));
  });

  it('keeps a film without a runtime or a label', () => {
    expect(parseReleased([{ film: 'Q1', title: 'One', date: '2023-05-19T00:00:00Z', precision: '11' }])).toEqual([{ id: 'Q1', enwikiTitle: 'One', releaseDate: '2023-05-19', runtimeMin: null, labelled: false }]);
  });

  it('joins the article inside the named subquery', () => {
    expect(releasedQuery('2023-05-01', '2023-06-01')).toMatch(/WITH \{[^%]*\?any < "2023-06-01T[^%]*schema:about \?film[^%]*\} AS %released/);
  });
});

describe('release facts', () => {
  const date = (day: string, precision: string, over: Row = {}): Row => ({ film: 'Q1', kind: 'date', date: `${day}T00:00:00Z`, precision, ...over });

  it('cuts a date to its precision, keeps the qualifiers, and drops one less exact than a year', () => {
    const facts = parseReleaseFacts([
      date('2026-12-04', '11', { place: 'Q30', iso: 'US', channel: 'Q220499' }),
      date('2026-11-01', '10', { place: 'Q2' }),
      date('2025-01-01', '9'),
      date('2020-01-01', '8'),
      { film: 'Q1', kind: 'class', value: 'Q202866' },
      { film: 'Q1', kind: 'labelMul', value: 'Made' },
      { film: 'Q1', kind: 'runtime', value: '110' },
      { film: 'Q1', kind: 'runtime', value: '99.6' },
      { film: 'Q2', kind: 'revision', value: '5' },
    ]);
    expect(facts.get('Q1')).toEqual({
      isFilm: true,
      animated: true,
      label: 'Made',
      genreQids: [],
      runtimeMin: 100,
      tmdbId: null,
      revision: null,
      dates: [
        { date: '2025', place: null, iso: null, channel: null },
        { date: '2026-11', place: 'Q2', iso: null, channel: null },
        { date: '2026-12-04', place: 'Q30', iso: 'US', channel: 'Q220499' },
      ],
    });
    expect(facts.get('Q2')).toMatchObject({ isFilm: false, revision: 5 });
  });

  it('asks for no deprecated date', () => {
    for (const q of [datedFilmsQuery('2026-10-29', '2027-03-24'), releaseFactsQuery(['Q1'])]) expect(q).toContain('?rank != wikibase:DeprecatedRank');
  });
});
