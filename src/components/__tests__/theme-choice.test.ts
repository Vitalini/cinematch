import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { THEME_BG, THEME_KEY, THEME_SCRIPT } from '../../app/theme.ts';

/** A browser with one storage and one <html>; `refuse` makes the storage throw, as in private mode. */
function browser(stored: string | null, refuse = false) {
  const store = new Map(stored === null ? [] : [[THEME_KEY, stored]]);
  const guard = <T>(run: () => T) => {
    if (refuse) throw new Error('no storage');
    return run();
  };
  const metas = ['light', 'dark'].map((scheme) => ({ media: `(prefers-color-scheme: ${scheme})`, content: THEME_BG.dark }));
  const root: { dataset: Record<string, string> } = { dataset: { theme: 'dark' } };
  const globals = {
    localStorage: { getItem: (k: string) => guard(() => store.get(k) ?? null), setItem: (k: string, v: string) => guard(() => void store.set(k, v)) },
    document: { documentElement: root, querySelectorAll: () => metas },
  };
  for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
  return { store, metas, root, globals };
}

const load = async () => {
  vi.resetModules();
  return import('../theme-choice.ts');
};
afterEach(() => vi.unstubAllGlobals());

describe('the theme choice', () => {
  it.each([[null, 'dark', 'dark'], ['nonsense', 'dark', 'dark'], ['dark', 'dark', 'dark'], ['light', 'light', 'light'], ['system', 'system', undefined]])(
    'stored %s reads as %s, and the head script shows %s',
    async (stored, choice, attribute) => {
      const { root, globals } = browser(stored);
      expect((await load()).readTheme()).toBe(choice);
      runInNewContext(THEME_SCRIPT, globals);
      expect(root.dataset.theme).toBe(attribute);
    },
  );

  it('stores System too, so it is not taken for a new visitor', async () => {
    const { store, metas, root } = browser(null);
    (await load()).applyTheme('system');
    expect(store.get(THEME_KEY)).toBe('system');
    expect(root.dataset.theme).toBeUndefined();
    expect(metas.map((m) => m.content)).toEqual([THEME_BG.light, THEME_BG.dark]);
  });

  it('keeps the choice for the visit when the browser refuses to store it', async () => {
    const { root } = browser(null, true);
    const { applyTheme, readTheme } = await load();
    expect(readTheme()).toBe('dark');
    applyTheme('light');
    expect([readTheme(), root.dataset.theme]).toEqual(['light', 'light']);
  });
});
