import { describe, expect, it } from 'vitest';
import { TAB_HREF, tabOf } from '../tabs.ts';

it('orders the five places: the choice first, then what shapes it', () => {
  expect(Object.keys(TAB_HREF)).toEqual(['tonight', 'taste', 'list', 'search', 'you']);
});

describe('the current tab', () => {
  it.each([
    ['/', 'tonight'],
    ['/search', 'search'],
    ['/onboarding', 'taste'],
    ['/list', 'list'],
    ['/you', 'you'],
    ['/you/hidden', 'you'],
    ['/you/data', 'you'],
    ['/stats', 'you'],
    ['/about', 'you'],
    ['/new-releases', 'tonight'],
  ])('%s belongs to %s', (path, tab) => expect(tabOf(path)).toBe(tab));

  it.each(['/admin', '/admin/titles', '/youth', '/nowhere'])('%s belongs to no tab', (path) => expect(tabOf(path)).toBeNull());

  it('puts the About you form under You', () => {
    expect(tabOf('/onboarding', true)).toBe('you');
    expect(tabOf('/search', true)).toBe('search');
  });
});
