import { describe, expect, it } from 'vitest';
import { parseNeighbours, resolveTitle } from '../../../../eval/seeds.ts';
import { allocate, cohenKappa, drawSecondSample, verdict, weightedKappa } from '../validate.ts';

describe('agreement statistics', () => {
  it('gives identical ratings a weighted kappa of 1', () => {
    const a = [1, 2, 3, 4, 5, 3, 2];
    expect(weightedKappa(a, a)).toBe(1);
  });

  it('matches a hand computation of the quadratic-weighted kappa', () => {
    // O: (1,1) (2,2) (3,3) (4,5) (5,5), 0.2 each: sum w O = 0.2 / 16. Marginals 0.2 x 5 and
    // 0.2, 0.2, 0.2, 0, 0.4: sum w E = 0.2 * (0.2 * 30 + 0.2 * 15 + 0.2 * 10 + 0.4 * 30) / 16 = 4.6 / 16.
    expect(weightedKappa([1, 2, 3, 4, 5], [1, 2, 3, 5, 5])).toBeCloseTo(22 / 23, 12);
  });

  it("matches a hand computation of Cohen's kappa", () => {
    // p_o 0.8; p_e 0.4 * 0.4 + 0.6 * 0.6 = 0.52; kappa 0.28 / 0.48.
    expect(cohenKappa([1, 1, 1, 1, 0, 0, 0, 0, 0, 0], [1, 1, 1, 0, 1, 0, 0, 0, 0, 0])).toBeCloseTo(7 / 12, 12);
  });
});

describe('the second sample', () => {
  it('allocates decades by largest remainder', () => {
    const out = allocate(
      new Map([
        ['1950s', 10],
        ['1960s', 20],
        ['1970s', 33],
      ]),
      150,
    );
    expect(Object.fromEntries(out)).toEqual({ '1950s': 24, '1960s': 48, '1970s': 78 });
  });

  it('holds 150 known and 150 plot-only films, decades in proportion inside each', () => {
    const films = Array.from({ length: 700 }, (_, k) => ({ id: `Q${k + 1}`, year: 1930 + (k % 90), known: (k % 7 < 4 ? 1 : 0) as 0 | 1 }));
    const sample = drawSecondSample(films);
    const byId = new Map(films.map((f) => [f.id, f]));
    expect(sample).toHaveLength(300);
    expect(new Set(sample).size).toBe(300);
    for (const known of [0, 1]) {
      const own = sample.filter((id) => byId.get(id)!.known === known);
      expect(own).toHaveLength(150);
      const decades = new Map<string, number>();
      for (const f of films.filter((x) => x.known === known)) decades.set(`${Math.floor(f.year / 10) * 10}s`, (decades.get(`${Math.floor(f.year / 10) * 10}s`) ?? 0) + 1);
      const quota = allocate(decades, 150);
      expect([...quota.values()].reduce((s, x) => s + x, 0)).toBe(150);
      for (const [d, q] of quota) expect(own.filter((id) => `${Math.floor(byId.get(id)!.year / 10) * 10}s` === d)).toHaveLength(q);
    }
    expect(drawSecondSample(films)).toEqual(sample);
  });
});

describe('the verdict', () => {
  const ok = [
    { name: 'layer 2 anchors within one', value: '96.0%', ok: true },
    { name: 'layer 3 t kappa', value: '0.700', ok: true },
  ];
  it('is GO only when every check passed', () => {
    expect(verdict(ok)).toBe('validation: GO');
    expect(verdict([...ok, { name: 'layer 3 family kappa', value: '0.790', ok: false }])).toBe('validation: NO-GO (layer 3 family kappa)');
    expect(verdict([...ok, { name: 'layer 3', value: 'not run', ok: null }])).toBe('validation: NO-GO (layer 3 missing)');
  });
});

describe('seed neighbours', () => {
  const rows = [
    { id: 'Q1', title: 'Heat', year: 1995, sitelinks: 80 },
    { id: 'Q2', title: 'Heat', year: 1986, sitelinks: 20 },
    { id: 'Q3', title: 'Thief', year: 1981, sitelinks: 30 },
    { id: 'Q4', title: 'Thief', year: 1981, sitelinks: 5 },
  ];
  it('parses the judge lines and resolves a title by its year, one year off, and the most sitelinks', () => {
    const [s] = parseNeighbours('Heat (1995): Thief (1981); The Insider (1999);  Heat (1987)\n');
    expect(s).toEqual({ title: 'Heat', year: 1995, neighbours: [{ title: 'Thief', year: 1981 }, { title: 'The Insider', year: 1999 }, { title: 'Heat', year: 1987 }] });
    expect(resolveTitle(rows, 'Thief', 1981)).toBe('Q3');
    expect(resolveTitle(rows, 'heat', 1987)).toBe('Q2');
    expect(resolveTitle(rows, 'The Insider', 1999)).toBeNull();
    expect(() => parseNeighbours('Heat 1995: Thief (1981)')).toThrow('has no');
  });
});
