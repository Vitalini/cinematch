import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { fixtureCandidates } from '../../engine/__tests__/fixture-source.ts';
import { MOODS } from '../../engine/moods.ts';
import type { Candidate } from '../../engine/types.ts';
import { ABOUT_PROFILES, checkAboutProperties, fades, loadAboutQueries, lovedShare, neverMisses, runAboutEval, type AboutReport, type AboutRow } from '../about.ts';
import { loadEvalCatalog } from '../run.ts';
import { NO_NAMES } from '../../server/text-names.ts';

const film = (over: Partial<Candidate>): Candidate => ({ ...fixtureCandidates[0]!, ...over });

describe('the about evaluation, on synthetic picks', () => {
  it('counts a film with any loved genre once in the loved share', () => {
    const picks = [film({ id: 'Q1', genres: ['comedy', 'romance'] }), film({ id: 'Q2', genres: ['drama'] })];
    expect(lovedShare(picks, ['comedy', 'romance'])).toBe(0.5);
    expect(lovedShare([], ['comedy'])).toBeNull();
  });

  it('flags every pick with an active never genre, also one with a genre the query names (A1)', () => {
    const horror = film({ id: 'Q1', genres: ['horror'] });
    const horrorComedy = film({ id: 'Q2', genres: ['horror', 'comedy'] });
    const comedy = film({ id: 'Q3', genres: ['comedy'] });
    expect(neverMisses([horror, horrorComedy, comedy], ['horror'])).toEqual([horror, horrorComedy]);
    expect(neverMisses([horror], [])).toEqual([]);
  });

  it('fails the fade when the share at 0 ratings equals the share at 40 (A6)', () => {
    expect(fades({ r0: 0.4, r40: 0.4 })).toBe(false);
    expect(fades({ r0: 0.5, r40: 0.4 })).toBe(true);
    expect(fades({ r0: null, r40: 0.4 })).toBeNull();
  });

  it('throws naming the failed property and profile, and returns one line otherwise', () => {
    const verdicts = { a1: true, a2: true, a3: null, a4: true, a5: null, a6: true, a7: false, a8: true, a9: null, a10: null, a11: null, a12: null, a13: null, a14: true, a15: true, a16: true, a17: null };
    const row = (over: Partial<AboutRow>): AboutRow => ({
      profile: 'noir',
      ...{ never: null, explicitUntouched: null, namingWins: null, lovedShare: null, ceiling: null, fade: null, company: null, kids: null, child: null, kidsChip: { checked: 5, passed: 5 }, companyOnce: { equal: 0, total: 0, kidsChipNoLean: { checked: 5, passed: 5 } }, nextPage: { picks: 5, repeated: 0, never: null, ceiling: null, child: null, kidsChip: { checked: 5, passed: 5 } }, statedEra: null },
      medianYear: { answers: 1960, empty: 1990 },
      ...verdicts,
      ...over,
    });
    const report = (rows: AboutRow[]): AboutReport => ({ catalogVersion: 'v', catalogChecksum: 'c', refYear: 2026, weights: { aboutGenre: 0.1, aboutEra: 0.1, aboutCompany: 0.04, aboutKids: 0.05, aboutHalfRatings: 10 }, rows });
    expect(checkAboutProperties(report([row({}), row({ profile: 'couple', a7: true, a8: null })]))).toBe('about A1-A6, A9-A17: OK; A7, A8 (report only): A7 noir FAIL, couple ok; A8 noir ok');
    expect(() => checkAboutProperties(report([row({ a4: false }), row({ profile: 'child', a9: false })]))).toThrow('about properties fail: A4 noir, A9 child');
    for (const p of ['a1', 'a2', 'a3', 'a5', 'a6', 'a10', 'a11', 'a12', 'a13', 'a14', 'a15', 'a16', 'a17'] as const) expect(() => checkAboutProperties(report([row({ [p]: false })]))).toThrow(`${p.toUpperCase()} noir`);
  });
});

describe('the fixed about queries', () => {
  it('are the twelve bare moods and the eleven explicit requests, set before any pick was seen', () => {
    const queries = loadAboutQueries();
    expect(queries.filter((q) => q.kind === 'generic').map((q) => q.moodId)).toEqual(MOODS.map((m) => m.id));
    expect(queries.flatMap((q) => (q.kind === 'explicit' ? [q.id] : []))).toEqual(['courtroom', 'like-casablanca', 'noir', 'horror', 'romcom', 'animated', 'space-action', 'thriller', 'paranoia', 'crime', 'adventure']);
  });
});

describe('the about evaluation on the fixture catalog, without the language model', () => {
  let h: DbHandle;
  let report: AboutReport;
  beforeAll(async () => {
    h = await openDb('memory:');
    await loadFixtureCatalog(h.db);
    report = await runAboutEval(await loadEvalCatalog(h.db), loadAboutQueries(), { embedder: null, names: NO_NAMES });
  }, 120_000);
  afterAll(async () => {
    await h.close();
  });

  it('has one row per profile, counts the skipped explicit queries and leaves A2 and A3 unchecked', () => {
    expect(report.rows.map((r) => r.profile)).toEqual(ABOUT_PROFILES.map((p) => p.id));
    for (const r of report.rows.slice(1)) {
      expect(r.explicitUntouched).toMatchObject({ total: 0, skipped: 11 });
      expect(r.a2).toBeNull();
      expect(r.a3).toBeNull();
    }
  });

  it('keeps 3 of 5 picks in the stated era wherever the well-fitting set holds 3, for the "2010 on" profile only (A17)', () => {
    for (const r of report.rows) expect(r.a17 != null, r.profile).toBe(r.profile === 'recent');
    const recent = report.rows.find((r) => r.profile === 'recent')!;
    expect(recent.statedEra!.checked).toBeGreaterThan(0);
    expect(recent.a17).toBe(true);
  });

  it('keeps every pick with the With-kids chip to family films, for every profile (A14)', () => {
    for (const r of report.rows) {
      expect(r.kidsChip.checked).toBeGreaterThan(0);
      expect(r.a14).toBe(true);
    }
  });

  it('keeps never genres out and every child pick kids-safe (A1, A9)', () => {
    for (const r of report.rows.filter((x) => x.never)) {
      expect(r.never!.checked).toBeGreaterThan(0);
      expect(r.a1).toBe(true);
    }
    const child = report.rows.find((r) => r.profile === 'child')!;
    expect(child.child!.checked).toBeGreaterThan(0);
    expect(child.a9).toBe(true);
  });

  it('measures kids in the company: A10 when they are the only company, A11 and A13 beside others', () => {
    for (const r of report.rows) expect(r.kids != null).toBe(r.profile === 'family' || r.profile === 'parents');
    const verdicts = (id: string) => report.rows.filter((r) => r.profile === id).map((r) => [r.a10 != null, r.a11 != null, r.a12 != null, r.a13 != null]);
    expect(verdicts('family')).toEqual([[true, false, true, false]]);
    expect(verdicts('parents')).toEqual([[false, true, true, true]]);
    for (const r of report.rows.filter((x) => x.kids)) {
      expect(r.a12).toBe(true);
      expect(r.kids!.namedSolo.checked).toBeGreaterThan(0);
      expect(r.kids!.namedSolo.passed).toBe(r.kids!.namedSolo.checked);
    }
  });

  it('counts the company once (A15)', () => {
    const once = (id: string) => report.rows.find((r) => r.profile === id)!.companyOnce;
    expect(once('empty').total).toBe(12);
    expect(once('couple').total).toBe(12);
    expect(once('noir').total).toBe(0);
    for (const r of report.rows) expect(r.a15).toBe(true);
  });

  it('serves a next page with no film of the first and the same filters (A16)', () => {
    // The fixture has five family films: a kids filter leaves no second page.
    for (const r of report.rows) {
      expect(r.a16, r.profile).toBe(true);
      if (r.profile !== 'family' && r.profile !== 'child') expect(r.nextPage.picks, r.profile).toBeGreaterThan(0);
    }
    const row = (id: string) => report.rows.find((r) => r.profile === id)!.nextPage;
    expect(row('noir').never!.checked).toBeGreaterThan(0);
    expect(row('couple').ceiling!.checked).toBeGreaterThan(0);
    expect(row('child').child).not.toBeNull();
    expect(row('empty').never).toBeNull();
  });
});
