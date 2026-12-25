import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { codesOf, LANGUAGES, PLACES } from '../../data/wikidata/origin-table.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { byTitle } from '../../engine/__tests__/fixture-source.ts';
import { createPgSource } from '../../server/candidates.ts';
import { createRuntime } from '../../server/runtime.ts';
import { readArms, top20Path, type ArmTop20 } from '../arms.ts';
import { askSet, checkLines, checkPasses, coreAnswers, guardUsability, noConditionTexts, originAsks, parseTable, runCheck, scenarios, staying, storedFacts, touchedQueries, type Answered, type Ask, type Facts, type Frozen, type Part } from '../usability.ts';

const without = (...parts: Part[]) => new Set(parts);

describe('the registered rows', () => {
  it('holds every row the plan names, and leaves out those of a removed part', () => {
    expect([parseTable(), noConditionTexts(), scenarios(), touchedQueries()].map((rows) => rows.length)).toEqual([38, 18, 29, 19]);
    expect([without('fame'), without('eras'), without('seeds')].map((w) => staying(touchedQueries(), w).length)).toEqual([18, 19, 2]);
    expect(staying(scenarios(), without('fame', 'eras', 'seeds')).map((r) => r.id[0])).toEqual([...Array<string>(11).fill('h'), 'd', 'd']);
  });

  it('names only countries and languages of the table', () => {
    const known = { country: new Set(codesOf(PLACES)), language: new Set(codesOf(LANGUAGES)) };
    for (const { expect: e } of parseTable()) for (const item of e.items) if ('codes' in item) for (const code of item.codes) expect(known[item.kind.startsWith('country') ? 'country' : 'language']).toContain(code);
  });

  it('asks for every place and language in and out, and one id names one request', () => {
    const asks = askSet();
    expect(new Set(asks.map((a) => a.id)).size).toBe(asks.length);
    expect(asks).toHaveLength(3 * 38 + originAsks().length + 24 + 17);
    expect(originAsks().find((a) => a.id === 'out Danish')).toEqual({ id: 'out Danish', body: { text: 'a film, not Danish' }, expect: { items: [{ kind: 'country_out', codes: ['DK'] }] } });
    // Only the core of U5b knows the field, so the first half of U5 leaves these out.
    expect(askSet(without(), true)).toHaveLength(asks.length - 24);
    expect(askSet(without('fame')).some((a) => a.body.familiarity || a.expect.items.some((i) => i.kind === 'less_known'))).toBe(false);
  });
});

describe('the guard', () => {
  const file = readArms().find((a) => a.arm === 'E')!;
  const frozen: Frozen = {
    file,
    top20: JSON.parse(readFileSync(top20Path('E'), 'utf8')) as ArmTop20,
    k5: { catalogVersion: file.catalogVersion, engine: { q01: [['Q1', 0.5]], q28: [['Q1', 0.5]] }, kids: { tense: [['Q1', 0.5]] } },
  };
  const touched = new Set(touchedQueries().map((q) => q.id));
  const changed = (change: (fresh: Frozen) => void) => {
    const fresh = structuredClone(frozen);
    change(fresh);
    return guardUsability(frozen, fresh, touched);
  };

  it('passes the same lists', () => {
    expect(changed(() => {})).toEqual({ permitted: [], forbidden: [] });
  });

  it('fails on a changed list, a changed top 20, a changed score and a changed five outside the touched queries', () => {
    expect(changed((f) => void f.file.picks.engine!.q01!.reverse()).forbidden).toEqual(['q01']);
    expect(changed((f) => void f.top20.engine.q01!.pop()).forbidden).toEqual(['top20 q01']);
    expect(changed((f) => void (f.k5.engine.q01![0]![1] = 0.4)).forbidden).toEqual(['k5 q01']);
    expect(changed((f) => void (f.k5.kids.tense = [])).forbidden).toEqual(['k5 kids tense']);
    expect(changed((f) => void (f.file.catalogVersion = 'other')).forbidden).toEqual(['the catalogue version']);
  });

  it('permits a difference of a touched query and names it', () => {
    expect(changed((f) => {
      f.file.picks.engine!.q28!.reverse();
      f.k5.engine.q28 = [];
    })).toEqual({ permitted: ['q28', 'k5 q28'], forbidden: [] });
  });
});

describe('the check', () => {
  const ask: Ask = { id: 'invented', body: { text: 'a Danish film' }, expect: { items: [{ kind: 'country_in', codes: ['DK'] }] } };
  const films = ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8'];
  /** Eight films, of which Q8 is not Danish; an age rule refuses Q7. */
  const facts: Facts = {
    failures: async () => ({ films: new Set(films), failed: new Map([['Q8', ['country_in DK']]]) }),
    admitted: async (age) => (age == null ? null : new Set(films.filter((id) => id !== 'Q7'))),
    title: async () => 'Hidden Name',
  };
  const says = (picks: string[], rest: Partial<Answered> = {}): Answered => ({ picks, unclear: false, whole: '{}', ...rest });
  const pages = (first: string[], second: string[]) => async (_: Ask, exclude: readonly string[]) => says(exclude.length ? second : first);
  const five = films.slice(0, 5);

  it('passes picks that meet the conditions, also when fewer than five films are left', async () => {
    const result = await runCheck([ask], pages(five, ['Q6', 'Q7']), facts);
    expect(result).toMatchObject({ requests: 2, picks: 7, shortLists: 1, broken: [], cards: [] });
    expect(checkPasses(result)).toBe(true);
  });

  it('finds one broken pick, on the second page too, and a film shown twice', async () => {
    const result = await runCheck([ask], pages(five, ['Q6', 'Q8']), facts);
    expect(result.broken).toEqual([{ ask: 'invented', page: 2, filmId: 'Q8', tests: ['country_in DK'] }]);
    expect(checkPasses(result)).toBe(false);
    expect(checkLines(result)).toContain('broken conditions: 1: invented page 2 Q8 (country_in DK)');
    expect((await runCheck([ask], pages(five, ['Q6', 'Q1']), facts)).broken).toEqual([{ ask: 'invented', page: 2, filmId: 'Q1', tests: ['not shown before'] }]);
  });

  it('finds one list that is too short, unless only the picks are checked', async () => {
    const short = pages(five, ['Q6']);
    expect((await runCheck([ask], short, facts)).cards).toEqual([{ ask: 'invented', page: 2, cards: 1, expected: 2 }]);
    expect(checkPasses(await runCheck([ask], short, facts, false))).toBe(true);
  });

  it('finds a pick that the age rule refuses', async () => {
    const result = await runCheck([{ ...ask, age: 12 }], pages(five, ['Q6', 'Q7']), facts);
    expect(result.refused).toEqual([{ ask: 'invented', page: 2, filmId: 'Q7' }]);
  });

  it('finds an answer that shows a named film the age rule refuses (row d2)', async () => {
    const named: Ask = { ...ask, age: 12, expect: { items: [], seed: { filmId: 'Q7', title: 'Hidden Name', year: 2000, modifiers: [] } } };
    const leaksOf = async (answer: Answered) => (await runCheck([named], async () => answer, facts)).leaks.map((l) => l.what);
    expect(await leaksOf(says([], { unclear: true, whole: '{"note":"Q77 is another film"}' }))).toEqual([]);
    expect(await leaksOf(says(['Q1'], { whole: '{"text":"like hidden name","seed":"Q7"}' }))).toEqual(['it has cards', 'the text counts as read', 'it holds the id', 'it holds the title']);
  });
});

describe('the check against a catalogue', () => {
  const TODAY = '2026-12-25';
  let h: DbHandle;
  beforeAll(async () => {
    h = await openDb('memory:');
    await loadFixtureCatalog(h.db);
  }, 60_000);
  afterAll(() => h.close());

  it('reads the stored facts of each kind of condition', async () => {
    const facts = storedFacts(h.db, TODAY);
    const fails = async (title: string, e: Ask['expect']) => (await facts.failures(e)).failed.get(byTitle(title)) ?? [];
    const film = 'Perfect Days';
    const arrival = 'Arrival';
    expect(await fails(film, { items: [{ kind: 'country_in', codes: ['JP'] }, { kind: 'language_in', codes: ['ja'] }, { kind: 'minutes', max: 123 }] })).toEqual([]);
    expect(await fails(film, { items: [{ kind: 'country_out', codes: ['JP', 'FR'] }, { kind: 'language_out', codes: ['ja'] }, { kind: 'minutes', max: 122 }, { kind: 'genre_out', genre: 'drama' }], released: 'new', years: { from: 1970, to: 1979 } })).toEqual([
      'country_out JP/FR',
      'language_out ja',
      'at most 122 minutes',
      'genre_out drama',
      'released in the last two years',
      'released 1970 to 1979',
    ]);
    const seed = { filmId: byTitle(arrival), title: arrival, year: 2016, modifiers: ['newer' as const] };
    expect(await fails(arrival, { items: [], seed })).toEqual(['not the named film', 'newer']);
    expect(await fails(film, { items: [], seed })).toEqual([]);
  });

  it('asks the shared core as the app does', async () => {
    const embedder: Embedder = { model: 'stub', dim: EMBEDDING_DIM, embed: async (texts) => texts.map(() => Object.assign(new Float32Array(EMBEDDING_DIM), { 0: 1 })) };
    const rt = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: 'test-secret-test-secret-test-secret', loadEmbedder: async () => embedder });
    const moods = (['funny', 'tense'] as const).flatMap((moodId): Ask[] => [
      { id: moodId, body: { moodId }, expect: { items: [] } },
      { id: `${moodId} with kids`, body: { moodId, company: 'kids' }, expect: { items: [], company: 'kids' } },
      { id: `${moodId} age 12`, body: { moodId }, expect: { items: [] }, age: 12 },
    ]);
    const result = await runCheck(moods, coreAnswers(rt, TODAY), storedFacts(h.db, TODAY), false);
    expect(result).toMatchObject({ requests: 12, broken: [], refused: [] });
    expect(result.picks).toBeGreaterThan(30);
  });
});
