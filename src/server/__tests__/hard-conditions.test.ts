import { describe, expect, it } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { openDb } from '../../db/client.ts';
import { film as filmRow, profile as profileRow } from '../../db/schema.ts';
import { parseTable } from '../../eval/usability.ts';
import { fixtureCentroids, fixtureTaggedCandidates, input } from '../../engine/__tests__/fixture-source.ts';
import { familyFilm } from '../../engine/filters.ts';
import { createMemorySource } from '../../engine/memory-source.ts';
import type { Candidate, RecommendProfile, StatedTaste } from '../../engine/types.ts';
import type { FirstReading } from '../parse-text.ts';
import { loadProfile } from '../profile.ts';
import { addReaction } from '../reactions.ts';
import { recommendCore, type CoreDeps, type CoreFilm, type CoreInput } from '../recommend-core.ts';
import type { Removal } from '../request-parts.ts';
import { buildIndex } from '../search.ts';

/** The shared core on small catalogues made for one rule each, as the app and the public API call it. */

const TODAY = '2026-06-01';
const embedder: Embedder = { model: 'stub', dim: EMBEDDING_DIM, embed: async (texts) => texts.map(() => new Float32Array(EMBEDDING_DIM).fill(EMBEDDING_DIM ** -0.5)) };
const family = fixtureTaggedCandidates.find((c) => familyFilm(c) && c.minAge != null)!;
const VARIED = ['drama', 'comedy', 'crime', 'romance', 'fantasy', 'war', 'history', 'mystery', 'action', 'family', 'animation'];
let last = 0;
/** An ordinary film: 80 minutes, not widely known, French, with facts of its own. */
const film = (over: Partial<Candidate> = {}): Candidate => {
  const n = last++;
  return { ...family, id: `Q${9_000_000 + n}`, embedding: fixtureTaggedCandidates[n % fixtureTaggedCandidates.length]!.embedding, primaryGenre: VARIED[n % VARIED.length]!, seriesQid: null, franchiseQid: null, year: 1960 + ((n * 7) % 60), releaseDate: null, runtimeMin: 80, popPct: 0.5, countryCodes: ['FR'], languageCodes: ['fr'], ...over };
};
const films = (n: number, over: Partial<Candidate> = {}) => Array.from({ length: n }, () => film(over));

interface Setting extends Partial<Pick<CoreInput, 'explicit' | 'allowed' | 'refuseSeries'>>, Partial<Pick<CoreDeps<CoreFilm>, 'originReady'>> {
  first?: FirstReading;
  /** Takes the text the optional parser gets. */
  read?(text: string): void;
  /** The words the catalogue knows; without it, all. */
  knows?: readonly string[];
  profile?: Partial<RecommendProfile>;
}
type Asked = CoreInput['body'];

/** Asks the core about `catalogue`. `named`: films a text can name by title. */
function core(catalogue: readonly Candidate[], { first, read, knows, profile = {}, originReady, ...rest }: Setting = {}, named: ReadonlyArray<{ id: string; title: string; year: number }> = []) {
  const byId = new Map(catalogue.map((c) => [c.id, c]));
  const titles = new Map(named.map((n) => [n.id, n.title]));
  const index = buildIndex(named.map((n) => ({ ...n, kind: 'film' as const, sitelinks: 100, embedded: true, hidden: false })), []);
  return async (body: Asked) => {
    const answer = await recommendCore(
      {
        source: createMemorySource(catalogue, fixtureCentroids),
        catalogVersion: 'test',
        embedder: async () => embedder,
        searchIndex: async () => index,
        films: async (ids) => ids.flatMap((id) => (byId.has(id) ? [{ id, title: titles.get(id) ?? id, year: byId.get(id)!.year, runtimeMin: byId.get(id)!.runtimeMin, genres: byId.get(id)!.genres }] : [])) as never,
        knowsWord: async (words) => !knows || words.some((w) => knows.includes(w)),
        ...((first || read) && { parseFirst: async (text: string) => (read?.(text), first ?? null) }),
        ...(originReady && { originReady }),
      },
      { body, today: TODAY, profile: async () => ({ ...input().profile, ...profile }), ...rest },
    );
    return { ...answer, ids: answer.picks.map((p) => p.film.id), conditions: (answer.understood.conditions ?? []).map((c) => c.id) };
  };
}
const sorted = (list: readonly Candidate[]) => list.map((c) => c.id).sort();
const rowOf = (id: string) => parseTable().find((r) => r.id === id)!;
const bodyOf = (id: string): Asked => ({ text: rowOf(id).text, ...rowOf(id).form }) as Asked;

describe('a page with fewer films than it has room for', () => {
  it('h1: shows every film that meets the limits, and fills five from one series', async () => {
    const other = films(8, { genres: ['war'], primaryGenre: 'war' });
    const read = async (passing: Candidate[]) => {
      const { ids, understood } = await core([...passing, ...other])({ text: 'a comedy' });
      return [ids.length, understood.limits];
    };
    const comedy = { genres: ['comedy'], primaryGenre: 'comedy' };
    expect(await read([])).toEqual([0, ['genres']]);
    expect(await read(films(1, comedy))).toEqual([1, ['genres']]);
    expect(await read(films(4, comedy))).toEqual([4, ['genres']]);
    expect(await read(films(6, { ...comedy, seriesQid: 'Q42', year: 1990 }))).toEqual([5, undefined]);
  });
});

describe('one condition taken back by its id', () => {
  it('h2: brings only the films of that condition back, on the next page too', async () => {
    const thriller = { genres: ['thriller'] };
    const nordic = films(6, { ...thriller, countryCodes: ['SE'] });
    const shared = film({ ...thriller, countryCodes: ['DK', 'US'] });
    const ask = core([...nordic, shared, ...films(4, { ...thriller, countryCodes: ['US'] }), ...films(4, { ...thriller, countryCodes: ['FR'] })]);
    const pages = async (drop: Removal[]) => {
      const one = await ask({ ...bodyOf('c10'), drop });
      return [...one.ids, ...(await ask({ ...bodyOf('c10'), drop, exclude: one.ids })).ids].sort();
    };
    expect(await pages([])).toEqual(sorted(nordic));
    expect(await pages(['country_out:US'])).toEqual(sorted([...nordic, shared]));
    expect((await ask({ ...bodyOf('c10'), drop: ['country_out:US'] })).conditions).toEqual(['country_in:DK-FI-IS-NO-SE']);
  });

  it('h3: takes one of two genres back, and the other still holds', async () => {
    const adventure = ['adventure'];
    const ordinary = films(9, { genres: adventure });
    const western = film({ genres: [...adventure, 'western'] });
    const musical = film({ genres: [...adventure, 'music'] });
    const ask = core([...ordinary, western, musical]);
    const one = await ask({ ...bodyOf('c32'), drop: ['genre_out:western'] });
    const two = await ask({ ...bodyOf('c32'), drop: ['genre_out:western'], exclude: one.ids });
    expect([one.ids.length, two.ids.length]).toEqual([5, 5]);
    expect([...one.ids, ...two.ids].sort()).toEqual(sorted([...ordinary, western]));
    // The bulk control of an older page changes nothing.
    expect((await ask({ ...bodyOf('c32'), drop: ['without'] })).conditions.sort()).toEqual(['genre_out:music', 'genre_out:western']);
  });

  it('h4: the next time limit of the text holds once the lowest is gone', async () => {
    const ask = core(films(5, { genres: ['comedy'] }));
    const limit = async (drop: Removal[]) => (await ask({ ...bodyOf('c29'), drop })).understood.maxRuntimeMin;
    expect([await limit([]), await limit(['minutes:89']), await limit(['minutes:89', 'minutes:119'])]).toEqual([89, 119, undefined]);
  });

  it('h6: a typed limit leaves, and the limit of the form still holds', async () => {
    const ask = core(films(5));
    const text = 'a comedy under 100 minutes';
    const limit = async (body: Partial<Asked>) => (await ask({ text, ...body })).understood.maxRuntimeMin;
    expect([await limit({ maxRuntimeMin: 120 }), await limit({ maxRuntimeMin: 120, drop: ['minutes:99'] }), await limit({ drop: ['minutes:99'] })]).toEqual([99, 120, undefined]);
  });
});

describe('with kids', () => {
  const kidsFilms = films(3, { countryCodes: ['JP'] });
  const adult = films(6, { countryCodes: ['JP'], genres: ['horror'], minAge: 17 });
  const pool = [...kidsFilms, ...adult];

  it('h7: no typed company replaces the choice of the form, in the app and in the public API', async () => {
    const { text, company } = bodyOf('c33');
    for (const { ids, understood } of [await core(pool)({ text, company }), await core(pool, { explicit: { company } })({ text })]) {
      expect(understood.company).toBe('kids');
      expect(ids.sort()).toEqual(sorted(kidsFilms));
    }
  });

  it('holds when only the text says it, whatever the form says', async () => {
    const text = 'a Japanese film with the kids';
    expect((await core(pool)({ text, company: 'couple' })).understood.company).toBe('kids');
    expect((await core(pool, { explicit: { company: 'couple' } })({ text })).understood.company).toBe('kids');
  });

  it('is only a default when it comes from "About you": a typed company replaces it', async () => {
    const stated = { watchWith: ['kids' as const], lovedGenres: [], neverGenres: [], eras: [], intensity: null };
    const ask = core(pool, { profile: { stated } });
    expect((await ask({ text: 'a Japanese film' })).understood.company).toBe('kids');
    expect((await ask({ text: 'a Japanese film for date night' })).understood.company).toBe('couple');
  });

  it('c38: a subject asks neither for kids nor for less widely known films', async () => {
    const { understood, conditions } = await core(pool)(bodyOf('c38'));
    expect(understood.company).toBe('couple');
    expect(understood).not.toHaveProperty('lesserKnown');
    expect(conditions).toEqual([]);
  });
});

describe('h8: the optional parser of the app decides no condition', () => {
  const firsts: Array<[string, FirstReading['request'] & Record<string, unknown>]> = [
    ['misses everything', {}],
    ['adds conditions of its own', { company: 'kids', lesserKnown: true, maxRuntimeMin: 200, genres: ['comedy'], withoutGenres: [], origins: [{ kind: 'country_in', codes: ['US'] }] }],
  ];
  const KEYS = ['company', 'conditions', 'genres', 'era', 'releasedSince', 'maxRuntimeMin', 'lesserKnown', 'unknown'] as const;
  const comedy = film({ countryCodes: ['JP'], genres: ['comedy'] });
  const thriller = film({ countryCodes: ['JP'], genres: ['thriller'] });
  const pool = [comedy, thriller, film({ genres: ['horror'], countryCodes: ['IT'], year: 1975 }), ...films(3, { popPct: 0.9 })];

  it.each(firsts)('%s', async (_, request) => {
    for (const id of ['c02', 'c04', 'c07', 'c10', 'c20', 'c33']) {
      const rules = await core(pool)(bodyOf(id));
      const both = await core(pool, { first: { request, rest: '' } })(bodyOf(id));
      for (const key of KEYS) expect(both.understood[key], `${id} ${key}`).toEqual(rules.understood[key]);
      if (id === 'c02') expect(both.ids).toEqual([thriller.id]);
    }
  });
});

describe('the optional parser reads no refused word', () => {
  it.each([
    ['a comedy, nothing like Parasite', 'a comedy'],
    ['a slow thriller, not American', 'a slow thriller'],
    ['nothing scary', undefined],
    ['a quiet drama', 'a quiet drama'],
  ])('%s', async (text, wish) => {
    const got: string[] = [];
    await core(films(5), { read: (t) => got.push(t.replace(/[\s,]+$/, '')) })({ text });
    expect(got).toEqual(wish == null ? [] : [wish]);
  });
});

describe('h12: the typed "for the kids" and the "With kids" of the form are two items', () => {
  const pool = films(2);
  const { text } = bodyOf('c63');
  const read = async (body: Partial<Asked>, stated?: StatedTaste) => {
    const { understood } = await core(pool, { profile: { stated } })({ text, ...body });
    return [understood.company, understood.typedKids ?? false, understood.limits!.filter((l) => l.endsWith('company'))];
  };

  it('no single removal clears both', async () => {
    expect(await read({ company: 'kids' })).toEqual(['kids', true, ['company', 'form_company']]);
    expect(await read({ company: 'kids', drop: ['company'] })).toEqual(['kids', false, ['form_company']]);
    // The page clears its own field; an id of the form in `drop` changes nothing.
    expect(await read({ company: 'solo' })).toEqual(['kids', true, ['company']]);
    expect(await read({ company: 'kids', drop: ['form_company'] })).toEqual(['kids', true, ['company', 'form_company']]);
    expect(await read({ company: 'solo', drop: ['company'] })).toEqual(['solo', false, []]);
  });

  it('the kids of the "About you" answers count as those of the form', async () => {
    const stated: StatedTaste = { watchWith: ['kids'], lovedGenres: [], neverGenres: [], eras: [], intensity: null };
    expect(await read({}, stated)).toEqual(['kids', true, ['company', 'form_company']]);
  });
});

describe('the facts behind a condition', () => {
  it('h9: gives no picks until the countries are there, as long as one such condition is left', async () => {
    const ask = core(films(5, { genres: ['thriller'] }), { originReady: async () => false });
    const read = async (drop: Removal[]) => {
      const { ids, understood } = await ask({ ...bodyOf('c10'), drop });
      expect(understood.limits).toEqual(understood.notReady ? understood.conditions?.map((c) => c.id) : undefined);
      return [ids.length, understood.notReady];
    };
    expect(await read([])).toEqual([0, ['country_in:DK-FI-IS-NO-SE', 'country_out:US']]);
    expect(await read(['country_out:US'])).toEqual([0, ['country_in:DK-FI-IS-NO-SE']]);
    expect(await read(['country_out:US', 'country_in:DK-FI-IS-NO-SE'])).toEqual([5, undefined]);
    expect((await ask({ text: 'a thriller' })).ids).toHaveLength(5);
  });

  it('h10: a film of two countries is French, and is not "not American"', async () => {
    const both = film({ countryCodes: ['US', 'FR'] });
    expect((await core([both])({ text: 'a French film' })).ids).toEqual([both.id]);
    expect((await core([both])({ text: 'a film, not American' })).ids).toEqual([]);
  });

  it('h11: a film without the fact fails the condition, in and out', async () => {
    const bare = [film({ countryCodes: [], languageCodes: [], popPct: null, runtimeMin: null }), film({ countryCodes: null, languageCodes: null, popPct: null, runtimeMin: null })];
    for (const text of ['a French film', 'a film, not French', 'a film in French', 'a film, not in French', 'a hidden gem', 'a film under two hours']) expect((await core(bare)({ text })).ids, text).toEqual([]);
  });

  it('f1: less widely known holds at its bound, and leaves out the fresh lane', async () => {
    const at = film({ popPct: 0.75 });
    const { ids, understood } = await core([at, film({ popPct: 0.7501 }), film({ popPct: 0.1, lane: 'fresh' })])({ text: 'a hidden gem' });
    expect(ids).toEqual([at.id]);
    expect(understood.lesserKnown).toBe(true);
  });

  it('f1: the control of the form gives the list of the typed words', async () => {
    const ask = core([...films(9), ...films(9, { popPct: 0.9 })]);
    const typed = await ask({ text: 'a comedy, a hidden gem' });
    const chosen = await ask({ text: 'a comedy', familiarity: 'less' });
    expect(chosen.ids).toEqual(typed.ids);
    // Taking the typed words back leaves the control of the form in force.
    expect((await ask({ text: 'a comedy, a hidden gem', familiarity: 'less', drop: ['lesser_known'] })).understood.lesserKnown).toBe(true);
    expect((await ask({ text: 'a comedy, a hidden gem', drop: ['lesser_known'] })).understood).not.toHaveProperty('lesserKnown');
  });

  it('f1: the typed words leave the rest of the request as the control does', async () => {
    const pool = films(60).map((c, n) => ({ ...c, embedding: fixtureTaggedCandidates[(n * 5) % fixtureTaggedCandidates.length]!.embedding }));
    const ask = core(pool);
    const typed = await ask({ text: 'less widely known films with some tension' });
    const chosen = await ask({ text: 'films with some tension', familiarity: 'less' });
    expect(typed.ids).toEqual(chosen.ids);
    expect(typed.request.axisTarget).toEqual(chosen.request.axisTarget);
  });

  it('f1: typed alone, the words keep the intensity of the "About you" answers, as the control does', async () => {
    const calm = film();
    const frightening = film({ mood: { ...calm.mood!, axes: { ...calm.mood!.axes, intensity: 1 } } });
    const stated: StatedTaste = { watchWith: [], lovedGenres: [], neverGenres: [], eras: [], intensity: 'some_tension' };
    const ask = core([frightening], { profile: { stated } });
    const typed = await ask({ text: 'less widely known films' });
    expect((await ask({ familiarity: 'less' })).ids).toEqual([]);
    expect(typed.ids).toEqual([]);
    expect(typed.request).not.toHaveProperty('queryVector');
    // A feel word beside them still counts.
    expect((await ask({ text: 'less widely known slow films' })).request.axisTarget).toMatchObject({ pace: 0 });
    // Beside a topic the words stay in the embedded text.
    expect((await ask({ text: 'a thriller, a hidden gem' })).request).toHaveProperty('queryVector');
  });

  it('f2: films marked rated or seen do not return, and no pick is over the bound', async () => {
    const pool = [...films(60), ...films(20, { popPct: 0.76 })];
    const fame = new Map(pool.map((c) => [c.id, c.popPct!]));
    const body: Asked = { moodId: 'mind_bending', company: 'solo', maxRuntimeMin: 100, familiarity: 'less' };
    const page = async (profile: RecommendProfile, exclude: string[]) => (await core(pool, { profile })({ ...body, exclude })).ids;
    const { db, close } = await openDb('memory:');
    try {
      await db.insert(filmRow).values(pool.map((c) => ({ id: c.id, title: c.id })));
      const [{ id }] = (await db.insert(profileRow).values({}).returning({ id: profileRow.id })) as [{ id: string }];
      const unmarked = await loadProfile(db, id);
      const first: string[] = [];
      while (first.length < 32) first.push(...(await page(unmarked, first)));
      const marked = first.slice(0, 32);
      // Saved as a tap saves them, and read back as each request reads them.
      for (const [n, filmId] of marked.entries()) await addReaction(db, id, n % 2 ? { filmId, kind: 'watched' } : { filmId, kind: 'seen', rating: 5 });
      const profile = await loadProfile(db, id);
      const one = await page(profile, []);
      const next = [...one, ...(await page(profile, one))];
      expect(next).toHaveLength(10);
      expect(next.filter((film) => marked.includes(film))).toEqual([]);
      for (const film of [...first, ...next]) expect(fame.get(film)).toBeLessThanOrEqual(0.75);
    } finally {
      await close();
    }
  });

  it('c36, c37: every pick meets a negated country that stands apart from its adjective', async () => {
    const french = film({ genres: ['drama', 'music'] });
    const pool = [french, film({ genres: ['drama', 'music'], countryCodes: ['JP'] }), film({ genres: ['drama', 'music'], countryCodes: ['US'] })];
    expect((await core(pool)(bodyOf('c36'))).ids).not.toContain(pool[1]!.id);
    expect((await core(pool)(bodyOf('c37'))).ids).not.toContain(pool[2]!.id);
  });
});

describe('a named film and hard conditions together', () => {
  it('g4: only the genre preference widens, on the next page too', async () => {
    const id = 'Q8000001';
    const seed = film({ id, genres: ['mystery', 'comedy'], popPct: 0.9 });
    const passing = [...films(3, { genres: ['mystery'] }), ...films(12, { genres: ['war'] })];
    const known = films(6, { genres: ['mystery', 'comedy'], popPct: 0.76 });
    const american = films(6, { genres: ['mystery', 'comedy'], countryCodes: ['FR', 'US'] });
    const ask = core([seed, ...passing, ...known, ...american], {}, [{ id, title: 'Glass Harbour', year: seed.year! }]);
    const text = 'hidden gems like Glass Harbour, not American';
    const one = await ask({ text });
    expect([one.understood.seed?.filmId, one.understood.lesserKnown, one.conditions]).toEqual([id, true, expect.arrayContaining(['country_out:US'])]);
    const two = await ask({ text, exclude: one.ids });
    // The three films with a genre of the seed lead the first page.
    expect(one.ids.slice(0, 3).sort()).toEqual(sorted(passing.slice(0, 3)));
    expect([one.ids.length, two.ids.length, new Set([...one.ids, ...two.ids]).size]).toEqual([5, 5, 10]);
    const allowed = new Set(passing.map((c) => c.id));
    expect([...one.ids, ...two.ids].filter((pick) => !allowed.has(pick))).toEqual([]);
  });
});

describe('d2: a named film that the age of the viewer refuses', () => {
  const { filmId: id, title, year } = rowOf('c27').expect.seed!;
  const refused = film({ id, year, minAge: 17, countryCodes: ['KR'] });

  it('leaves no trace in the answer', async () => {
    const ask = core([refused], { profile: { viewer: { birthYear: 2014, refYear: 2026 } }, allowed: async () => new Set<string>(), refuseSeries: true }, [{ id, title, year }]);
    const answer = await ask(bodyOf('c27'));
    expect(answer.picks).toEqual([]);
    expect(answer.understood.unclear).toBe(true);
    const whole = JSON.stringify(answer, (key, value: unknown) => (key === 'queryVector' ? undefined : value));
    expect(whole).not.toContain(title);
    expect(whole).not.toContain(id);
  });
});

describe('d3: a refusal that names a film the age of the viewer refuses', () => {
  const comedies = films(6, { genres: ['comedy'], primaryGenre: 'comedy' });
  const { filmId: id, title } = rowOf('c61').expect.refusedFilm!;
  const named = [
    { id, title, year: 2019 },
    { id: 'Q71', title: 'Trouble Every Day', year: 2001 },
    { id: 'Q72', title: 'Kids', year: 1995 },
    { id: comedies[0]!.id, title: 'Paddington', year: 2014 },
  ];
  const secrets = [title, 'trouble every', id, 'Q71', 'Q72'];
  const child = { profile: { viewer: { birthYear: 2014, refYear: 2026 } }, allowed: async () => new Set(comedies.map((c) => c.id)), refuseSeries: true };
  const ask = (over: Setting) => core(comedies, over, named);
  const phrases = ({ understood: u }: Awaited<ReturnType<ReturnType<typeof ask>>>) => [...(u.unknown ?? []), ...(u.dropped ?? []).flatMap((d) => [d.phrase, d.with ?? ''])].filter(Boolean);

  it.each([
    [rowOf('c61').text],
    ['a comedy, nothing like parasite'],
    ['a comedy, nothing like Parasite or Trouble Every Day'],
    ['a comedy but not Parasite'],
    ['a comedy, not trouble every day'],
    ['a comedy, nothing similar to Trouble Every'],
    ["a comedy, I don't want Kids or Parasite (2019)"],
    ['a comedy, except for Trouble Every Day 2001'],
  ])('%s', async (text) => {
    const plain = await ask(child)({ text: 'a comedy' });
    const answer = await ask(child)({ text });
    expect([...answer.ids].sort()).toEqual([...plain.ids].sort());
    const whole = JSON.stringify(answer, (key, value: unknown) => (key === 'queryVector' ? undefined : value)).toLowerCase();
    for (const secret of secrets) expect(whole, secret).not.toContain(secret.toLowerCase());
    expect(phrases(answer).join()).not.toMatch(/kids/i);
    // An adult reads what was typed.
    for (const phrase of phrases(await ask({})({ text }))) expect(text).toContain(phrase);
  });

  it('keeps a title the viewer may see, and the words that name no film', async () => {
    expect(phrases(await ask(child)({ text: 'a comedy, nothing like Paddington' }))).toEqual(['nothing like Paddington']);
    expect(phrases(await ask(child)({ text: 'a comedy, not for kids' }))).toEqual(phrases(await ask({})({ text: 'a comedy, not for kids' })));
    expect(phrases(await ask(child)({ text: 'a comedy, nothing like Parasite' }))).toEqual(['nothing like …']);
  });
});

describe('unread text', () => {
  it('does not become readable through a word it refuses', async () => {
    const ask = core(films(5), { knows: ['sea', 'nothing'] });
    const unclear = async (text: string) => (await ask({ text })).understood.unclear ?? false;
    expect(await Promise.all(['asdfgh', 'asdfgh, nothing like the sea', 'the sea, nothing like asdfgh'].map(unclear))).toEqual([true, true, false]);
  });
});
