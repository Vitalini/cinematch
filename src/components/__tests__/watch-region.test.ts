import { afterEach, describe, expect, it, vi } from 'vitest';
import { WATCH_REGIONS } from '../../data/tmdb/watch.ts';
import { t } from '../../i18n/index.ts';
import { regionOfZone } from '../zone-regions.ts';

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
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the region of the services', () => {
  it.each([[null, null], ['', null], ['XX', null], ['ca', null], ['CA', 'CA']])('stored %s reads as %s', async (stored, region) => {
    browser(stored);
    expect((await load()).readWatchRegion()).toBe(region);
  });

  // The test server runs in one zone; the browser of a person can be in any.
  const settings = (languages: string[], timeZone: string) => {
    vi.stubGlobal('navigator', { languages });
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone } as Intl.ResolvedDateTimeFormatOptions);
  };

  it.each([
    ['the region of the language', ['en-CA', 'fr-FR'], 'Europe/Paris', 'CA'],
    ['the first language that has a region', ['en', 'zh-Hant-TW', 'en-US'], 'Europe/Paris', 'TW'],
    ['the time zone for a language alone', ['en', 'uk'], 'America/Toronto', 'CA'],
    ['the time zone for a region that is no country', ['es-419'], 'America/Argentina/Buenos_Aires', 'AR'],
    ['the time zone for a broken language', ['not a language'], 'Asia/Tokyo', 'JP'],
    ['the time zone by the older name', [], 'Asia/Calcutta', 'IN'],
    ['nothing for a language alone and no country', ['en'], 'UTC', null],
    ['nothing for an unknown zone', ['fr'], 'Europe/Nowhere', null],
  ])('comes from the browser: %s', async (_, languages, zone, region) => {
    const store = browser(null);
    settings(languages, zone);
    const { browserRegion, readWatchRegion } = await load();
    expect(browserRegion()).toBe(region);
    expect(readWatchRegion()).toBeNull();
    expect(store.size).toBe(0);
  });

  it('is known for every time zone with a country', () => {
    const none = Intl.supportedValuesOf('timeZone').filter((zone) => !WATCH_REGIONS.has(regionOfZone(zone) ?? ''));
    expect(none.filter((zone) => !/^(?:Etc\/|UTC$|GMT$)/.test(zone))).toEqual([]);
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
