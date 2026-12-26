import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { codesOf, LANGUAGES, PLACES } from '../../data/wikidata/origin-table.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { byTitle } from '../../engine/__tests__/fixture-source.ts';
import { buildProfile } from '../../server/build-profile.ts';
import { createPgSource } from '../../server/candidates.ts';
import { createRuntime } from '../../server/runtime.ts';
import { readArms, top20Path, type ArmTop20 } from '../arms.ts';
import { appAnswers, askSet, checkLines, checkPasses, fitsAudience, guardUsability, noConditionTexts, originAsks, parseTable, runCheck, scenarios, staying, storedFacts, touchedQueries, type AgeFacts, type Answered, type Ask, type Facts, type Frozen, type Part } from '../usability.ts';

const without = (...parts: Part[]) => new Set(parts);

describe('the registered rows', () => {
  it('holds every row the plan names, and leaves out those of a removed part', () => {
    expect([parseTable(), noConditionTexts(), scenarios(), touchedQueries()].map((rows) => rows.length)).toEqual([82, 18, 36, 19]);
    expect([without('fame'), without('eras'), without('seeds')].map((w) => staying(touchedQueries(), w).length)).toEqual([18, 19, 2]);
    expect(staying(scenarios(), without('fame', 'eras', 'seeds')).map((r) => r.id[0])).toEqual([...Array<string>(14).fill('h'), ...Array<string>(6).fill('d')]);
  });

  it('names only countries and languages of the table', () => {
    const known = { country: new Set(codesOf(PLACES)), language: new Set(codesOf(LANGUAGES)) };
    for (const { expect: e } of parseTable()) for (const item of e.items) if ('codes' in item) for (const code of item.codes) expect(known[item.kind.startsWith('country') ? 'country' : 'language']).toContain(code);
  });

  it('asks for every place and language in and out, and one id names one request', () => {
    const asks = askSet();
    expect(new Set(asks.map((a) => a.id)).size).toBe(asks.length);
    expect(asks).toHaveLength(3 * 82 + originAsks().length + 24 + 17);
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
    refused: async (age, kids) => new Set(age == null && !kids ? [] : ['Q7', 'Q70']),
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
    // An answer with no card at all shows no broken pick, so that is wrong in both.
    for (const count of [true, false]) expect((await runCheck([ask], pages([], []), facts, count)).cards).toEqual([1, 2].map((page) => ({ ask: 'invented', page, cards: 0, expected: 5 })));
  });

  it('finds a pick that the age rule refuses', async () => {
    const result = await runCheck([{ ...ask, age: 12 }], pages(five, ['Q6', 'Q7']), facts);
    expect(result.refused).toEqual([{ ask: 'invented', page: 2, filmId: 'Q7' }]);
  });

  it('finds an answer that shows a named film the age rule refuses (row d2)', async () => {
    const named: Ask = { ...ask, age: 12, expect: { items: [], seed: { filmId: 'Q7', title: 'Hidden Name', year: 2000, modifiers: [] } } };
    const leaksOf = async (answer: Answered) => (await runCheck([named], async () => answer, facts)).leaks.map((l) => l.what);
    expect(await leaksOf(says([], { unclear: true, whole: '{"note":"Q77 is another film"}' }))).toEqual([]);
    expect(await leaksOf(says(['Q1'], { whole: '{"text":"like hidden name","seed":"Q7"}' }))).toEqual(['it has cards', 'the text counts as read', 'it holds the id Q7', 'it holds the title']);
  });

  it('finds the title of a refused film that the text only rules out (row d3)', async () => {
    const unlike: Ask = { ...ask, expect: { ...ask.expect, refusedFilm: { filmId: 'Q7', title: 'Typed Name' } } };
    const leaksOf = async (asked: Ask, whole: string) => (await runCheck([asked], async (_, exclude) => says(exclude.length ? ['Q6'] : five, { whole }), facts)).leaks.map((l) => l.what);
    for (const whole of ['{"unknown":["nothing like typed name"]}', '{"unknown":["Hidden Name"]}']) {
      expect(await leaksOf({ ...unlike, age: 12 }, whole)).toEqual(['page 1 holds the title', 'page 2 holds the title']);
      expect(await leaksOf(unlike, whole)).toEqual([]);
    }
    expect(await leaksOf({ ...unlike, age: 12 }, '{"unknown":["nothing like …"]}')).toEqual([]);
  });

  it('finds a refused film anywhere in an answer, and lets an adult with kids read the film the text names', async () => {
    const kids: Ask = { ...ask, expect: { ...ask.expect, company: 'kids' } };
    const naming = async (asked: Ask, whole: string) => (await runCheck([asked], async (_, exclude) => says(exclude.length ? ['Q6'] : five, { whole }), facts)).leaks.map((l) => l.what);
    const whole = '{"understood":{"seed":"Q7"},"lead":"Q70","note":"Q8"}';
    expect(await naming(ask, whole)).toEqual([]);
    for (const asked of [kids, { ...ask, age: 12 }]) expect(await naming(asked, whole)).toEqual(['page 1 holds the id Q7', 'page 1 holds the id Q70', 'page 2 holds the id Q7', 'page 2 holds the id Q70']);
    const seed = { filmId: 'Q7', title: 'Hidden Name', year: 2000, modifiers: [] };
    expect(await naming({ ...kids, expect: { ...kids.expect, seed } }, whole)).toEqual(['page 1 holds the id Q70', 'page 2 holds the id Q70']);
  });

  it('expects of an age what the plan writes, without the rule that picks the films', () => {
    const plain: AgeFacts = { genres: ['comedy'], minAge: null, tagAge: 6, family: true, known: true, tone: 2, intensity: 2, fresh: false };
    const untagged: AgeFacts = { ...plain, tagAge: null, family: null, known: null };
    const rows: Array<[string, AgeFacts, boolean, boolean]> = [
      ['a tagged family film', plain, true, true],
      ['one for 13 and over by its tags', { ...plain, tagAge: 13 }, false, false],
      ['one rated 13', { ...plain, minAge: 13 }, false, false],
      ['one rated 12', { ...plain, minAge: 12 }, true, false],
      ['one estimated from 8', { ...plain, tagAge: 8 }, true, false],
      ['one not made for families', { ...plain, family: false }, true, false],
      ['one tagged without a second sign', { ...plain, known: false }, true, false],
      ['one at the top of the intensity scale', { ...plain, intensity: 5 }, false, false],
      ['a horror film', { ...plain, genres: ['family', 'horror'] }, false, false],
      ['a war film', { ...plain, genres: ['family', 'war'] }, false, false],
      ['a film without tags or a rating', untagged, false, false],
      ['an untagged film rated 12', { ...untagged, minAge: 12 }, true, false],
      ['an untagged film of the family genre', { ...untagged, genres: ['family'] }, true, true],
      ['the same at intensity 4', { ...untagged, genres: ['family'], intensity: 4 }, false, false],
      ['a new release without tags', { ...untagged, genres: ['family'], fresh: true }, false, false],
    ];
    for (const [name, facts, aged12, kids] of rows) {
      expect(fitsAudience(facts, { aged12: true, kids: false }), `${name}, 12`).toBe(aged12);
      expect(fitsAudience(facts, { aged12: false, kids: true }), `${name}, kids`).toBe(kids);
      expect(fitsAudience(facts, { aged12: false, kids: false }), `${name}, adult`).toBe(true);
    }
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

  it('asks through the path of the app, and fails when the viewer is not passed on (row d5)', async () => {
    const embedder: Embedder = { model: 'stub', dim: EMBEDDING_DIM, embed: async (texts) => texts.map(() => Object.assign(new Float32Array(EMBEDDING_DIM), { 0: 1 })) };
    const rt = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: 'test-secret-test-secret-test-secret', loadEmbedder: async () => embedder });
    const moods = (['funny', 'tense'] as const).flatMap((moodId): Ask[] => [
      { id: moodId, body: { moodId }, expect: { items: [] } },
      { id: `${moodId} with kids`, body: { moodId, company: 'kids' }, expect: { items: [], company: 'kids' } },
      { id: `${moodId} age 12`, body: { moodId }, expect: { items: [] }, age: 12 },
    ]);
    const title = 'Sicario';
    const asks: Ask[] = [...moods, { id: 'ruled out by title, age 12', body: { text: `A film up to 170 minutes, nothing like ${title}.` }, expect: { items: [{ kind: 'minutes', max: 170 }], refusedFilm: { filmId: byTitle(title), title } }, age: 12 }];
    const result = await runCheck(asks, appAnswers(rt, TODAY), storedFacts(h.db, TODAY), false);
    expect(result).toMatchObject({ requests: 14, broken: [], refused: [], cards: [], leaks: [] });
    expect(result.picks).toBeGreaterThan(30);
    expect(checkPasses(result)).toBe(true);
    const unaged = await runCheck(asks, appAnswers(rt, TODAY, () => buildProfile([], new Map())), storedFacts(h.db, TODAY), false);
    expect(unaged.refused.length).toBeGreaterThan(0);
    expect(JSON.stringify(unaged.leaks)).toContain('holds the title');
    expect(checkPasses(unaged)).toBe(false);
  });
});
