import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fixtureCandidates } from '../../engine/__tests__/fixture-source.ts';
import type { Candidate } from '../../engine/types.ts';
import { EMBEDDING_DIM } from '../../data/embed/model.ts';
import { fromRoot } from '../../paths.ts';
import { parseText } from '../../server/parse-text.ts';
import { buildIndex } from '../../server/search.ts';
import { textNames } from '../../server/text-names.ts';
import { loadGolden } from '../golden.ts';
import { compareParses, keepsBounds, labelBounds, loadTextLabels, parseTextLabels, phraseHolds, type ParseSummary, type Reading } from '../text.ts';

const film = (over: Partial<Candidate>): Candidate => ({ ...fixtureCandidates[0]!, ...over });
const reading = (over: Partial<Reading> = {}): Reading => ({ applied: [], dropped: [], genres: [], without: [], ...over });

describe('the text labels', () => {
  it('loads the committed label files', () => {
    const labels = loadTextLabels();
    expect(labels.people.length).toBeGreaterThan(40);
    expect(labels.titles.length).toBeGreaterThan(50);
    expect(labels.moods).toHaveLength(42);
    expect(labels.phrases.length).toBeGreaterThan(10);
  });

  it('rejects a malformed line with the file and line', () => {
    expect(() => parseTextLabels('people', '{"text":"Kubrick","expect":null}\n{"text":"Ozu"')).toThrow(/eval\/text\/people\.jsonl:2/);
    expect(() => parseTextLabels('moods', '{"text":"cozy","ok":["sleepy"]}')).toThrow(/moods\.jsonl:1/);
    expect(() => parseTextLabels('titles', '{"phrase":"Alien","expect":{"film":"Alien"},"extra":1}')).toThrow(/titles\.jsonl:1/);
    expect(() => parseTextLabels('titles', '{"phrase":"Moana","expect":{"film":"Moana","id":"tt1"}}')).toThrow(/titles\.jsonl:1/);
  });

  it('holds 41 film titles, 8 series and 16 phrases that are no title; thirteen films are named by id and year', () => {
    const titles = loadTextLabels().titles;
    expect(titles.filter((l) => 'film' in l.expect)).toHaveLength(41);
    expect(titles.filter((l) => 'series' in l.expect)).toHaveLength(8);
    expect(titles.filter((l) => 'none' in l.expect)).toHaveLength(16);
    expect(titles.find((l) => l.phrase === 'Moana')!.expect).toEqual({ film: 'Moana', id: 'Q18647981', year: 2016 });
    expect(titles.filter((l) => 'film' in l.expect && l.expect.id != null).map((l) => l.phrase)).toEqual([
      'Toy Story',
      'Shrek',
      'Finding Nemo',
      'Spirited Away',
      'Coco',
      'Moana',
      'Inside Out',
      'Le Salaire de la peur',
      'Les Quatre Cents Coups',
      'Ladri di biciclette',
      'Der Himmel über Berlin',
      'El laberinto del fauno',
      'Cidade de Deus',
    ]);
  });

  it('holds 5 titles typed alone, each named by id and year, and 6 texts that are no title', () => {
    const alone = loadTextLabels()['whole-titles'];
    expect(alone.filter((l) => 'film' in l.expect).map((l) => l.text)).toEqual(['Le Salaire de la peur', 'Sen to Chihiro no Kamikakushi', '千と千尋の神隠し', 'Das Leben der Anderen', 'Les Amants']);
    expect(alone.filter((l) => 'none' in l.expect).map((l) => l.text)).toEqual(['Le Salaire', 'Das Leben', 'system', 'victory', 'grave', 'Piccoli gangsters']);
    expect(() => parseTextLabels('whole-titles', '{"text":"Les Amants","expect":{"film":"The Lovers"}}')).toThrow(/whole-titles\.jsonl:1/);
  });
});

describe('the frozen parses', () => {
  const frozen = { 'main/q1': { moodId: 'cozy', rest: 'cozy' }, 'main/q2': { genres: ['horror'], rest: '' } };

  it('reports nothing when the parses match', () => {
    expect(compareParses(frozen, structuredClone(frozen))).toEqual([]);
  });

  it('reports a changed field by text id', () => {
    expect(compareParses(frozen, { ...frozen, 'main/q2': { genres: ['thriller'], rest: '' } })).toEqual([{ id: 'main/q2', field: 'genres' }]);
  });

  it('reports a text that is new or missing', () => {
    expect(compareParses(frozen, { 'main/q1': frozen['main/q1'], 'main/q3': {} })).toEqual([
      { id: 'main/q2', field: 'missing' },
      { id: 'main/q3', field: 'new' },
    ]);
  });

  it('lets the strict limit of q28 read one minute less than the frozen parse, and nothing else of it', async () => {
    const q28 = loadGolden(undefined, 'main').queries.find((q) => q.id === 'q28')!;
    const was = (JSON.parse(readFileSync(fromRoot('eval/text/golden-parse.json'), 'utf8')) as Record<string, ParseSummary>)['main/q28']!;
    const embedder = { model: 'stub', dim: EMBEDDING_DIM, embed: async (texts: string[]) => texts.map(() => new Float32Array(EMBEDDING_DIM)) };
    const { request } = await parseText(q28.text, { embedder, names: textNames(buildIndex([], [])) });
    expect([was.maxRuntimeMin, request.maxRuntimeMin]).toEqual([100, 99]);
    expect(compareParses({ 'main/q28': was }, { 'main/q28': { ...was, maxRuntimeMin: 99 } })).toEqual([]);
    expect(compareParses({ 'main/q28': was }, { 'main/q28': { ...was, maxRuntimeMin: 99, rest: 'x' } })).toEqual([{ id: 'main/q28', field: 'rest' }]);
  });

  it('lets only the allowed field of the allowed text change', () => {
    const was = { 'about/noir': { axisTarget: { tone: 0.8, pace: 0.3 }, rest: '' } };
    const allowed = [{ id: 'about/noir', field: 'axisTarget.tone' }];
    expect(compareParses(was, { 'about/noir': { axisTarget: { pace: 0.3 }, rest: '' } }, allowed)).toEqual([]);
    expect(compareParses(was, { 'about/noir': { axisTarget: { tone: 0.8, pace: 0.5 }, rest: '' } }, allowed)).toEqual([{ id: 'about/noir', field: 'axisTarget' }]);
    expect(compareParses(was, { 'about/noir': { axisTarget: { pace: 0.3 }, rest: '' } }, [])).toEqual([{ id: 'about/noir', field: 'axisTarget' }]);
  });
});

describe('the phrase checks', () => {
  it('holds when the reading has every expected field', () => {
    const r = reading({ applied: ['slow'], axisBounds: { pace: { max: 0.5 } }, era: { from: 1970, to: 1979 }, genres: ['thriller'] });
    expect(phraseHolds(r, { applied: ['slow'], era: { from: 1970, to: 1979 }, genres: ['thriller'] })).toBe(true);
    expect(phraseHolds(r, { applied: ['fast'] })).toBe(false);
    expect(phraseHolds(r, { genres: [] })).toBe(false);
  });

  it('matches dropped words on the fields the label names', () => {
    const r = reading({ dropped: [{ phrase: 'dark', reason: 'conflict', with: 'light' }] });
    expect(phraseHolds(r, { dropped: [{ reason: 'conflict' }] })).toBe(true);
    expect(phraseHolds(r, { dropped: [{ phrase: 'dark', reason: 'conflict', with: 'light' }] })).toBe(true);
    expect(phraseHolds(r, { dropped: [{ reason: 'not_supported' }] })).toBe(false);
    expect(phraseHolds(reading(), { dropped: [{ reason: 'conflict' }] })).toBe(false);
    expect(phraseHolds(reading(), { dropped: [] })).toBe(true);
  });

  it('matches the left-out genres as a set', () => {
    const r = reading({ genres: ['comedy'], without: ['romance', 'horror'] });
    expect(phraseHolds(r, { without: ['horror', 'romance'] })).toBe(true);
    expect(phraseHolds(r, { without: ['romance'] })).toBe(false);
    expect(phraseHolds(reading(), { without: ['romance'] })).toBe(false);
  });

  it('turns applied words and an era into bounds and checks a pick against them', () => {
    const b = labelBounds({ applied: ['slow', 'not_scary'], era: { from: 1970, to: 1979 } })!;
    expect(b).toEqual({ axisBounds: { pace: { max: 0.5 } }, era: { from: 1970, to: 1979 }, without: ['horror'] });
    const axes = { ...fixtureCandidates[0]!.mood!.axes, pace: 0.3 };
    const fits = film({ year: 1974, genres: ['thriller'], mood: { ...fixtureCandidates[0]!.mood!, axes } });
    expect(keepsBounds(fits, b)).toBe(true);
    expect(keepsBounds({ ...fits, year: 1984 }, b)).toBe(false);
    expect(keepsBounds({ ...fits, genres: ['horror'] }, b)).toBe(false);
    expect(keepsBounds({ ...fits, mood: { ...fits.mood!, axes: { ...axes, pace: 0.7 } } }, b)).toBe(false);
    expect(labelBounds({ genres: ['comedy'] })).toBeNull();
    const western = labelBounds({ without: ['western'] })!;
    expect(keepsBounds(fits, western)).toBe(true);
    expect(keepsBounds({ ...fits, genres: ['western', 'drama'] }, western)).toBe(false);
  });
});
