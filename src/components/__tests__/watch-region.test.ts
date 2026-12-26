import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../i18n/index.ts';

const KEY = 'cinematch.watch-region';

/** A browser with one storage; `refuse` makes the storage throw, as in private mode. */
function browser(stored: string | null, refuse = false) {
  const store = new Map(stored === null ? [] : [[KEY, stored]]);
  const guard = <T>(run: () => T) => {
    if (refuse) throw new Error('no storage');
    return run();
  };
  vi.stubGlobal('localStorage', { getItem: (k: string) => guard(() => store.get(k) ?? null), setItem: (k: string, v: string) => guard(() => void store.set(k, v)) });
  return store;
}

const load = async () => {
  vi.resetModules();
  return import('../watch-region.ts');
};
afterEach(() => vi.unstubAllGlobals());

describe('the region of the services', () => {
  it.each([[null, null], ['', null], ['XX', null], ['ca', null], ['CA', 'CA']])('stored %s reads as %s: no region is guessed', async (stored, region) => {
    browser(stored);
    expect((await load()).readWatchRegion()).toBe(region);
  });

  it('is kept in the browser', async () => {
    const store = browser(null);
    const { chooseWatchRegion, readWatchRegion } = await load();
    chooseWatchRegion('GB');
    expect([...store]).toEqual([[KEY, 'GB']]);
    expect(readWatchRegion()).toBe('GB');
  });

  it('holds for the page when the storage is blocked', async () => {
    browser(null, true);
    const { chooseWatchRegion, readWatchRegion } = await load();
    expect(readWatchRegion()).toBeNull();
    chooseWatchRegion('US');
    expect(readWatchRegion()).toBe('US');
  });

  it('is offered by its name, in the order of the names', async () => {
    const names = (await load()).watchRegions().map((r) => r.name);
    expect(names).toContain('Canada');
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')));
    expect(`${t.watch.none('United Kingdom')} ${t.watch.checked('2027-01-03')}`).toBe('No service known in the United Kingdom. Checked on 3 January.');
    expect(`${t.watch.none('Canada')} ${t.watch.checked('2027-01-03')}`).toBe('No service known in Canada. Checked on 3 January.');
    expect(t.watch.none('Caribbean Netherlands')).toBe('No service known in the Caribbean Netherlands.');
  });
});
