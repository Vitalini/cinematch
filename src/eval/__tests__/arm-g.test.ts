import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { openDb } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { fixtureTaggedCandidates } from '../../engine/__tests__/fixture-source.ts';
import type { Candidate } from '../../engine/types.ts';
import { buildControls, checkControls, draw, drawProfile, loadNewQueries, newQueries, olderProfileFilms, queriesText, type Control, type Controls } from '../arm-g.ts';
import { loadSets, readPoolKey, readPoolKeys, poolKeyPath } from '../arms.ts';
import { GOLDEN_SETS } from '../golden.ts';
import { shuffle } from '../prng.ts';

const DAY = '2026-12-25';
const NONE = new Set<string>();
const base = fixtureTaggedCandidates[0]!;
/** A known, tagged, older film at `angle` from the x axis: a smaller angle between two films is a higher similarity. */
const film = (n: number, angle: number, over: Partial<Candidate> = {}): Candidate => ({
  ...base,
  id: `Q${n}`,
  embedding: Float32Array.from([Math.cos(angle), Math.sin(angle)]),
  popPct: 0.95,
  releaseDate: '2001-05-04',
  seriesQid: null,
  franchiseQid: null,
  ...over,
});
const line = (n: number) => Array.from({ length: n }, (_, i) => film(i + 1, i * 0.05));
/** A seed whose shuffle puts `first` at the front, so a test can choose the first loved film. */
const seedFor = (films: readonly Candidate[], first: string) => {
  for (let seed = 0; seed < 10_000; seed++) if (shuffle(films, seed)[0]!.id === first) return seed;
  throw new Error(`no seed puts ${first} first`);
};

describe('the draw of the new profile', () => {
  it('gives the same films twice and in any input order, and others with another seed', () => {
    const films = line(40);
    const drawn = drawProfile(films, NONE, DAY);
    expect(drawProfile(films, NONE, DAY)).toEqual(drawn);
    expect(drawProfile(shuffle(films, 7), NONE, DAY)).toEqual(drawn);
    expect(drawProfile(films, NONE, DAY, 51)).not.toEqual(drawn);
    expect(new Set([...drawn.love, ...drawn.dislike]).size).toBe(9);
  });

  it('takes the five most similar films, then the three least similar', () => {
    const films = line(12);
    expect(drawProfile(films, NONE, DAY, seedFor(films, 'Q1'))).toEqual({ love: ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6'], dislike: ['Q12', 'Q11', 'Q10'] });
  });

  it('gives a tie to the lower numeric id, on both sides', () => {
    const films = [film(1, 0), ...[100, 20, 3].map((n) => film(n, 0.1)), ...[5, 6].map((n) => film(n, 0.2)), ...[300, 40, 7].map((n) => film(n, 1))].sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
    expect(drawProfile(films, NONE, DAY, seedFor(films, 'Q1'))).toEqual({ love: ['Q1', 'Q3', 'Q20', 'Q100', 'Q5', 'Q6'], dislike: ['Q7', 'Q40', 'Q300'] });
  });

  it('skips a second film of a series or franchise, also among the disliked', () => {
    const films = line(14).map((c) => {
      if (['Q1', 'Q3', 'Q14'].includes(c.id)) return { ...c, seriesQid: 'Q900' };
      if (['Q4', 'Q5', 'Q13'].includes(c.id)) return { ...c, franchiseQid: 'Q901' };
      return c;
    });
    expect(drawProfile(films, NONE, DAY, seedFor(films, 'Q1'))).toEqual({ love: ['Q1', 'Q2', 'Q4', 'Q6', 'Q7', 'Q8'], dislike: ['Q12', 'Q11', 'Q10'] });
  });

  it('stops when the pool or the series rule leaves too few films', () => {
    expect(() => drawProfile([], NONE, DAY)).toThrow(/pool of the draw is empty/);
    expect(() => drawProfile(line(8), NONE, DAY)).toThrow(/6 loved and 2 disliked/);
    expect(() => drawProfile(line(20).map((c) => ({ ...c, seriesQid: 'Q900' })), NONE, DAY)).toThrow(/1 loved and 0 disliked/);
  });

  it('never draws a fresh, little-known or untagged film, or one of an older profile', () => {
    const out = [
      film(101, 0.01, { releaseDate: '2026-01-10' }),
      film(102, 0.01, { popPct: 0.899 }),
      film(103, 0.01, { popPct: null }),
      film(104, 0.01, { tagged: false, mood: { ...base.mood!, family: null, ageMin: null } }),
      film(105, 0.01),
    ];
    const { love, dislike } = drawProfile([...line(9), ...out], new Set(['Q105']), DAY);
    expect([...love, ...dislike].sort()).toEqual(line(9).map((c) => c.id).sort());
  });

  it('stops when the tag mark of a film differs from its mood row', () => {
    expect(() => drawProfile([...line(20), film(101, 1, { tagged: false, popPct: 0.1 })], NONE, DAY)).toThrow(/disagree for 1 films \(Q101\)/);
  });
});

describe('the new query set', () => {
  const queries = newQueries(drawProfile(line(20), NONE, DAY));

  it('is the 12 mood buttons without a profile, then with one', () => {
    expect(queries.map((q) => q.id)).toEqual(Array.from({ length: 24 }, (_, i) => `n${String(i + 1).padStart(2, '0')}`));
    const buttons = [
      ['Cozy', 'cozy'],
      ['Make me laugh', 'funny'],
      ['Feel good', 'feel_good'],
      ['Romantic', 'romantic'],
      ['Adrenaline', 'adrenaline'],
      ['Edge of the seat', 'tense'],
      ['Scary', 'scary'],
      ['Make me think', 'mind_bending'],
      ['Have a good cry', 'moving'],
      ['Dark and gritty', 'dark_gritty'],
      ['Epic adventure', 'epic'],
      ['Calm and beautiful', 'calm_beautiful'],
    ];
    expect(queries.map((q) => [q.text, q.request.moodId])).toEqual([...buttons, ...buttons]);
    expect(queries.every((q) => q.kind === 'mood' && q.request.company === 'solo')).toBe(true);
    expect(new Set(queries.slice(0, 12).map((q) => q.profile))).toEqual(new Set(['none']));
    const [profile, ...rest] = queries.slice(12).map((q) => q.profile);
    expect(profile).toMatchObject({ love: { length: 6 }, dislike: { length: 3 } });
    for (const p of rest) expect(p).toEqual(profile);
  });

  it('has its own loader and is no golden set', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'arm-g-')), 'mood-new-queries.jsonl');
    writeFileSync(file, queriesText(queries));
    expect(loadNewQueries(file)).toEqual(queries);
    expect(Object.keys(GOLDEN_SETS)).toEqual(['main', 'relevance', 'mood']);
  });

  it('is drawn without a user table, and only on a later day', async () => {
    const { db, close } = await openDb('memory:');
    try {
      await loadFixtureCatalog(db);
      await db.execute(sql`update film set pop_pct = 1`);
      await db.execute(sql`drop table reaction, profile_taste, recommendation_log, tv_series_watch, profile cascade`);
      const { love, dislike } = (await draw(db, DAY))[12]!.profile as { love: string[]; dislike: string[] };
      const older = olderProfileFilms();
      expect(love).toHaveLength(6);
      expect([...love, ...dislike].filter((id) => older.has(id))).toEqual([]);
      await expect(draw(db, '2026-12-23')).rejects.toThrow(/later than 2026-12-23/);
    } finally {
      await close();
    }
  }, 60_000);
});

describe('the control lists', () => {
  const sets = loadSets();
  const keys = readPoolKeys();
  const controls = buildControls(sets, keys);
  const pair = (r: Pick<Control, 'request' | 'film_id'>) => `${r.request}|${r.film_id}`;

  it('takes the first list from the controls of the third key', () => {
    const rows = readPoolKey(poolKeyPath(3)).filter((r) => r.control);
    expect(controls.first.map((c) => [c.set, c.query_id, c.film_id, c.expected])).toEqual(rows.map((r) => [r.set, r.query_id, r.film_id, r.expected]));
  });

  it('gives two full lists of different pairs, the second in the strata of the draw', () => {
    expect(() => checkControls(controls, () => true)).not.toThrow();
    expect(controls.second.map((c) => `${c.set} ${c.expected}`)).toEqual(['main fit', 'relevance fit', 'mood fit', 'main miss'].flatMap((stratum, i) => Array<string>(i === 3 ? 30 : 10).fill(stratum)));
  });

  it('repeats no row of an older key in the second list, also under another query id', () => {
    const old = new Set(keys.flat().map((r) => pair({ request: sets[r.set].queryText.get(r.query_id)!, film_id: r.film_id })));
    expect(controls.second.filter((c) => old.has(pair(c)))).toEqual([]);

    // The same text under a new id: the drawn pair becomes a used pair and is not drawn again.
    const drawn = controls.second[0]!;
    const twin = { ...sets, main: { ...sets.main, queryText: new Map([...sets.main.queryText, ['q99', drawn.request]]) } };
    const used = [...keys.slice(0, 3), [...keys[3]!, { k: 'j9999', set: 'main' as const, query_id: 'q99', film_id: drawn.film_id, control: true, expected: 'miss' as const }]];
    expect(buildControls(twin, used).second.map(pair)).not.toContain(pair(drawn));
  });

  it('stops on a short list, a doubled pair, a film without a card or a missing key', () => {
    const bad = (first: Control[]): Controls => ({ ...controls, first });
    expect(() => checkControls(bad(controls.first.slice(1)), () => true)).toThrow(/59 rows/);
    const [a, , ...rest] = controls.first as [Control, Control, ...Control[]];
    const twoTruths: Control = { ...a, query_id: 'q99', expected: a.expected === 'fit' ? 'miss' : 'fit' };
    expect(() => checkControls(bad([a, twoTruths, ...rest]), () => true)).toThrow(/59 different pairs/);
    expect(() => checkControls(controls, (id) => id !== a.film_id)).toThrow(/without a card/);
    expect(() => buildControls(sets, keys.slice(0, 3))).toThrow(/four older judge rounds/);
  });
});
