import { describe, expect, it } from 'vitest';
import { seriesRootsByBucket, tvRootsByBucket } from '../genres.ts';
import { detailRows, genreClosure } from '../ingest.ts';
import { classify, fetchTitle, SEASON_CLASS } from '../one-title.ts';
import { entryQuery, parsePool } from '../queries.ts';
import { parseSeriesCore, parseSeriesRelations, seriesCoreQuery, seriesRelationsQuery, seriesRow } from '../series.ts';
import { FILM, PERSON, SEASON, SERIES, wikidataStub } from './fixtures/one-title-network.ts';

const now = new Date('2026-11-20T00:00:00Z');

describe('fetching one title', () => {
  it('builds the film row that the ingest builds for the same entry, plus the alternate keys of the alt-titles step', async () => {
    const client = wikidataStub();
    const t = await fetchTitle(client, client, FILM, now);
    const [entry] = parsePool(await client.query(entryQuery([FILM])));
    const [expected] = await detailRows(client, [entry!], await genreClosure(client), now, 'wd-2026-11-20');
    expect(t).toMatchObject({ kind: 'film', enwikiTitle: 'Die Hard', series: null });
    expect(t.film).toEqual({ ...expected, altKeys: ['stirb langsam'] });
    expect(t.film).toMatchObject({ title: 'Die Hard', year: 1988, runtimeMin: 131, mpaRating: 'R', countryCodes: ['US'], languageCodes: ['de', 'en'] });
  });

  it('builds the series row that the series step builds', async () => {
    const client = wikidataStub();
    const t = await fetchTitle(client, client, SERIES, now);
    const [entry] = parsePool(await client.query(entryQuery([SERIES])));
    const core = parseSeriesCore(await client.query(seriesCoreQuery([SERIES]))).get(SERIES)!;
    const rel = parseSeriesRelations(await client.query(seriesRelationsQuery([SERIES]))).get(SERIES);
    const expected = seriesRow(entry!, core, rel, await genreClosure(client, seriesRootsByBucket()), await genreClosure(client, tvRootsByBucket()), now, 'wd-2026-11-20');
    expect(t).toMatchObject({ kind: 'series', film: null });
    expect(t.series).toEqual(expected);
    expect(t.series).toMatchObject({ title: 'Breaking Bad', startYear: 2008, episodes: 62, castQids: ['Q23547'] });
  });

  it('refuses a season item and names the class of anything else', async () => {
    const client = wikidataStub();
    expect(await fetchTitle(client, client, SEASON, now)).toMatchObject({ kind: 'season', film: null, series: null });
    expect(await fetchTitle(client, client, PERSON, now)).toMatchObject({ kind: 'other', classLabels: ['human'], film: null, series: null });
  });

  it('classifies by class, and a season by its article title too', () => {
    expect(classify(['Q11424'], 'Die Hard')).toBe('film');
    expect(classify(['Q202866'], 'Shrek')).toBe('film');
    expect(classify(['Q20650540'], 'Spirited Away')).toBe('film');
    expect(classify(['Q5398426'], 'Breaking Bad')).toBe('series');
    expect(classify([SEASON_CLASS], null)).toBe('season');
    expect(classify(['Q5398426'], 'Breaking Bad (season 2)')).toBe('season');
    expect(classify(['Q5'], 'Douglas Adams')).toBe('other');
  });
});
