import { describe, expect, it } from 'vitest';
import { tabOf } from '../tabs.ts';

describe('the current tab', () => {
  it.each([
    ['/', 'tonight'],
    ['/search', 'search'],
    ['/similar', 'search'],
    ['/onboarding', 'taste'],
    ['/list', 'list'],
    ['/history', 'list'],
    ['/you', 'you'],
    ['/you/hidden', 'you'],
    ['/you/data', 'you'],
    ['/stats', 'you'],
    ['/about', 'you'],
  ])('%s belongs to %s', (path, tab) => expect(tabOf(path)).toBe(tab));

  it.each(['/admin', '/admin/titles', '/youth', '/nowhere'])('%s belongs to no tab', (path) => expect(tabOf(path)).toBeNull());

  it('puts the About you form under You', () => {
    expect(tabOf('/onboarding', true)).toBe('you');
    expect(tabOf('/search', true)).toBe('search');
  });
});
