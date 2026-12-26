import { beforeEach, describe, expect, it, vi } from 'vitest';

const request = { query: { kind: 'like', filmId: 'Q1', title: 'Sicario', year: 2015, modifiers: [] }, runtime: 'any', company: null, chosen: false, familiarity: 'any', preset: null, drop: [] } as const;
type Listener = (e: { persisted?: boolean }) => void;
type Tab = Awaited<ReturnType<typeof openTab>>;

/** The storage of one browser: null when it is blocked. A write reaches the other tabs as a `storage` event. */
let store: Map<string, string> | null;
let tabs: { window: object; heard: Listener[] }[];
let here: object;
const kept = () => {
  if (!store) throw new Error('blocked');
  return store;
};
const tell = () => tabs.filter((tab) => tab.window !== here).forEach((tab) => tab.heard.forEach((l) => l({})));

/** Opens a tab: its own module memory and its own `window`, one storage. */
async function openTab(path = '/you') {
  const on: Record<string, Listener[]> = { storage: [], pageshow: [] };
  const session = new Map<string, string>();
  const location = { pathname: path, reload: vi.fn(), replace: vi.fn() };
  const window = { location, addEventListener: (name: string, l: Listener) => void on[name]!.push(l) };
  tabs.push({ window, heard: on.storage! });
  const enter = () => {
    here = window;
    vi.stubGlobal('window', window);
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => session.get(k) ?? null, setItem: (k: string, v: string) => session.set(k, v), removeItem: (k: string) => session.delete(k) });
  };
  enter();
  const load = async () => {
    vi.resetModules();
    const [fresh, tonight, recent, visit, visitor, visits] = await Promise.all([import('../fresh-page.ts'), import('../tonight-session.ts'), import('../recent-searches.ts'), import('../forget-visit.ts'), import('../visitor.ts'), import('../visits.ts')]);
    return { ...fresh, ...tonight, ...recent, ...visit, ...visitor, ...visits };
  };
  return { ...(await load()), enter, location, load, back: () => on.pageshow!.forEach((l) => l({ persisted: true })) };
}

beforeEach(() => {
  store = new Map();
  tabs = [];
  vi.useFakeTimers();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept().get(k) ?? null,
    setItem: (k: string, v: string) => {
      kept().set(k, v);
      tell();
    },
    removeItem: (k: string) => {
      kept().delete(k);
      tell();
    },
  });
  return () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
});

const fill = (tab: Tab) => {
  tab.keepRequest(request);
  tab.rememberSearch('sicario');
  tab.noteUse(Date.now());
  tab.markAboutAsked();
};
const held = (tab: Tab) => ({ request: tab.lastRequest() !== null, searches: tab.recentSearches(), visits: store!.has(tab.VISITS_KEY), asked: tab.aboutAsked() });

describe('what a browser forgets', () => {
  it('a new year of birth takes the request and the searches', async () => {
    const tab = await openTab();
    fill(tab);
    expect(held(tab)).toEqual({ request: true, searches: ['sicario'], visits: true, asked: true });
    tab.forgetNamedFilms();
    expect(held(tab)).toEqual({ request: false, searches: [], visits: true, asked: true });
  });

  it('another profile takes the visits and the About you mark too', async () => {
    const tab = await openTab();
    fill(tab);
    tab.forgetProfile();
    expect(held(tab)).toEqual({ request: false, searches: [], visits: false, asked: false });
  });

  it('until it loads again, the page keeps no request and stores no search', async () => {
    const tab = await openTab();
    tab.forgetNamedFilms();
    fill(tab);
    expect(held(tab)).toMatchObject({ request: false, searches: [] });
  });

  it('with the storage blocked no request is kept, as nobody could tell the page of a change', async () => {
    store = null;
    const tab = await openTab();
    tab.keepRequest(request);
    expect(tab.lastRequest()).toBeNull();
    tab.forgetNamedFilms();
    tab.back();
    expect(tab.location.reload).toHaveBeenCalledOnce();
  });
});

describe('the full page load', () => {
  it('reaches the other tabs once each, and their old request is gone at once', async () => {
    const other = await openTab('/');
    fill(other);
    const tab = await openTab();
    expect(other.location.reload).not.toHaveBeenCalled();
    tab.forgetNamedFilms();
    expect(other.lastRequest()).toBeNull();
    other.enter();
    await vi.advanceTimersByTimeAsync(5);
    expect(other.location.reload).toHaveBeenCalledOnce();
    other.noteUse(Date.now());
    await vi.advanceTimersByTimeAsync(5);
    expect(tab.location.reload).not.toHaveBeenCalled();
  });

  it('leaves the other tabs alone after any other write', async () => {
    const other = await openTab('/');
    const tab = await openTab();
    fill(tab);
    await vi.advanceTimersByTimeAsync(5);
    expect(other.location.reload).not.toHaveBeenCalled();
  });

  it('takes a page that comes back from the back-forward cache, only after a change', async () => {
    const tab = await openTab();
    tab.back();
    expect(tab.location.reload).not.toHaveBeenCalled();
    tab.forgetNamedFilms();
    tab.back();
    expect(tab.location.reload).toHaveBeenCalledOnce();
  });

  it('waits for the saves on their way and for the one a queue starts after them, but not for ever', async () => {
    const tab = await openTab();
    let first!: () => void;
    const queue = tab.onItsWay(new Promise<void>((r) => (first = r))).then(() => tab.onItsWay(new Promise<void>((r) => setTimeout(r, 1000))));
    void tab.loadAfresh();
    await vi.advanceTimersByTimeAsync(500);
    first();
    await vi.advanceTimersByTimeAsync(900);
    expect(tab.location.reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    await queue;
    expect(tab.location.reload).toHaveBeenCalledOnce();

    void tab.onItsWay(new Promise(() => {}));
    void tab.loadAfresh('/you');
    await vi.advanceTimersByTimeAsync(tab.SAVE_LIMIT_MS);
    expect(tab.location.replace).toHaveBeenCalledExactlyOnceWith('/you');
  });

  it('hands its note to the loaded page once, and not to another screen', async () => {
    const tab = await openTab('/you/data');
    void tab.loadAfresh(undefined, 'done');
    await vi.advanceTimersByTimeAsync(5);
    const next = await tab.load();
    expect(next.takeNote()).toBe('done');
    expect(next.takeNote()).toBeNull();
    void next.loadAfresh(undefined, 'done');
    await vi.advanceTimersByTimeAsync(5);
    const later = await tab.load();
    tab.location.pathname = '/list';
    expect(later.takeNote()).toBeNull();
  });
});
