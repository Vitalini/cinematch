import { describe, expect, it } from 'vitest';
import type { tvSeries } from '../../db/schema.ts';
import { DEFAULT_RUNTIME, EPISODES_PER_SEASON, seriesTime, toSeriesView } from '../series.ts';

type Row = typeof tvSeries.$inferSelect;
const row = (over: Partial<Row>): Row => ({
  id: 'Q1',
  title: 'A Series',
  description: null,
  enwikiTitle: null,
  startYear: 2010,
  endYear: null,
  genreQids: [],
  genreBuckets: ['drama'],
  primaryGenre: 'drama',
  castQids: [],
  seasons: 4,
  episodes: 40,
  episodeRuntimeMin: 50,
  classes: ['Q5398426'],
  sitelinks: 10,
  imdbId: null,
  wdRevid: null,
  fetchedAt: null,
  catalogVersion: null,
  ...over,
});
const time = (over: Partial<Row>, seasonsSeen: number | null = null) => seriesTime(toSeriesView(row(over)), seasonsSeen);

describe('series fallbacks', () => {
  it('uses the stored counts and runtime as they are', () => {
    expect(time({})).toEqual({ episodesSeen: 40, minutes: 2000, estimated: false });
  });

  it('estimates the episodes from the seasons when the episode count is missing', () => {
    const v = toSeriesView(row({ episodes: null, seasons: 3 }));
    expect(v).toMatchObject({ episodes: 3 * EPISODES_PER_SEASON, episodesEstimated: true });
    expect(time({ episodes: null, seasons: 3 })).toEqual({ episodesSeen: 30, minutes: 1500, estimated: true });
  });

  it('gives a miniseries with no season count one season', () => {
    expect(toSeriesView(row({ seasons: null, episodes: 5, classes: ['Q1259759'] })).seasons).toBe(1);
    expect(toSeriesView(row({ seasons: null, episodes: null, classes: ['Q1259759'] }))).toMatchObject({ seasons: 1, episodes: EPISODES_PER_SEASON, episodesEstimated: true });
  });

  it('leaves the time unknown with no episode and no season count', () => {
    expect(toSeriesView(row({ seasons: null, episodes: null }))).toMatchObject({ seasons: null, episodes: null });
    expect(time({ seasons: null, episodes: null })).toEqual({ episodesSeen: null, minutes: null, estimated: false });
  });

  it('takes the genre default runtime when none is stored, and flags it', () => {
    expect(time({ episodeRuntimeMin: null, genreBuckets: ['drama'] })).toEqual({ episodesSeen: 40, minutes: 40 * DEFAULT_RUNTIME.other, estimated: true });
    expect(time({ episodeRuntimeMin: null, genreBuckets: ['comedy'] }).minutes).toBe(40 * DEFAULT_RUNTIME.comedy);
    expect(time({ episodeRuntimeMin: null, genreBuckets: ['comedy'], classes: ['Q117467246'] }).minutes).toBe(40 * DEFAULT_RUNTIME.animation);
    expect(time({ episodeRuntimeMin: null, genreBuckets: ['animation', 'comedy'] }).minutes).toBe(40 * DEFAULT_RUNTIME.animation);
  });
});

describe('seriesTime', () => {
  it('counts the share of episodes of the seasons seen, rounded', () => {
    expect(time({ seasons: 4, episodes: 40 }, 2)).toMatchObject({ episodesSeen: 20, minutes: 1000 });
    // 1 of 3 seasons of 10 episodes: 3.33 rounds to 3.
    expect(time({ seasons: 3, episodes: 10 }, 1)).toMatchObject({ episodesSeen: 3, minutes: 150 });
    expect(time({ seasons: 3, episodes: 11 }, 2)).toMatchObject({ episodesSeen: 7 });
  });

  it('counts a full watch as every episode, and never more than every episode', () => {
    expect(time({}, null).episodesSeen).toBe(40);
    expect(time({}, 9).episodesSeen).toBe(40);
  });
});
