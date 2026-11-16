import { describe, expect, it } from 'vitest';
import { plotOptions } from '../plot.ts';

describe('plot:fetch options', () => {
  it('reads a film limit and a time budget in minutes', () => {
    expect(plotOptions({})).toEqual({ limit: undefined, budgetMs: undefined });
    expect(plotOptions({ limit: '300', 'budget-min': '1.5' })).toEqual({ limit: 300, budgetMs: 90_000 });
  });

  it('rejects a zero, negative or non-numeric value instead of fetching without a limit', () => {
    for (const limit of ['0', '-5', 'abc', '2.5']) expect(() => plotOptions({ limit })).toThrow(/--limit/);
    for (const budget of ['0', 'soon', '-1']) expect(() => plotOptions({ 'budget-min': budget })).toThrow(/--budget-min/);
  });
});
