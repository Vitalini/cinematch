import { afterEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_ABOUT } from '../../server/about-answers.ts';
import { LOAD_LIMIT_MS } from '../LoadState.tsx';
import { limitsLine } from '../TonightFilters.tsx';
import { appliedMinutes, companyField, formWithout, isFormPart, keptCompany, presetOf, tonightProfile, withTitle } from '../tonight-request.ts';

describe('the Watching chip preset', () => {
  it('follows one single company answer and falls back to Solo', () => {
    expect(presetOf({ watchWith: ['kids'] })).toEqual({ company: 'kids', fromAnswer: true });
    expect(presetOf({ watchWith: ['partner'] })).toEqual({ company: 'couple', fromAnswer: true });
    expect(presetOf({ watchWith: ['friends'] })).toEqual({ company: 'solo', fromAnswer: true });
    expect(presetOf({ watchWith: ['kids', 'partner'] })).toEqual({ company: 'solo', fromAnswer: false });
    expect(presetOf({ watchWith: [] })).toEqual({ company: 'solo', fromAnswer: false });
    expect(presetOf(null)).toEqual({ company: 'solo', fromAnswer: false });
  });

  it('sends the company only when the chip differs from the preset', () => {
    expect(companyField('kids', 'kids')).toEqual({});
    expect(companyField('solo', 'kids')).toEqual({ company: 'solo' });
    expect(companyField('solo', 'solo')).toEqual({});
    expect(companyField(null, null)).toEqual({});
    expect(companyField('couple', null)).toEqual({ company: 'couple' });
  });

  it('sends a With kids that the person chose, also when the preset says the same', () => {
    expect(companyField('kids', 'kids', { chosen: true })).toEqual({ company: 'kids' });
    // Solo and Couple stay unsaid: the "About you" answers lean the picks only then.
    expect(companyField('solo', 'solo', { chosen: true })).toEqual({});
  });

  it('always sends the chip once the company of the request is taken back', () => {
    expect(companyField('couple', 'couple', { dropped: true })).toEqual({ company: 'couple' });
    expect(companyField(null, 'couple', { dropped: true })).toEqual({});
  });
});

describe('a part taken back', () => {
  const form = { runtime: '120', company: 'kids', chosen: true, familiarity: 'less' } as const;

  it('h12: the typed With kids leaves the form as it is, and the one of the form clears its field alone', () => {
    expect([formWithout(form, 'company'), isFormPart('company')]).toEqual([form, false]);
    expect([formWithout(form, 'form_company'), isFormPart('form_company')]).toEqual([{ ...form, company: 'solo', chosen: false }, true]);
    expect(companyField('kids', 'kids', { dropped: true, chosen: false })).toEqual({ company: 'kids' });
  });

  it('clears each other field of the form on its own', () => {
    expect([formWithout(form, 'runtime'), isFormPart('runtime')]).toEqual([{ ...form, runtime: 'any' }, true]);
    expect([formWithout(form, 'familiarity'), isFormPart('familiarity')]).toEqual([{ ...form, familiarity: 'any' }, true]);
    for (const part of ['minutes:99', 'lesser_known', 'genres'] as const) expect([formWithout(form, part), isFormPart(part)]).toEqual([form, false]);
  });
});

describe('h13: the length on the closed line of limits', () => {
  it.each<[string, Parameters<typeof appliedMinutes>, number | null]>([
    ['"shorter" alone says what it comes to', [{ seedLimits: { maxRuntimeMin: 106 } }], 106],
    ['a longer limit of the form gives way to it', [{ maxRuntimeMin: 120, seedLimits: { maxRuntimeMin: 106 } }], 106],
    ['a shorter one holds', [{ maxRuntimeMin: 90, seedLimits: { maxRuntimeMin: 106 } }], 90],
    ['a film request reads the form', [{ seedLimits: { maxRuntimeMin: 106 } }, 120], 106],
    ['before the answer the form stands', [undefined, 120], 120],
    ['no limit', [{ seedLimits: { fromYear: 2017 } }], null],
  ])('%s', (_, args, minutes) => {
    expect(appliedMinutes(...args)).toBe(minutes);
    expect(limitsLine(appliedMinutes(...args), 'solo')).toBe(minutes == null ? 'Solo · Any length' : `Solo · up to ${minutes} min`);
  });
});

describe('the company of a kept request', () => {
  const kept = (company: 'solo' | 'couple' | 'kids' | null, preset: 'solo' | 'kids' | null, { drop = [], chosen = false }: { drop?: 'company'[]; chosen?: boolean } = {}) => ({ company, chosen, preset: preset && { company: preset, fromAnswer: true }, drop });

  it('follows a preset that changed since when it only repeated its own', () => {
    expect(keptCompany(kept('solo', 'solo'), 'kids')).toBe('kids');
    expect(keptCompany(kept('kids', 'kids'), 'solo')).toBe('solo');
    expect(keptCompany(kept(null, null), 'kids')).toBe('kids');
  });

  it('stays when the person chose it', () => {
    expect(keptCompany(kept('couple', 'solo'), 'kids')).toBe('couple');
    expect(keptCompany(kept('solo', 'kids'), 'kids')).toBe('solo');
    expect(keptCompany(kept('couple', null), 'kids')).toBe('couple');
    expect(keptCompany(kept('solo', 'solo', { drop: ['company'] }), 'kids')).toBe('solo');
    expect(keptCompany(kept('kids', 'kids', { chosen: true }), 'solo')).toBe('kids');
  });
});

describe('the profile Tonight reads', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('gives up on a server that never answers', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', (_: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError')))));
    const outcome = tonightProfile().catch((err) => err.code);
    await vi.advanceTimersByTimeAsync(LOAD_LIMIT_MS);
    expect(await Promise.race([outcome, Promise.resolve().then(() => Promise.resolve()).then(() => 'waits')])).toBe('timeout');
  });

  it('only reads the profile, and keeps no answer and no year in the browser', async () => {
    const store = new Map<string, string>([['cinematch.first-run-dismissed', '1']]);
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
      get length() {
        return store.size;
      },
    });
    vi.stubGlobal('document', { documentElement: { dataset: {} } });
    const lovedAxes = { tone: 0.7, pace: 0.2, intensity: -0.4, complexity: 0.1 };
    const birthYear = new Date().getUTCFullYear() - 15;
    const calls: Array<[string, RequestInit | undefined]> = [];
    const about = { ...EMPTY_ABOUT, watchWith: ['kids'], neverGenres: ['horror'] };
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push([url, init]);
      return Response.json({ marked: 4, tasteFilms: 3, lovedAxes, birthYear, about });
    });

    const before = localStorage.length;
    const { summary, preset, minor } = await tonightProfile();
    expect(preset).toEqual({ company: 'kids', fromAnswer: true });
    expect(summary).toEqual({ marked: 4, tasteFilms: 3, lovedAxes });
    // Only whether an age rule applies leaves the call, not the year.
    expect(minor).toBe(true);
    expect(calls.map(([url, init]) => [url, init?.method])).toEqual([['/api/v1/profile', 'GET']]);
    // The summary key is the only one added, and it holds the two counts.
    expect(localStorage.length).toBe(before + 1);
    expect([...store.values()].join(' ')).not.toMatch(new RegExp(`${birthYear}|kids|horror|0\\.7`));
  });
});

describe('the profile read of a browser without a profile', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is an answer: no company, no age rule, and one GET that starts nothing', async () => {
    const calls: Array<[string, string | undefined]> = [];
    vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
    vi.stubGlobal('document', { documentElement: { dataset: {} } });
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push([url, init?.method]);
      return Response.json({ marked: 0, tasteFilms: 0, birthYear: null, about: null });
    });
    expect(await tonightProfile()).toEqual({ summary: { marked: 0, tasteFilms: 0 }, preset: presetOf(null), minor: false });
    expect(calls).toEqual([['/api/v1/profile', 'GET']]);
  });
});

describe('"Did you mean"', () => {
  it('puts the title in place of the phrase and keeps the rest of the request', () => {
    expect(withTitle('like Arival', 'Arival', 'Arrival')).toBe('like Arrival');
    expect(withTitle('something like  arival but lighter', 'Arival', 'Arrival')).toBe('something like  Arrival but lighter');
    expect(withTitle('like Casablanka please', 'Casablanka', 'Casablanca')).toBe('like Casablanca please');
    expect(withTitle('like mad  max fury', 'mad max fury', 'Mad Max: Fury Road')).toBe('like Mad Max: Fury Road');
    expect(withTitle('like Dolar', 'Dolar', '$9.99')).toBe('like $9.99');
  });
});
