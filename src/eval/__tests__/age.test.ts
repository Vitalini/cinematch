import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { fixtureCandidates } from '../../engine/__tests__/fixture-source.ts';
import { MOODS } from '../../engine/moods.ts';
import type { Candidate } from '../../engine/types.ts';
import { BIRTH_YEARS, checkAgeProperties, familyMisses, firstDifference, loadAgeQueries, median, medianOfMedians, p2Holds, REF_YEAR, runAgeEval, unsuitable, type AgeReport } from '../age.ts';
import { loadEvalCatalog } from '../run.ts';
import { NO_NAMES } from '../../server/text-names.ts';

const film = (over: Partial<Candidate>): Candidate => ({ ...fixtureCandidates[0]!, ...over });
const viewer = (birthYear: number) => ({ birthYear, refYear: REF_YEAR });

describe('the age evaluation, on synthetic rankings', () => {
  it('takes the median of medians for odd and even counts', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
    expect(medianOfMedians([[1990, 2000, 2010], [2001, 2003], [1980, 1990, 2000, 2010, 2020]])).toBe(2000);
    expect(medianOfMedians([[1990, 2000], [2010, 2020]])).toBe(2005);
  });

  it('leaves films with an unknown year out of the medians, and queries with no known year too', () => {
    expect(medianOfMedians([[null, 2000, null, 2010, null], [null, null]])).toBe(2005);
    expect(medianOfMedians([[null]])).toBeNull();
  });

  it('flags an R film for a 2011 and a 2009 viewer and passes it for a 2008 viewer', () => {
    const r = film({ id: 'Q1', minAge: 17 });
    expect(unsuitable([r], viewer(2011))).toEqual([r]);
    expect(unsuitable([r], viewer(2009))).toEqual([r]);
    expect(unsuitable([r], viewer(2008))).toEqual([]);
    expect(unsuitable([film({ minAge: 8 })], viewer(2016))).toEqual([]);
    expect(unsuitable([film({ minAge: 13 })], viewer(2016))).toHaveLength(1);
    expect(unsuitable([film({ minAge: 18 })], viewer(1990))).toEqual([]);
  });

  it('reports the first rank where two top lists differ', () => {
    expect(firstDifference(['a', 'b', 'c'], ['a', 'b', 'c'])).toBeNull();
    expect(firstDifference(['a', 'b', 'c'], ['a', 'x', 'c'])).toBe(2);
    expect(firstDifference(['a', 'b'], ['a', 'b', 'c'])).toBe(3);
  });

  it('expects the median year up for 2016, down for 1960, and not down for the others', () => {
    expect([p2Holds(2016, 2010, 2009), p2Holds(2016, 2009, 2009)]).toEqual([true, false]);
    expect([p2Holds(1960, 1990, 1991), p2Holds(1960, 1991, 1991)]).toEqual([true, false]);
    expect([p2Holds(1990, 2000, 2000), p2Holds(1990, 1999, 2000)]).toEqual([true, false]);
    expect(p2Holds(2008, null, 2000)).toBeNull();
  });

  it('asks a child for family-leaning top picks only when the wider list holds five of them', () => {
    const drama = film({ id: 'Q1', genres: ['drama', 'romance'] });
    const comedy = (id: string) => film({ id, genres: ['comedy'] });
    const five = ['Q2', 'Q3', 'Q4', 'Q5', 'Q6'].map(comedy);
    expect(familyMisses([drama, ...five.slice(0, 4)], [drama, ...five])).toEqual([drama]);
    expect(familyMisses(five, [drama, ...five])).toEqual([]);
    expect(familyMisses([drama, ...five.slice(0, 4)], [drama, ...five.slice(0, 4)])).toBeNull();
  });

  it('blocks on P1, P3 and P4 and only reports P2', () => {
    const row = { birthYear: 2016, ageFloor: 9, suitability: { checked: 5, passed: 5 }, familyLean: { checked: 5, passed: 5 }, medianYear: { prior: 1, noPrior: 2, noBirthYear: 2 }, explicitEqual: { equal: 3, total: 3, skipped: 0, differences: [] } };
    const report = (over: object): AgeReport => ({ catalogVersion: 'v', catalogChecksum: 'c', refYear: REF_YEAR, weights: { ageEra: 0.1, kidsMood: 0.05, kidsFamily: 0.25 }, rows: [{ ...row, p1: true, p2: false, p3: true, p4: true, ...over }] });
    expect(checkAgeProperties(report({}))).toContain('2016 FAIL');
    expect(() => checkAgeProperties(report({ p1: false }))).toThrow('P1 2016');
    expect(() => checkAgeProperties(report({ p3: false }))).toThrow('P3 2016');
    expect(() => checkAgeProperties(report({ p4: false }))).toThrow('P4 2016');
  });
});

describe('the fixed age queries', () => {
  it('are the twelve bare moods and the three explicit requests, set before any pick was seen', () => {
    const queries = loadAgeQueries();
    expect(queries.filter((q) => q.kind === 'generic').map((q) => q.moodId)).toEqual(MOODS.map((m) => m.id));
    expect(queries.flatMap((q) => (q.kind === 'explicit' ? [q.text] : []))).toEqual(['a classic courtroom drama', 'like Casablanca', 'a black-and-white film noir']);
  });
});

describe('the age evaluation on the fixture catalog, without the language model', () => {
  let h: DbHandle;
  let report: AgeReport;
  beforeAll(async () => {
    h = await openDb('memory:');
    await loadFixtureCatalog(h.db);
    report = await runAgeEval(await loadEvalCatalog(h.db), loadAgeQueries(), { embedder: null, names: NO_NAMES });
  }, 60_000);
  afterAll(async () => {
    await h.close();
  });

  it('has one row with no year and one per birth year, and counts the skipped explicit queries', () => {
    expect(report.rows.map((r) => r.birthYear)).toEqual([null, ...BIRTH_YEARS]);
    for (const r of report.rows) expect(r.explicitEqual).toMatchObject({ total: 0, skipped: 3 });
  });

  it('keeps every minor pick suitable (P1)', () => {
    for (const r of report.rows.filter((x) => x.ageFloor != null && x.ageFloor < 18)) {
      expect(r.suitability.checked).toBeGreaterThan(0);
      expect(r.p1).toBe(true);
    }
  });
});
