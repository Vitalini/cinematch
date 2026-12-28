import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReleaseChannel } from '../../db/schema.ts';
import { t } from '../../i18n/index.ts';
import type { ProfileReleaseItem } from '../../server/releases.ts';
import { releaseArt, ReleaseDetail, releaseDays, releaseFacts, type ReleaseSaves } from '../ReleaseRow.tsx';

type Fixture = { title: string; days: number; channels: ReleaseChannel[]; genre_buckets: string[] };
const fixture = readFileSync('fixtures/catalog/new-releases.jsonl', 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Fixture);
const factsOf = (f: Fixture) => releaseFacts({ releaseDate: '2026-12-04', channels: f.channels, genres: f.genre_buckets }).join('\n').replaceAll('\u00a0', ' ');

describe('the picture of a new release', () => {
  it('has the images of its catalogue film, and none without one', () => {
    const item = { id: 'Q1', genres: ['drama'], film: null } as unknown as ProfileReleaseItem;
    expect(releaseArt(item)).toEqual({ id: 'Q1', genres: ['drama'], primaryGenre: 'drama' });
    const film = { id: 'Q1', genres: ['drama'], primaryGenre: 'drama', images: { poster: 'aa' } } as unknown as ProfileReleaseItem['film'];
    expect(releaseArt({ ...item, film }).images).toEqual({ poster: 'aa' });
  });
});

describe('the facts of a new release', () => {
  it('name the day, each stated channel and the genre', () => {
    expect(factsOf(fixture.find((f) => f.title === 'Paddington 2')!)).toBe('Released 4 December 2026\nCinema release · Comedy');
    expect(factsOf(fixture.find((f) => f.title === 'Perfect Days')!)).toBe('Released 4 December 2026\nCinema release · Streaming · Drama');
  });

  it('carry no channel mark without evidence of one, and "Cinema release" only for a cinema channel', () => {
    const silent = fixture.filter((f) => f.days <= 0 && f.channels.length === 0);
    expect(silent.map((f) => f.title)).toEqual(['A Clock for Marguerite', 'The Paper Observatory']);
    for (const f of silent) expect(factsOf(f)).not.toMatch(/cinema|streaming|television|video|channel/i);
    for (const f of fixture) expect(factsOf(f).includes('Cinema release'), f.title).toBe(f.channels.includes('cinema'));
  });

  it('of a film to come name an expected day, and no channel', () => {
    expect(releaseFacts({ releaseDate: '2027-03-26', channels: ['cinema'], genres: ['comedy'] }, true)).toEqual(['Expected 26\u00a0March\u00a02027', 'Comedy']);
    expect(releaseFacts({ releaseDate: '2027-03-26', channels: [], genres: [] }, true)).toHaveLength(1);
  });

  it('list each stated day once, with all its sources, and leave out what no source states', () => {
    const base = { day: '2026-12-04', country: 'Ireland', placeKind: 'country', channel: 'cinema', revision: null } as const;
    expect(
      releaseDays([
        { ...base, source: 'infobox' },
        { ...base, source: 'wikidata' },
        { ...base, day: '2026-11-01', country: null, placeKind: 'none', channel: null, source: 'wikidata' },
      ]),
    ).toEqual([
      ['1 November 2026', 'Wikidata'],
      ['4 December 2026', 'Ireland · Cinema release · Wikipedia, Wikidata'],
    ]);
  });

  it('keep a day still to come apart from the days of release', () => {
    const base = { country: null, placeKind: 'none', source: 'wikidata', revision: null } as const;
    const item = { id: 'Q1', title: 'Out Online', genres: [], runtimeMin: null, channels: ['streaming'], articleUrl: 'https://en.wikipedia.org/wiki/X', releases: [{ ...base, day: '2020-01-02', channel: 'streaming' }, { ...base, day: '2999-03-04', channel: 'cinema' }] } as unknown as ProfileReleaseItem;
    const html = renderToStaticMarkup(createElement(ReleaseDetail, { item, saves: {} as ReleaseSaves }));
    const order = [t.releases.days, '2 January 2020', t.releases.expectedDays, '4 March 2999'].map((text) => html.indexOf(`>${text}<`));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order).not.toContain(-1);
  });

  it('of a film to come lists a day that is past apart from the expected ones', () => {
    const base = { country: null, placeKind: 'event', channel: null, source: 'wikidata', revision: null } as const;
    const item = { id: 'Q1', title: 'Shown Early', genres: [], runtimeMin: null, channels: [], articleUrl: 'https://en.wikipedia.org/wiki/X', releases: [{ ...base, day: '2999-03-04', placeKind: 'none' }, { ...base, day: '2020-01-02' }] } as unknown as ProfileReleaseItem;
    const html = renderToStaticMarkup(createElement(ReleaseDetail, { item, saves: {} as ReleaseSaves, soon: true }));
    const order = [t.releases.days, '2 January 2020', t.releases.expectedDays, '4 March 2999'].map((text) => html.indexOf(`>${text}<`));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order).not.toContain(-1);
  });

  describe('on the day itself', () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllEnvs();
    });
    // The calendar of the viewer can be a day behind or before the one of UTC.
    it.each([
      ['America/Los_Angeles', '2027-03-05T02:00:00Z'],
      ['UTC', '2027-03-04T12:00:00Z'],
      ['Pacific/Auckland', '2027-03-03T20:00:00Z'],
    ])('expects a film to come today in %s, and not one of the day before', (zone, now) => {
      vi.stubEnv('TZ', zone);
      vi.useFakeTimers({ now: new Date(now), toFake: ['Date'] });
      const base = { country: null, placeKind: 'none', channel: null, source: 'wikidata', revision: null } as const;
      const item = { id: 'Q1', title: 'Out Today', genres: [], runtimeMin: null, channels: [], articleUrl: 'https://en.wikipedia.org/wiki/X', releases: [{ ...base, day: '2027-03-03' }, { ...base, day: '2027-03-04' }] } as unknown as ProfileReleaseItem;
      const html = renderToStaticMarkup(createElement(ReleaseDetail, { item, saves: {} as ReleaseSaves, soon: true }));
      const order = [t.releases.days, '3 March 2027', t.releases.expectedDays, '4 March 2027'].map((text) => html.indexOf(`>${text}<`));
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(order).not.toContain(-1);
    });
  });
});
