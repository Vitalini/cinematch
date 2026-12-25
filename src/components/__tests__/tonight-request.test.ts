import { afterEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_ABOUT } from '../../server/about-answers.ts';
import { companyField, presetOf, tonightProfile, withTitle } from '../tonight-request.ts';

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

  it('always sends the chip once the company of the request is taken back', () => {
    expect(companyField('couple', 'couple', true)).toEqual({ company: 'couple' });
    expect(companyField(null, 'couple', true)).toEqual({});
  });
});

describe('the profile Tonight reads', () => {
  afterEach(() => vi.unstubAllGlobals());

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
    const calls: Array<[string, RequestInit | undefined]> = [];
    const about = { ...EMPTY_ABOUT, watchWith: ['kids'], neverGenres: ['horror'] };
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push([url, init]);
      return Response.json({ marked: 4, tasteFilms: 3, lovedAxes, birthYear: 2011, about });
    });

    const before = localStorage.length;
    const { summary, preset, minor } = await tonightProfile();
    expect(preset).toEqual({ company: 'kids', fromAnswer: true });
    expect(summary).toEqual({ marked: 4, tasteFilms: 3, lovedAxes });
    // Only whether an age rule applies leaves the call, not the year.
    expect(minor).toBe(new Date().getUTCFullYear() - 2011 < 18);
    expect(calls.map(([url, init]) => [url, init?.method])).toEqual([['/api/v1/profile', 'GET']]);
    // The summary key is the only one added, and it holds the two counts.
    expect(localStorage.length).toBe(before + 1);
    expect([...store.values()].join(' ')).not.toMatch(/2011|kids|horror|0\.7/);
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
