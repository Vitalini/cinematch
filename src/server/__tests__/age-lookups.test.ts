import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { loadFixtureReleases } from '../../db/load-fixture.ts';
import { byTitle } from '../../engine/__tests__/fixture-source.ts';
import { minorRule } from '../../engine/age.ts';
import { handleLists, handleOnboardingGet, handleProfileFresh, handleProfilePatch, handleReactionDelete, handleReactionPost, handleRecommend, handleSearch, handleTitleSearch, lovedSeeds, searchPerson, seedFilm } from '../api.ts';
import { admittedIds, createPgSource } from '../candidates.ts';
import { viewerOf } from '../profile.ts';
import { requestDay } from '../request-day.ts';
import { createRuntime, type Runtime } from '../runtime.ts';
import { queryPeople } from '../search.ts';
import { newProfile, profileIdOf } from './profiles.ts';

/** Every text embeds to one direction, so a word counts only when the catalogue holds it. */
const stubEmbedder: Embedder = { model: 'stub', dim: EMBEDDING_DIM, embed: async (texts) => texts.map(() => Object.assign(new Float32Array(EMBEDDING_DIM), { 0: 1 })) };

let h: DbHandle;
let rt: Runtime;
beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
  await loadFixtureReleases(h.db, requestDay());
  rt = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: 'test-secret-test-secret-test-secret', loadEmbedder: async () => stubEmbedder });
}, 60_000);
afterAll(async () => {
  await h.close();
});

const send = (method: string, path: string, cookie: string, body?: unknown) =>
  new Request(`http://localhost/api/v1${path}`, { method, headers: { 'content-type': 'application/json', cookie }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const read = (res: Response): Promise<any> => res.json();
/** The year of a person who is surely this old: the rule takes the lower of the two ages a year allows. */
const yearOf = (age: number) => new Date().getUTCFullYear() - age - 1;

interface Person {
  cookie: string;
  id: string;
}
async function person(age: number | null): Promise<Person> {
  const cookie = await newProfile(rt);
  if (age != null) await handleProfilePatch(rt, send('PATCH', '/profile', cookie, { birthYear: yearOf(age) }));
  return { cookie, id: profileIdOf(cookie) };
}
const react = (p: Person, title: string, kind: string, requestId?: string) => handleReactionPost(rt, send('POST', '/reactions', p.cookie, { filmId: byTitle(title), kind, ...(requestId && { requestId }) }));
const search = async (p: Person, q: string) => read(await handleTitleSearch(rt, send('GET', `/search?q=${encodeURIComponent(q)}`, p.cookie)));
const picker = async (p: Person, q: string) => read(await handleSearch(rt, send('GET', `/films/search?q=${encodeURIComponent(q)}`, p.cookie)));
const ask = async (p: Person, body: object) => read(await handleRecommend(rt, send('POST', '/recommend', p.cookie, body)));
const lists = async (p: Person) => read(await handleLists(rt, send('GET', '/profile/lists', p.cookie)));

const VILLENEUVE = { id: 'Q548823', name: 'Denis Villeneuve', role: 'director', films: 4 };
const HIS_FILMS = ['Dune', 'Arrival', 'Sicario', 'Prisoners'];
const WITH_THE = ['The Lord of the Rings: The Fellowship of the Ring', 'The Green Mile', 'The Shining', 'The Intouchables', 'The Conjuring', 'The Straight Story', 'The Raid', 'Raiders of the Lost Ark'];
/** What the search code before the age rule answered on this fixture: the typed words, the results, the people and the films of the picker. */
const BEFORE_THE_RULE: Array<[q: string, results: string[], people: object[], picked: string[]]> = [
  ['Sicario', ['Sicario'], [], ['Sicario']],
  ['villeneuve', HIS_FILMS, [VILLENEUVE], []],
  ['the', ['The Simpsons', WITH_THE[0]!, 'The Office', ...WITH_THE.slice(1), 'Grave of the Fireflies', 'Monty Python and the Holy Grail', 'Manchester by the Sea'], [], WITH_THE],
  ['breaking bad', ['Breaking Bad'], [], []],
  ['memnto', ['Memento'], [], ['Memento']],
  ['zzqx', [], [], []],
  ['', [], [], []],
];

type FilmHit = { film?: { id: string }; series?: { id: string } };

describe('a lookup names no film that the picks refuse', () => {
  it.each([10, 15, 30, null])('on every surface, age %s', async (age) => {
    const p = await person(age);
    const own = ['Seven', 'Paddington 2', 'Sicario'];
    for (const title of own) await react(p, title, 'love');
    const marked = new Set(own.map(byTitle));
    const allowed = await admittedIds(h.db, minorRule(age == null ? undefined : viewerOf(yearOf(age))));
    const index = await rt.searchIndex();
    const named: Array<[surface: string, id: string]> = [];
    const offered = (surface: string, ids: readonly string[]) => named.push(...ids.map((id) => [surface, id] as [string, string]));
    const idOf = (hit: FilmHit) => (hit.film ?? hit.series)!.id;

    for (const { id, title } of index.titles) {
      offered('search', (await search(p, title)).results.map(idOf));
      offered('picker', (await picker(p, title)).films.map((f: { id: string }) => f.id));
      const seed = await seedFilm(rt, p.id, id);
      if (seed) offered('like link', [seed.id]);
    }
    for (const { id, name } of index.people) {
      const found = await searchPerson(rt, p.id, id);
      if (found) offered('person', found.results.map((r) => idOf(r as FilmHit)));
      for (const listed of (await search(p, name)).people) {
        expect(listed.films, `${listed.name}, the count`).toBe((await searchPerson(rt, p.id, listed.id))!.results.length);
      }
    }
    offered('loved films', (await lovedSeeds(rt, p.id)).map((f) => f.id));
    for (const text of ['like Arrival', 'like Sicario', 'like Arival', 'like Breaking Bad', 'Breaking Bad', 'Villeneuve', 'something funny']) {
      const { items, understood } = await ask(p, { text });
      offered(`Tonight: ${text}`, [...items.map(idOf), understood.seed?.filmId, understood.didYouMean?.filmId, understood.series?.id].filter((id) => id != null));
    }
    const fresh = async (window: string) => (await read(await handleProfileFresh(rt, send('GET', `/profile/fresh?window=${window}`, p.cookie)))).items as Array<{ id: string; inCatalogue: boolean; minAge: number | null }>;
    const releases = [...(await fresh('now')), ...(await fresh('soon'))];
    // A release outside the catalogue, or without an age tag, has no age data: only an adult sees one.
    const noAge = releases.filter((r) => !r.inCatalogue || r.minAge == null);
    if (age != null && age < 18) expect(noAge).toEqual([]);
    else expect(noAge.length).toBeGreaterThan(0);
    offered('releases', releases.filter((r) => r.inCatalogue).map((r) => r.id));

    const refused = named.filter(([, id]) => !allowed.has(id));
    if (age != null && age < 18) expect(refused).toEqual([]);
    // Series carry no age data, so only an adult finds them.
    else expect(new Set(refused.map(([, id]) => index.titles.find((t) => t.id === id)?.kind))).toEqual(new Set(['series']));

    const onboarding = await read(await handleOnboardingGet(rt, send('GET', '/onboarding', p.cookie)));
    expect(onboarding.films.map((f: { id: string }) => f.id).filter((id: string) => !allowed.has(id) && !marked.has(id))).toEqual([]);
    expect(new Set((await lists(p)).history.map(idOf))).toEqual(marked);
  }, 120_000);

  it.each([10, 15])('no reason names a film loved before the year of birth was given, age %s', async (age) => {
    const p = await person(null);
    const allowed = await admittedIds(h.db, minorRule(viewerOf(yearOf(age))));
    const refused = new Map((await rt.searchIndex()).titles.filter((f) => f.kind === 'film' && !allowed.has(f.id)).map((f) => [f.id, f.title]));
    for (const filmId of refused.keys()) await handleReactionPost(rt, send('POST', '/reactions', p.cookie, { filmId, kind: 'love' }));
    await handleProfilePatch(rt, send('PATCH', '/profile', p.cookie, { birthYear: yearOf(age) }));
    const { items } = await ask(p, { company: 'solo', k: 10 });
    const releases = await read(await handleProfileFresh(rt, send('GET', '/profile/fresh?window=now&order=taste', p.cookie)));
    const said = [...items, ...releases.items].flatMap((i: { why?: string; whyKey?: string; reasons?: string[] }) => [i.why, i.whyKey, ...(i.reasons ?? [])]).join('\n');
    expect(items.length).toBeGreaterThan(0);
    expect([...refused].filter(([id, title]) => said.includes(title) || said.includes(`loved:${id}`))).toEqual([]);
  });

  it('leaves the answers of an adult and of a profile with no year as they were', async () => {
    const admitted = vi.spyOn(rt, 'admitted');
    const titlesOf = (hits: Array<{ film?: { title: string }; series?: { title: string } }>) => hits.map((r) => (r.film ?? r.series)!.title);
    for (const age of [30, null]) {
      const p = await person(age);
      for (const [q, results, people, picked] of BEFORE_THE_RULE) {
        const answer = await search(p, q);
        expect(titlesOf(answer.results), q).toEqual(results);
        expect(answer.people, q).toEqual(people);
        expect(Object.keys(answer)).toEqual(['query', 'results', 'people', 'closest']);
        expect((await picker(p, q)).films.map((f: { title: string }) => f.title), q).toEqual(picked);
      }
      const found = await searchPerson(rt, p.id, VILLENEUVE.id);
      expect(Object.keys(found!)).toEqual(['person', 'results']);
      expect(found!.person).toEqual(VILLENEUVE);
      expect(titlesOf(found!.results)).toEqual(HIS_FILMS);
      expect(await seedFilm(rt, p.id, byTitle('Sicario'))).toMatchObject({ title: 'Sicario' });
      // With kids is a choice for the evening: an adult's own words stay readable.
      for (const company of [undefined, 'kids']) {
        expect((await ask(p, { text: 'like Sicario', company })).understood.seed).toMatchObject({ title: 'Sicario' });
        expect((await ask(p, { text: 'like Sicarrio', company })).understood.didYouMean).toMatchObject({ title: 'Sicario' });
        expect((await ask(p, { text: 'like Breaking Bad', company })).understood.series).toMatchObject({ title: 'Breaking Bad' });
      }
      await lists(p);
    }
    expect(admitted).not.toHaveBeenCalled();
    admitted.mockRestore();
  });
});

describe('Search under an age rule', () => {
  it('says on every answer that titles are limited, also when nothing was left out', async () => {
    for (const [age, suitability] of [[10, 'child'], [15, 'teen']] as const) {
      const p = await person(age);
      for (const q of ['Paddington 2', 'Sicario', 'zzqx', '']) expect(await search(p, q), q).toMatchObject({ suitability });
      const [found] = (await search(await person(null), 'Paul King')).people;
      expect(await searchPerson(rt, p.id, found.id)).toMatchObject({ suitability });
    }
  });

  it('counts only the admitted films of a person, and a person with none is an unknown id', async () => {
    const [villeneuve] = queryPeople(await rt.searchIndex(), 'villeneuve');
    const teen = await person(15);
    const child = await person(10);
    expect((await search(teen, 'villeneuve')).people).toEqual([{ ...villeneuve, films: 2 }]);
    expect((await searchPerson(rt, teen.id, villeneuve!.id))!.person.films).toBe(2);
    expect(await searchPerson(rt, child.id, villeneuve!.id)).toBeNull();
    expect(await search(child, 'villeneuve')).toMatchObject({ results: [], people: [] });
  });

  it('answers a refused film as an unknown one in the picker and behind the link of Tonight', async () => {
    const teen = await person(15);
    expect(await picker(teen, 'Sicario')).toEqual(await picker(teen, 'zzqx'));
    expect(await seedFilm(rt, teen.id, byTitle('Sicario'))).toEqual(await seedFilm(rt, teen.id, 'Q1'));
    expect(await seedFilm(rt, teen.id, byTitle('Arrival'))).toMatchObject({ title: 'Arrival' });
  });

  it('does not offer a loved film that the rule refuses, and counts three without it', async () => {
    const teen = await person(15);
    for (const title of ['Arrival', 'Dune', 'Paddington 2', 'Sicario']) await react(teen, title, 'love');
    expect((await lovedSeeds(rt, teen.id)).map((f) => f.title)).toEqual(['Paddington 2', 'Dune', 'Arrival']);
  });

  it('fails instead of answering without the rule when the films cannot be read', async () => {
    const teen = await person(15);
    const admitted = vi.spyOn(rt, 'admitted').mockRejectedValue(new Error('connection lost'));
    await expect(search(teen, 'Sicario')).rejects.toThrow('connection lost');
    await expect(picker(teen, 'Sicario')).rejects.toThrow('connection lost');
    await expect(seedFilm(rt, teen.id, byTitle('Sicario'))).rejects.toThrow('connection lost');
    await expect(ask(teen, { text: 'like Sicario' })).rejects.toThrow('connection lost');
    admitted.mockRestore();
  });
});

describe('Tonight under an age rule', () => {
  it.each(['like Sicario', 'like Sicarrio', 'like Breaking Bad', 'like Sicario, a comedy for two'])('does not name what "%s" means to a 15-year-old', async (text) => {
    const teen = await person(15);
    const answer = await ask(teen, { text });
    expect(answer).toMatchObject({ items: [], understood: { unclear: true, suitability: 'teen' } });
    expect(JSON.stringify(answer)).not.toMatch(/sicario|breaking bad/i);
    for (const key of ['seed', 'didYouMean', 'series', 'person', 'genres', 'dropped']) expect(answer.understood).not.toHaveProperty(key);
  });

  it('refuses a film the form or a taken-back part names', async () => {
    const teen = await person(15);
    const seed = { filmId: byTitle('Sicario'), modifiers: [] };
    expect(await ask(teen, { seed })).toMatchObject({ items: [], understood: { unclear: true } });
    expect(await ask(teen, { text: 'like Sicario', drop: ['seed'] })).toMatchObject({ items: [], understood: { unclear: true } });
    expect((await ask(teen, { seed: { filmId: byTitle('Arrival'), modifiers: [] } })).understood.seed).toMatchObject({ title: 'Arrival' });
  });

  it('adds With kids to the rule only when the request is for kids', async () => {
    const teen = await person(15);
    expect((await ask(teen, { text: 'like Arrival' })).understood.seed).toMatchObject({ title: 'Arrival' });
    expect(await ask(teen, { text: 'like Arrival', company: 'kids' })).toMatchObject({ items: [], understood: { unclear: true } });
  });

  it('does not know a word that only refused films hold', async () => {
    await h.db.execute(sql`update film_text set text_en = text_en || ' quizzaciously' where film_id = ${byTitle('Sicario')}`);
    const teen = await ask(await person(15), { text: 'quizzaciously' });
    expect(teen).toMatchObject({ items: [], understood: { unclear: true } });
    const adult = await ask(await person(30), { text: 'quizzaciously' });
    expect(adult.items).toHaveLength(5);
  });
});

describe('My list and History under an age rule', () => {
  it('leaves out a saved line that names a film, and keeps the film, its mark and its request', async () => {
    const p = await person(30);
    await react(p, 'Seven', 'love');
    const { requestId, items } = await ask(p, { moodId: 'tense' });
    const titled = items.find((i: { whyTitle?: object }) => i.whyTitle);
    const plain = items.find((i: { whyTitle?: object }) => !i.whyTitle);
    expect(titled.why).toContain('Seven');
    for (const { film } of [titled, plain]) await handleReactionPost(rt, send('POST', '/reactions', p.cookie, { filmId: film.id, kind: 'watchlist', requestId }));
    const saved = async (id: string) => (await lists(p)).watchlist.find((e: FilmHit) => e.film!.id === id);
    const line = { why: titled.why, whyTitle: titled.whyTitle };
    expect(await saved(titled.film.id)).toMatchObject(line);

    await handleProfilePatch(rt, send('PATCH', '/profile', p.cookie, { birthYear: yearOf(15) }));
    for (let round = 0; round < 2; round++) {
      const entry = await saved(titled.film.id);
      expect(entry).toMatchObject({ film: { id: titled.film.id }, kind: 'watchlist', requestId });
      expect(entry).not.toHaveProperty('why');
      expect(entry).not.toHaveProperty('whyTitle');
      expect(await saved(plain.film.id)).toMatchObject({ why: plain.why });
      // The second round has no mark on the named film any more.
      await handleReactionDelete(rt, send('DELETE', '/reactions', p.cookie, { filmId: byTitle('Seven'), list: 'history' }));
    }

    await handleProfilePatch(rt, send('PATCH', '/profile', p.cookie, { birthYear: yearOf(30) }));
    expect(await saved(titled.film.id)).toMatchObject(line);
  });

  it('names to Taste the rated films that the age rule refuses, and no film of an adult', async () => {
    for (const [age, refused] of [[15, [byTitle('Seven')]], [30, []]] as const) {
      const p = await person(age);
      for (const title of ['Seven', 'Paddington 2']) await react(p, title, 'love');
      const taste = async () => read(await handleOnboardingGet(rt, send('GET', '/onboarding', p.cookie)));
      expect((await taste()).refused).toEqual(refused);
      await handleReactionDelete(rt, send('DELETE', '/reactions', p.cookie, { filmId: byTitle('Seven'), list: 'history' }));
      expect((await taste()).refused).toEqual([]);
    }
  });

  it('keeps the own rating of a refused film, and lets it go', async () => {
    const teen = await person(15);
    await react(teen, 'Seven', 'love');
    expect((await lists(teen)).history.map((e: { film: { title: string } }) => e.film.title)).toEqual(['Seven']);
    await handleReactionDelete(rt, send('DELETE', '/reactions', teen.cookie, { filmId: byTitle('Seven'), list: 'history' }));
    expect((await lists(teen)).history).toEqual([]);
  });
});
