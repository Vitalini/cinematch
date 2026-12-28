import { readFileSync } from 'node:fs';
import { ESLint } from 'eslint';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AboutContent } from '../../components/AboutContent.tsx';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixture } from '../../db/load-fixture.ts';
import { fixtureFilms } from '../../engine/__tests__/fixture-source.ts';
import { tmdbDisplay } from '../../db/schema.ts';
import { tmdbShown } from '../../server/films.ts';
import { renderReason } from '../../server/reason-templates.ts';
import { axisLevel, axisStep, axisWord, axisWords, joinWords, t } from '../index.ts';

describe('UI strings come from the dictionary', () => {
  const eslint = new ESLint();
  const lint = async (code: string, filePath: string) => (await eslint.lintText(code, { filePath }))[0]!.messages.map((m) => m.ruleId);

  it('fails lint on a raw string in a component or page', async () => {
    expect(await lint(`export const A = () => <p>Hello there</p>;\n`, 'src/components/Raw.tsx')).toContain('no-restricted-syntax');
    expect(await lint(`export const A = () => <input placeholder="Search" />;\n`, 'src/app/raw/page.tsx')).toContain('no-restricted-syntax');
    expect(await lint(`export const A = () => <p>{'Hello'}</p>;\n`, 'src/components/Raw.tsx')).toContain('no-restricted-syntax');
  });

  it('passes lint for dictionary strings and punctuation', async () => {
    const ok = `import { t } from '../i18n/index.ts';\nexport const A = () => <p className="x">{t.app.name} · 1</p>;\n`;
    expect(await lint(ok, 'src/components/Ok.tsx')).toEqual([]);
  });
});

describe('d4: a fixed text names no film', () => {
  const comments = /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm;
  const texts = readFileSync(new URL('../en.ts', import.meta.url), 'utf8').replace(comments, '');

  it('holds no title, as a hint, an example or a placeholder', () => {
    const named = fixtureFilms.map((f) => f.title).filter((title) => new RegExp(`(?<![\\p{L}\\p{N}])${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(texts));
    expect(named).toEqual([]);
    expect(texts).not.toMatch(/(?:e\.g\.|such as|\blike)\s+[“"]?\p{Lu}/u);
  });

  it('says what "newer" needs without a film (row c62)', () => {
    expect(t.understood.dropped.needs_film('newer')).toBe('Not used: “newer”. It needs a film to compare with: type “like”, the title, then “but newer”.');
  });
});

describe('reason templates', () => {
  const ctx = { title: (id: string) => ({ Q1: 'Arrival', Q2: 'Interstellar' })[id] ?? id, modifiers: [] as const, asked: {} };

  it('renders each fact kind as one English sentence', () => {
    expect(renderReason({ kind: 'similar_to_liked', filmIds: ['Q1', 'Q2'] }, ctx)).toBe('Close to Arrival and Interstellar, which you loved.');
    expect(renderReason({ kind: 'similar_to_seed', filmId: 'Q1' }, { ...ctx, modifiers: ['lighter', 'shorter'] })).toBe('Like Arrival, but lighter and shorter.');
    expect(renderReason({ kind: 'mood_match', moodId: 'tense', axes: { tone: 0.8, pace: 0.95, intensity: 0.75, complexity: 0.2 } }, ctx)).toBe('Fits “Edge of the seat”: dark tone, intense.');
    expect(renderReason({ kind: 'matches_request', similarity: 0.5 }, ctx)).toBe('Close to what you described.');
    expect(renderReason({ kind: 'hidden_gem', popPct: 0.1 }, ctx)).toBe('A lesser-known film.');
    expect(renderReason({ kind: 'close_mood', moodId: 'cozy' }, ctx)).toBe('Close to “Cozy”.');
    expect(renderReason({ kind: 'era_fit' }, ctx)).toBe('From the years your taste in films took shape.');
  });

  it('has a noun for every genre', () => {
    expect(Object.keys(t.genreNouns)).toEqual(Object.keys(t.genres));
  });

  it('names no age and no year in the era line', () => {
    expect(renderReason({ kind: 'era_fit' }, ctx)).not.toMatch(/\d/);
  });

  it('joins words and names only the axes outside the middle', () => {
    expect(joinWords(['a', 'b', 'c'])).toBe('a, b and c');
    expect(axisWords({ tone: 0.5, pace: 0.6 })).toBe('');
    expect(axisWords({ tone: 0.7, pace: 0, intensity: 0.2 })).toBe('slow pace, gentle and dark tone');
  });
});

describe('the axis scale', () => {
  it('has three words, with both limits in the middle', () => {
    expect([0, 0.39, 0.4, 0.6, 0.61, 1].map(axisLevel)).toEqual(['low', 'low', 'mid', 'mid', 'high', 'high']);
    expect(axisLevel(0.6000000000000001)).toBe('mid');
    expect([0.25, 0.5, 0.75].map((v) => axisWord('intensity', v))).toEqual(['gentle', 'some tension', 'intense']);
  });

  it('has five steps', () => {
    expect([0, 0.25, 0.5, 0.75, 1].map(axisStep)).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('About page', () => {
  let h: DbHandle;
  beforeAll(async () => {
    h = await openDb('memory:');
    await loadFixture(h.db);
  }, 60_000);
  afterAll(async () => {
    await h.close();
  });

  it('credits Wikipedia and Wikidata, and shows the TMDB notice only when TMDB data is stored', async () => {
    expect(await tmdbShown(h.db)).toBe(false);
    const html = renderToStaticMarkup(createElement(AboutContent, { showTmdb: await tmdbShown(h.db) }));
    expect(html).toContain('Wikipedia');
    expect(html).toContain('CC BY-SA 4.0');
    expect(html).toContain('Wikidata');
    expect(html).toContain('CC0');
    expect(html).not.toContain('TMDB');

    await h.db.insert(tmdbDisplay).values({ filmId: 'Q27590871', tmdbId: 1 });
    vi.stubEnv('TMDB_API_TOKEN', '');
    expect(await tmdbShown(h.db)).toBe(false);
    vi.stubEnv('TMDB_API_TOKEN', 'test-token');
    expect(await tmdbShown(h.db)).toBe(true);
    vi.unstubAllEnvs();
    const credited = renderToStaticMarkup(createElement(AboutContent, { showTmdb: true }));
    expect(credited).toContain(t.about.tmdb);
    expect(credited).not.toContain(t.about.tmdbImages);
    // The repository holds no logo: without the file the credit is words alone.
    expect(credited).not.toContain('tmdb-logo.svg');
    expect(renderToStaticMarkup(createElement(AboutContent, { showTmdb: true, showLogo: true }))).toContain('<img src="/tmdb-logo.svg"');
    expect(renderToStaticMarkup(createElement(AboutContent, { showTmdb: true, showImages: true }))).toContain(t.about.tmdbImages);
  });
});

describe('About you copy', () => {
  /** Every string of a block, templates filled with sample values. */
  const texts = (v: unknown): string[] =>
    typeof v === 'string' ? [v] : typeof v === 'function' ? [String(v('x', 1))] : Object.values(v as object).flatMap(texts);

  it('has no empty text', () => {
    const all = texts(t.aboutYou);
    expect(all.length).toBeGreaterThan(40);
    expect(all.filter((s) => !s.trim())).toEqual([]);
  });

  it('writes era phrases for a sentence, without the dash of the labels', () => {
    for (const era of Object.values(t.aboutYou.eras)) {
      expect(era.label).toMatch(/\S/);
      expect(era.phrase).not.toContain('–');
    }
  });
});

describe('stats counts', () => {
  it('counts films and series together as titles, never as films', () => {
    const lines = [t.stats.favouriteMeta(1), t.stats.favouriteMeta(3), t.stats.barLabel('May 2026', 2), t.stats.lowData(1), t.stats.personNote(2)];
    expect(lines).toEqual(['1 title', '3 titles', 'May 2026: 2 titles', 'Rate 1 more title to see your favourites.', 'A name shows up once you have seen 2 titles with them.']);
  });
});
