import { ESLint } from 'eslint';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AboutContent } from '../../components/AboutContent.tsx';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixture } from '../../db/load-fixture.ts';
import { tmdbDisplay } from '../../db/schema.ts';
import { tmdbShown } from '../../server/films.ts';
import { renderReason, renderReasons } from '../../server/reason-templates.ts';
import { axisWords, joinWords, t } from '../index.ts';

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

describe('reason templates', () => {
  const ctx = { title: (id: string) => ({ Q1: 'Arrival', Q2: 'Interstellar' })[id] ?? id, modifiers: [] as const };

  it('renders each fact kind as one English line', () => {
    expect(renderReason({ kind: 'similar_to_liked', filmIds: ['Q1', 'Q2'] }, ctx)).toBe('Close to Arrival and Interstellar, which you loved');
    expect(renderReason({ kind: 'similar_to_seed', filmId: 'Q1' }, ctx)).toBe('In the spirit of Arrival');
    expect(renderReason({ kind: 'similar_to_seed', filmId: 'Q1' }, { ...ctx, modifiers: ['lighter', 'shorter'] })).toBe('Like Arrival, but lighter and shorter');
    expect(renderReason({ kind: 'mood_match', moodId: 'tense', axes: { tone: 0.1, pace: 0.95, intensity: 0.45, complexity: 0.2 } }, ctx)).toBe('Fits ‘Edge of the seat’: fast pace and simple to follow');
    expect(renderReason({ kind: 'mood_match', moodId: 'cozy', axes: { tone: 0.1, pace: 0.2, intensity: 0.45, complexity: 0.5 } }, ctx)).toBeNull();
    expect(renderReason({ kind: 'matches_request', similarity: 0.5 }, ctx)).toBe('Close to what you described');
    expect(renderReason({ kind: 'matches_request', similarity: 0.5, axes: { tone: 0.95, pace: 0.5, intensity: 0.5, complexity: 0.9 } }, ctx)).toBe('Matches what you asked for: dark tone and layered');
    expect(renderReason({ kind: 'acclaim', criticScore: 0.93, awardWins: 4 }, ctx)).toBe('93% critic score, 4 award wins');
    expect(renderReason({ kind: 'acclaim', awardWins: 1 }, ctx)).toBe('1 award win');
    expect(renderReason({ kind: 'runtime_fit', minutes: 94, limit: 100 }, ctx)).toBe('94 min, inside your 100-minute limit');
    expect(renderReason({ kind: 'hidden_gem', popPct: 0.1 }, ctx)).toBe('A lesser-known pick');
    expect(renderReason({ kind: 'era_fit' }, ctx)).toBe('From the years your taste in films took shape');
  });

  it('names no age and no year in the era line', () => {
    expect(renderReason({ kind: 'era_fit' }, ctx)).not.toMatch(/\d/);
  });

  it('never leaves a pick without a reason line', () => {
    expect(renderReasons([], ctx)).toEqual([t.reasons.fallback]);
  });

  it('joins words and names only the marked axes', () => {
    expect(joinWords(['a', 'b', 'c'])).toBe('a, b and c');
    expect(axisWords({ tone: 0.5, pace: 0.6 })).toBe('');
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
    expect(await tmdbShown(h.db)).toBe(true);
    expect(renderToStaticMarkup(createElement(AboutContent, { showTmdb: true }))).toContain(t.about.tmdb);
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
