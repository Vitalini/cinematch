import * as fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { film } from '../../db/schema.ts';
import { buildIndex, loadIndex, normalizeTitle, onlyClosest, personFilms, queryIndex, queryPeople, trigramSimilarity, type CreditRow, type SearchIndex, type TitleRow } from '../search.ts';
import { textNames } from '../text-names.ts';

let h: DbHandle;
let index: SearchIndex;
const titleOf = new Map<string, string>();

beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
  index = await loadIndex(h.db);
  for (const t of index.titles) titleOf.set(t.id, t.title);
}, 60_000);
afterAll(async () => {
  await h.close();
});

const search = (q: string, limit = 20) => queryIndex(index, q, { limit, people: true });
const titles = (q: string) => search(q).map((hit) => titleOf.get(hit.id));

describe('normalizeTitle', () => {
  it('drops accents, case, punctuation and apostrophes, and reads "&" as "and"', () => {
    expect(normalizeTitle('Amélie')).toBe('amelie');
    expect(normalizeTitle("Kiki's Delivery Service")).toBe('kikis delivery service');
    expect(normalizeTitle('Kiki’s')).toBe('kikis');
    expect(normalizeTitle('Pride & Prejudice')).toBe('pride and prejudice');
    expect(normalizeTitle('Mad Max: Fury Road')).toBe('mad max fury road');
    expect(normalizeTitle('WALL·E')).toBe('wall e');
    expect(normalizeTitle('Ørnen  Łódź Æon Straße')).toBe('ornen lodz aeon strasse');
  });

  it('is idempotent and ignores case, accents and punctuation', async () => {
    await fc.assert(
      fc.property(fc.string({ unit: 'grapheme', maxLength: 40 }), (s) => {
        const key = normalizeTitle(s);
        expect(normalizeTitle(key)).toBe(key);
      }),
    );
    const accented: Record<string, string> = { a: 'á', e: 'é', i: 'ï', o: 'ô', u: 'ü', c: 'ç', n: 'ñ' };
    await fc.assert(
      fc.property(fc.stringMatching(/^[a-z][a-z ]{0,30}$/), fc.constantFrom('', '!', ':', ' - ', '.', ','), (s, punct) => {
        const key = normalizeTitle(s);
        expect(normalizeTitle(s.toUpperCase())).toBe(key);
        expect(normalizeTitle(s.replace(/[aeiocn]/g, (c) => accented[c]!))).toBe(key);
        expect(normalizeTitle(`${punct}${s.replace(/ /g, ` ${punct} `)}${punct}`)).toBe(key);
      }),
    );
  });
});

describe('trigramSimilarity', () => {
  it('matches pg_trgm on simple words', () => {
    expect(trigramSimilarity('arrival', 'arrival')).toBe(1);
    // "  arrival " has 8 trigrams and "  arival " 7; they share 6.
    expect(trigramSimilarity('arrival', 'arival')).toBeCloseTo(6 / 9);
    expect(trigramSimilarity('dune', 'zzqx')).toBe(0);
  });
});

describe('queryIndex on the fixture catalog', () => {
  it('ranks an exact title first', () => {
    expect(titles('dune')[0]).toBe('Dune');
    expect(search('dune')[0]!.match).toBe('exact');
  });

  it('ignores a leading article, accents and punctuation', () => {
    for (const q of ['intouchables', 'the intouchables', 'The Intouchables!']) {
      expect(titles(q)[0]).toBe('The Intouchables');
      expect(search(q)[0]!.match).toBe('exact');
    }
    expect(search('amelie')[0]).toMatchObject({ id: 'Q484048', match: 'exact' });
    expect(titles('kikis delivery')[0]).toBe("Kiki's Delivery Service");
    expect(titles("kiki's")[0]).toBe("Kiki's Delivery Service");
    expect(titles('pride and prejudice')[0]).toBe('Pride & Prejudice');
  });

  it('finds prefixes, words and typos', () => {
    expect(search('groundhog')[0]).toMatchObject({ match: 'prefix' });
    expect(titles('groundhog')[0]).toBe('Groundhog Day');
    expect(search('fury')[0]).toMatchObject({ match: 'word' });
    expect(titles('fury')[0]).toBe('Mad Max: Fury Road');
    expect(search('arival')[0]).toMatchObject({ match: 'fuzzy' });
    expect(titles('arival')[0]).toBe('Arrival');
    expect(titles('memnto')[0]).toBe('Memento');
  });

  it('adds the films of a matching person, best-known first, with the role', () => {
    const hits = search('villeneuve');
    expect(hits.map((x) => titleOf.get(x.id))).toEqual(['Dune', 'Arrival', 'Sicario', 'Prisoners']);
    for (const hit of hits) expect(hit).toMatchObject({ match: 'person', via: { name: 'Denis Villeneuve', role: 'director' } });
    expect(titles('katia lund')).toEqual(['City of God']);
    expect(queryIndex(index, 'villeneuve', { limit: 8 })).toEqual([]);
  });

  it('puts the films of a person named in full before titles one typo away', () => {
    const small = buildIndex(
      [
        { id: 'Q1', kind: 'film', title: 'Brick', sitelinks: 90, embedded: true, hidden: false },
        { id: 'Q2', kind: 'film', title: 'A Clockwork Orange', sitelinks: 50, embedded: true, hidden: false },
      ],
      [{ personId: 'Q9', name: 'Stanley Kubrick', filmId: 'Q2', role: 'director' }],
    );
    expect(queryIndex(small, 'kubrick', { limit: 5, people: true }).map((x) => [x.id, x.match])).toEqual([
      ['Q2', 'person'],
      ['Q1', 'fuzzy'],
    ]);
  });

  it('names the matching people with their part and the number of films shown', () => {
    const [person, ...others] = queryPeople(index, 'villeneuve');
    expect(others).toEqual([]);
    expect(person).toEqual({ id: expect.stringMatching(/^Q\d+$/), name: 'Denis Villeneuve', role: 'director', films: 4 });
    expect(personFilms(index, person!.id)!.hits.map((x) => titleOf.get(x.id))).toEqual(titles('villeneuve'));
    expect(personFilms(index, 'Q1')).toBeNull();
    expect(queryPeople(index, 'vi')).toEqual([]);

    const title = (id: string, kind: 'film' | 'series', hidden = false): TitleRow => ({ id, kind, title: `Title ${id}`, sitelinks: 1, embedded: true, hidden });
    const small = buildIndex(
      [title('Q1', 'film'), title('Q2', 'film'), title('Q3', 'film'), title('Q4', 'film', true), title('Q5', 'series')],
      [
        ...['Q1', 'Q2', 'Q4', 'Q5'].map((filmId): CreditRow => ({ personId: 'Q8', name: 'Ana Actor', filmId, role: 'cast' })),
        { personId: 'Q8', name: 'Ana Actor', filmId: 'Q3', role: 'director' },
        { personId: 'Q9', name: 'Ana Series', filmId: 'Q5', role: 'cast' },
      ],
    );
    // A hidden film and a series do not count, and a person without films is not listed.
    expect(queryPeople(small, 'ana')).toEqual([{ id: 'Q8', name: 'Ana Actor', role: 'cast', films: 3 }]);
  });

  it('counts, ranks and cuts the people by the films in `only`', () => {
    const film = (n: number): TitleRow => ({ id: `Q${n}`, kind: 'film', title: `Film ${n}`, sitelinks: 100 - n, embedded: true, hidden: false });
    const credits = (personId: string, name: string, films: number[]): CreditRow[] => films.map((n) => ({ personId, name, filmId: `Q${n}`, role: 'cast' }));
    const small = buildIndex([1, 2, 3, 4, 5].map(film), [...credits('Q91', 'Ana First', [1, 2, 3, 4]), ...credits('Q92', 'Ana Second', [2, 3, 4]), ...credits('Q93', 'Ana Third', [1, 5])]);
    const only = new Set(['Q1', 'Q5']);
    expect(queryPeople(small, 'ana').map((p) => [p.name, p.films])).toEqual([['Ana First', 4], ['Ana Second', 3]]);
    expect(queryPeople(small, 'ana', only).map((p) => [p.name, p.films])).toEqual([['Ana Third', 2], ['Ana First', 1]]);
    expect(queryIndex(small, 'ana', { limit: 20, people: true, only }).map((x) => [x.id, x.via?.name])).toEqual([['Q1', 'Ana Third'], ['Q5', 'Ana Third']]);
    expect(personFilms(small, 'Q91', only)).toMatchObject({ person: { films: 1 }, hits: [{ id: 'Q1' }] });
    expect(personFilms(small, 'Q92', only)).toBeNull();
  });

  it('returns nothing for no match, a short query and only the first 100 characters', () => {
    expect(search('zzqx')).toEqual([]);
    expect(search('a')).toEqual([]);
    expect(search(' ')).toEqual([]);
    // An article and one letter is not a one-letter prefix search.
    expect(titles('a d')).not.toContain('Dune');
    expect(titles('the d')).not.toContain('Dune');
    expect(titles(`dune${' '.repeat(96)}zzzz`)[0]).toBe('Dune');
  });

  it('keeps to the limit and to embedded films when asked', () => {
    expect(search('the', 3)).toHaveLength(3);
    const embedded = new Set(index.titles.filter((t) => t.embedded).map((t) => t.id));
    for (const hit of queryIndex(index, 'the', { limit: 30, embeddedOnly: true })) expect(embedded.has(hit.id)).toBe(true);
  });

  it('finds every title by its own title first', () => {
    for (const t of index.titles) {
      const first = search(t.title)[0]!;
      expect(first.match).toBe('exact');
      expect(titleOf.get(first.id), t.title).toBe(t.title);
    }
  });
});

describe('exact, then prefix, then the closest titles', () => {
  const row = (id: string, title: string, sitelinks: number): TitleRow => ({ id, kind: 'film', title, sitelinks, embedded: true, hidden: false });
  const small = buildIndex([row('Q1', 'The Godfather', 100), row('Q2', 'City of God', 300), row('Q3', 'The Goddess', 5), row('Q4', 'God', 1)], []);
  const ids = (q: string) => queryIndex(small, q, { limit: 10 }).map((hit) => hit.id);

  it('ranks the exact title first, then titles that start with the query, then the rest', () => {
    expect(ids('god')).toEqual(['Q4', 'Q1', 'Q3', 'Q2']);
    expect(ids('The God')).toEqual(['Q4', 'Q1', 'Q3', 'Q2']);
    expect(ids('the godf')[0]).toBe('Q1');
  });

  it('flags hits as closest only when no title is the query or starts with it', () => {
    expect(onlyClosest(queryIndex(small, 'godfather', { limit: 10 }))).toBe(false);
    expect(onlyClosest(queryIndex(small, 'godfathr', { limit: 10 }))).toBe(true);
    expect(onlyClosest(queryIndex(small, 'of god', { limit: 10 }))).toBe(true);
    expect(onlyClosest([])).toBe(false);
    expect(onlyClosest([{ match: 'person' }])).toBe(false);
    expect(onlyClosest([{ match: 'fuzzy' }, { match: 'prefix' }])).toBe(false);
  });
});

describe('a title with its year', () => {
  const row = (id: string, title: string, year: number | null, over: Partial<TitleRow> = {}): TitleRow => ({ id, kind: 'film', title, year, sitelinks: 10, embedded: true, hidden: false, ...over });
  const dated = buildIndex(
    [
      row('Q1', 'The Conversation', 1974),
      row('Q2', 'The Conversation Piece', 1974),
      row('Q3', 'Conversations with Friends', 2022),
      row('Q4', 'Blade Runner', 1982, { sitelinks: 200 }),
      row('Q5', 'Blade Runner 2049', 2017),
      row('Q6', '1917', 2019),
      row('Q7', '2001: A Space Odyssey', 1968),
      row('Q8', 'Suspiria', 1977, { sitelinks: 90 }),
      row('Q9', 'Suspiria', 2018),
      row('Q10', 'The Wages of Fear', 1953, { altKeys: ['le salaire de la peur'] }),
      row('Q11', 'Secret', 1990, { hidden: true }),
      row('Q12', 'Chernobyl', 2019, { kind: 'series', embedded: false }),
      row('Q13', 'Conversational', 1974),
      row('Q14', 'M', 1931),
      row('Q15', 'The Piano Teacher', 1931),
    ],
    [],
  );
  const hits = (q: string, over = {}) => queryIndex(dated, q, { limit: 10, ...over });
  const first = (q: string) => `${hits(q)[0]?.id} ${hits(q)[0]?.match}`;

  it('finds the film by title and year, with and without brackets, as a real match', () => {
    for (const q of ['The Conversation (1974)', 'the conversation 1974', 'Conversation, 1974', 'The Conversation [1974]']) {
      expect(first(q), q).toBe('Q1 exact');
      expect(onlyClosest(hits(q)), q).toBe(false);
    }
    expect(first('Le salaire de la peur (1953)')).toBe('Q10 alt-exact');
    expect(first('Chernobyl 2019')).toBe('Q12 exact');
    expect(first('M (1931)')).toBe('Q14 exact');
    // An article is no title.
    expect(hits('the 1931').some((h) => h.match === 'prefix')).toBe(false);
  });

  it('takes the film of that year among films with one title, and a start of a title at a word end', () => {
    expect(first('Suspiria 2018')).toBe('Q9 exact');
    expect(first('Suspiria (1977)')).toBe('Q8 exact');
    expect(first('the conversation pie 1974')).not.toContain('Q2 prefix');
    expect(hits('The Conversation 1974').slice(0, 2).map((h) => h.id)).toEqual(['Q1', 'Q2']);
    expect(hits('The Conversation 1974').find((h) => h.id === 'Q13')?.match).not.toBe('prefix');
  });

  it('reads a title that ends in a number, or is one, as a title first', () => {
    expect(first('Blade Runner 2049')).toBe('Q5 exact');
    expect(first('1917')).toBe('Q6 exact');
    expect(first('2001')).toBe('Q7 prefix');
    expect(first('2001: A Space Odyssey')).toBe('Q7 exact');
    expect(first('Blade Runner 2049 (2017)')).toBe('Q5 exact');
    expect(first('1917 (2019)')).toBe('Q6 exact');
  });

  it('offers the closest titles as before when no film of that title has the year', () => {
    expect(onlyClosest(hits('The Conversation 1980'))).toBe(true);
    expect(hits('The Conversation 1980')[0]?.id).toBe('Q1');
  });

  it('keeps the rules of the caller: no hidden film, only seed films, only the films allowed', () => {
    expect(hits('Secret 1990').some((h) => h.id === 'Q11')).toBe(false);
    expect(hits('Chernobyl 2019', { embeddedOnly: true }).some((h) => h.id === 'Q12')).toBe(false);
    expect(hits('Suspiria 2018', { only: new Set(['Q8']) }).map((h) => h.id)).not.toContain('Q9');
  });

  it('reads the year of every title from the catalog', () => {
    expect(first('Suspiria 2018')).toBe('Q9 exact');
    expect(titles('Memento (2000)')[0]).toBe('Memento');
    expect(search('Memento (2000)')[0]?.match).toBe('exact');
  });
});

describe('films of one title', () => {
  const row = (id: string, title: string, sitelinks: number): TitleRow => ({ id, kind: 'film', title, sitelinks, embedded: true, hidden: false });
  const equal = buildIndex([row('Q887961', 'Frozen', 22), row('Q246283', 'Frozen', 110), row('Q1941360', 'Moana', 17), row('Q118996994', 'Moana', 33), row('Q18647981', 'Moana', 90)], []);
  const ids = (q: string) => queryIndex(equal, q, { limit: 10 }).map((hit) => `${hit.id} ${hit.match}`);

  it('lists the better-known film first, both as exact hits, and the title resolver takes it', () => {
    expect(ids('frozen')).toEqual(['Q246283 exact', 'Q887961 exact']);
    expect(ids('Moana')).toEqual(['Q18647981 exact', 'Q118996994 exact', 'Q1941360 exact']);
    const names = textNames(equal);
    expect(names.title('Frozen')?.id).toBe('Q246283');
    expect(names.title('moana')?.id).toBe('Q18647981');
  });
});

describe('the order of films with equal titles', () => {
  const row = (id: string, sitelinks: number, quality: number | null, over: Partial<TitleRow> = {}): TitleRow => ({ id, kind: 'film', title: 'Solaris', sitelinks, quality, embedded: true, hidden: false, ...over });
  /** The search order; the title resolver and the picker must name the same first film. */
  const order = (...rows: TitleRow[]) => {
    const built = buildIndex(rows, []);
    const ids = queryIndex(built, 'solaris', { limit: 10 }).map((hit) => hit.id);
    expect(textNames(built).title('Solaris')?.id).toBe(ids[0]);
    expect(queryIndex(built, 'solaris', { limit: 10, embeddedOnly: true })[0]?.id).toBe(ids[0]);
    return ids;
  };

  it('puts the better-rated film first when the popularity is within 10%', () => {
    expect(order(row('Q1', 43, 0.6), row('Q2', 41, 0.8))).toEqual(['Q2', 'Q1']);
    expect(order(row('Q1', 100, 0.6), row('Q2', 90, 0.8))).toEqual(['Q2', 'Q1']);
    expect(order(row('Q1', 43, null), row('Q2', 41, 0.1))).toEqual(['Q2', 'Q1']);
  });

  it('puts the more popular film first beyond 10%, whatever the rating', () => {
    expect(order(row('Q1', 41, 0.9), row('Q2', 60, 0.1))).toEqual(['Q2', 'Q1']);
  });

  it('measures the 10% from the most popular film of the group', () => {
    expect(order(row('Q1', 85, 0.9), row('Q2', 100, 0.5), row('Q3', 92, 0.7))).toEqual(['Q3', 'Q2', 'Q1']);
  });

  it('falls back to popularity, then the lower item number', () => {
    expect(order(row('Q10', 40, 0.5), row('Q9', 40, 0.5))).toEqual(['Q9', 'Q10']);
    expect(order(row('Q1', 41, 0.5), row('Q2', 43, 0.5))).toEqual(['Q2', 'Q1']);
  });

  it('does not let a hidden film or a series set the measure', () => {
    const near = [row('Q1', 43, 0.6), row('Q2', 41, 0.8)];
    expect(order(...near, row('Q3', 90, 0.1, { hidden: true }))).toEqual(['Q2', 'Q1']);
    const withSeries = buildIndex([...near, row('Q4', 90, null, { kind: 'series', embedded: false })], []);
    expect(queryIndex(withSeries, 'solaris', { limit: 10 }).map((hit) => hit.id)).toEqual(['Q4', 'Q2', 'Q1']);
    expect(textNames(withSeries).title('Solaris')?.id).toBe('Q2');
  });

  it('keeps films with different titles by popularity', () => {
    const other = (id: string, title: string, sitelinks: number, quality: number) => row(id, sitelinks, quality, { title });
    const built = buildIndex([other('Q1', 'Solaris One', 43, 0.1), other('Q2', 'Solaris Two', 42, 0.9), other('Q3', 'Solaris Three', 41, 0.5)], []);
    expect(queryIndex(built, 'solaris', { limit: 10 }).map((hit) => hit.id)).toEqual(['Q1', 'Q2', 'Q3']);
  });

  it('reads the rating from the catalog', async () => {
    const own = await openDb('memory:');
    try {
      await own.db.insert(film).values([
        { id: 'Q1', title: 'Solaris', sitelinks: 43, quality: 0.6 },
        { id: 'Q2', title: 'Solaris', sitelinks: 41, quality: 0.8 },
      ]);
      expect(queryIndex(await loadIndex(own.db), 'solaris', { limit: 10 }).map((hit) => hit.id)).toEqual(['Q2', 'Q1']);
    } finally {
      await own.close();
    }
  });
});

describe('alternate titles', () => {
  const row = (id: string, title: string, sitelinks: number, altKeys: string[]): TitleRow => ({ id, kind: 'film', title, sitelinks, embedded: true, hidden: false, altKeys });
  const alt = buildIndex(
    [row('Q1', 'The Wages of Fear', 44, ['le salaire de la peur']), row('Q2', 'The Professional', 10, ['le professionnel']), row('Q3', 'Léon: The Professional', 90, ['leon', 'the professional'])],
    [],
  );
  const hits = (q: string) => queryIndex(alt, q, { limit: 10 }).map((hit) => `${hit.id} ${hit.match}`);

  it('finds a film by its original title, whole or as a prefix, with or without its leading article', () => {
    expect(hits('Le Salaire de la peur')).toEqual(['Q1 alt-exact']);
    expect(hits('salaire de la peur')).toEqual(['Q1 alt-prefix']);
    expect(hits('le salaire')).toEqual(['Q1 alt-prefix']);
  });

  it('ranks a film by its own title before a film by an alternate title', () => {
    expect(hits('the professional')).toEqual(['Q2 exact', 'Q3 alt-exact']);
  });

  it('never matches an alternate title by a word inside it, a substring or a close spelling', () => {
    expect(hits('de la peur')).toEqual([]);
    expect(hits('salaire de la peor')).toEqual([]);
  });

  it('counts an alternate hit as a real match, not only the closest titles', () => {
    expect(onlyClosest(queryIndex(alt, 'salaire de la peur', { limit: 10 }))).toBe(false);
    expect(onlyClosest([{ match: 'alt-exact' }])).toBe(false);
  });
});

describe('queryIndex speed', () => {
  // In milliseconds the load of the machine decides the answer. One plain look at every key is the yardstick: it
  // reads the same texts on the same machine at the same moment, so a slow machine slows both alike.
  it('answers on 15,000 titles and 70,000 names in the time of a few plain passes over their keys', async () => {
    const rand = await fc.sample(fc.stringMatching(/^[a-z]{3,9}( [a-z]{2,9}){0,3}$/), { numRuns: 85_000, seed: 7 });
    const titles: TitleRow[] = rand.slice(0, 15_000).map((title, i) => ({ id: `Q${i + 1}`, kind: 'film', title, sitelinks: i % 90, embedded: i % 5 > 0, hidden: false }));
    const credits: CreditRow[] = rand.slice(15_000).map((name, i) => ({ personId: `Q${100_000 + i}`, name, filmId: `Q${(i % 15_000) + 1}`, role: i % 9 ? 'cast' : 'director' }));
    const big = buildIndex(titles, credits);
    const queries = await fc.sample(fc.stringMatching(/^[a-z]{2,8}( [a-z]{1,6})?$/), { numRuns: 50, seed: 11 });
    const timed = (work: () => unknown) => {
      const start = performance.now();
      work();
      return performance.now() - start;
    };
    const pass = (q: string) => big.titles.filter((e) => e.spaced.includes(` ${q}`)).length + big.people.filter((p) => p.spaced.includes(` ${q}`)).length;
    const search = (q: string) => queryIndex(big, q, { limit: 20, people: true });
    queries.slice(0, 5).forEach((q) => (pass(q), search(q)));
    // Turn by turn, and the best of five: a run that another process interrupted counts for neither.
    const rows = queries.map((q) => {
      const turns = Array.from({ length: 5 }, () => [timed(() => pass(q)), timed(() => search(q))] as const);
      return { pass: Math.min(...turns.map((x) => x[0])), search: Math.min(...turns.map((x) => x[1])) };
    });
    const yardstick = rows.map((r) => r.pass).sort((a, b) => a - b)[rows.length / 2]!;
    const times = rows.map((r) => r.search).sort((a, b) => a - b);
    const p95 = times[Math.ceil(times.length * 0.95) - 1]!;
    console.log(`search speed: p95 ${(p95 / yardstick).toFixed(2)} passes (${p95.toFixed(2)} ms, one pass ${yardstick.toFixed(2)} ms) over ${queries.length} queries`);
    expect(p95 / yardstick).toBeLessThan(5);
  });
});
