import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { joinRatings, runMovieLens, temporalSplit, toReactions, type FetchLike } from '../movielens.ts';

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'ml-'));
  dirs.push(d);
  return d;
};
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('MovieLens check', () => {
  it('skips cleanly when the download fails', async () => {
    const lines: string[] = [];
    const failing: FetchLike = () => Promise.reject(new Error('network down'));
    expect(await runMovieLens({ fetchImpl: failing, dir: tmp(), log: (l) => lines.push(l) })).toBe('skipped');
    expect(lines).toEqual(['SKIP movielens: download failed (network down)']);
  });

  it('skips cleanly on an HTTP error', async () => {
    const lines: string[] = [];
    const notFound: FetchLike = () => Promise.resolve({ ok: false, status: 404, arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) });
    expect(await runMovieLens({ fetchImpl: notFound, dir: tmp(), log: (l) => lines.push(l) })).toBe('skipped');
    expect(lines[0]).toBe('SKIP movielens: download failed (HTTP 404)');
  });

  it('joins ratings to catalog films through IMDb ids and splits them by time', () => {
    const links = 'movieId,imdbId,tmdbId\n1,0114709,862\n2,0113497,8844\n3,9999999,1\n';
    const header = 'userId,movieId,rating,timestamp\n';
    const films = new Map([
      ['tt0114709', 'Q1'],
      ['tt0113497', 'Q2'],
    ]);
    expect(joinRatings(links, header + '1,1,4.0,10\n1,3,5.0,11\n', films)).toEqual([{ userId: 1, filmId: 'Q1', stars: 4, timestamp: 10 }]);
    const many = Array.from({ length: 10 }, (_, i) => ({ userId: 1, filmId: `Q${i + 10}`, stars: 4.5, timestamp: i }));
    const [split] = temporalSplit(many);
    expect(split!.train.map((r) => r.timestamp)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect([...split!.relevant]).toEqual(['Q18', 'Q19']);
    expect(toReactions([many[0]!])).toEqual([{ filmId: 'Q10', kind: 'seen', rating: 9 }]);
  });
});
