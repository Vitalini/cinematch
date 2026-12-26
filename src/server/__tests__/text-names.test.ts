import { describe, expect, it } from 'vitest';
import { buildIndex, type CreditRow, type TitleRow } from '../search.ts';
import { readRecency } from '../parse-text.ts';
import { textNames } from '../text-names.ts';

let qid = 100;
const film = (title: string, sitelinks = 10, over: Partial<TitleRow> = {}): TitleRow => ({ id: `Q${qid++}`, kind: 'film', title, sitelinks, embedded: true, hidden: false, ...over });
const series = (title: string, sitelinks = 10) => film(title, sitelinks, { kind: 'series', embedded: false });

const arrival = film('Arrival', 80);
const arrivalSeries = series('Arrival', 200);
const wire = series('The Wire', 90);
const wiz = film('The Wiz', 40);
const godfather = film('The Godfather', 120);
const godfather2 = film('The Godfather Part II', 90);
const madMax = film('Mad Max: Fury Road', 70);
const up = film('Up', 60);
const upInTheAir = film('Up in the Air', 30);
const hiddenFilm = film('Hidden Gem', 5, { hidden: true });
const bare = film('No Embedding Here', 5, { embedded: false });
const chernobyl = series('Chernobyl', 50);
const chernobylFilm = film('Chernobyl: Abyss', 20);
const villeneuveFilms = [film('Prisoners', 40), film('Sicario', 40), film('Dune', 90)];
const otherVilleneuve = [film('Small Film', 5)];
const actorFilms = Array.from({ length: 8 }, (_, i) => film(`Actor Film ${i}`, 10));
const titles = [arrival, arrivalSeries, wire, wiz, godfather, godfather2, madMax, up, upInTheAir, hiddenFilm, bare, chernobyl, chernobylFilm, ...villeneuveFilms, ...otherVilleneuve, ...actorFilms];

const credit = (personId: string, name: string, films: TitleRow[], role: CreditRow['role']) => films.map((f) => ({ personId, name, filmId: f.id, role }));
const credits: CreditRow[] = [
  ...credit('Q1', 'Denis Villeneuve', [...villeneuveFilms, arrival], 'director'),
  ...credit('Q2', 'Jean Villeneuve', otherVilleneuve, 'director'),
  ...credit('Q3', 'Wong Kar-wai', [madMax], 'director'),
  ...credit('Q4', 'Ann Actor', actorFilms, 'cast'),
  ...credit('Q5', 'Bob Actor', actorFilms.slice(0, 7), 'cast'),
  ...credit('Q6', 'Lee One', villeneuveFilms, 'director'),
  ...credit('Q7', 'Lee Two', [arrival, godfather, up], 'director'),
  ...credit('Q8', 'Amy Cast', [up], 'cast'),
];
const names = textNames(buildIndex(titles, credits));

describe('the title rule', () => {
  it('takes a title with its year, after the phrase as a whole, and only the film of that year', () => {
    const old = film('Suspiria', 90, { year: 1977 });
    const remake = film('Suspiria', 40, { year: 2018 });
    const runner = film('Blade Runner', 200, { year: 1982 });
    const sequel = film('Blade Runner 2049', 60, { year: 2017 });
    const dated = textNames(buildIndex([old, remake, runner, sequel], []));
    expect(dated.title('Suspiria (2018)')?.id).toBe(remake.id);
    expect(dated.title('Suspiria 1977')?.id).toBe(old.id);
    expect(dated.title('Blade Runner 2049')?.id).toBe(sequel.id);
    expect(dated.title('Suspiria 1999')).toBeNull();
  });

  it('takes an exact title, ignoring case, punctuation and a leading article', () => {
    expect(names.title('godfather')).toEqual({ kind: 'film', id: godfather.id, title: 'The Godfather' });
    expect(names.title('the Godfather')?.id).toBe(godfather.id);
    expect(names.title('Up')?.id).toBe(up.id);
  });

  it('takes a film that starts with the phrase at a word boundary, for two words or six letters', () => {
    expect(names.title('Mad Max')?.id).toBe(madMax.id);
    expect(names.title('Up in')?.id).toBe(upInTheAir.id);
    expect(names.title('The God')).toBeNull();
    expect(names.title('Mad Ma')).toBeNull();
  });

  it('lets a film beat a series in one tier, and an exact series beat a film prefix', () => {
    expect(names.title('Arrival')).toEqual({ kind: 'film', id: arrival.id, title: 'Arrival' });
    expect(names.title('The Wire')).toEqual({ kind: 'series', id: wire.id, title: 'The Wire' });
    expect(names.title('Chernobyl')).toEqual({ kind: 'series', id: chernobyl.id, title: 'Chernobyl' });
  });

  it('skips hidden films and films without an embedding', () => {
    expect(names.title('Hidden Gem')).toBeNull();
    expect(names.title('No Embedding Here')).toBeNull();
  });

  it('offers a film spelled close to a phrase of five letters or more, never a series', () => {
    expect(names.closeTitle('Arival')).toEqual({ kind: 'film', id: arrival.id, title: 'Arrival' });
    expect(names.closeTitle('The Wyre')).toBeNull();
    expect(names.closeTitle('Upp')).toBeNull();
    expect(names.title('Arival')).toBeNull();
  });

  it('takes a film by an alternate title after the titles, whole or from a word boundary, never by a close spelling', () => {
    const wages = film('The Wages of Fear', 40, { altKeys: ['le salaire de la peur'] });
    const professional = film('The Professional', 10, { altKeys: ['le professionnel'] });
    const leon = film('Léon: The Professional', 90, { altKeys: ['leon', 'the professional'] });
    const alt = textNames(buildIndex([wages, professional, leon], []));
    expect(alt.title('Le Salaire de la peur')?.id).toBe(wages.id);
    expect(alt.title('salaire de la peur')?.id).toBe(wages.id);
    expect(alt.title('le salaire de')?.id).toBe(wages.id);
    expect(alt.title('the professional')?.id).toBe(professional.id);
    expect(alt.title('Leon')?.id).toBe(leon.id);
    expect(alt.title('salaire de la peor')).toBeNull();
    expect(alt.closeTitle('le salaire de la peor')).toBeNull();
  });

  it('lets a whole alternate title beat the start of another title', () => {
    const lovers = film('The Lovers', 20, { altKeys: ['les amants'] });
    const pontNeuf = film('Les Amants du Pont-Neuf', 30);
    const alt = textNames(buildIndex([lovers, pontNeuf], []));
    expect(alt.title('Les Amants')?.id).toBe(lovers.id);
    expect(alt.title('Les Amants du')?.id).toBe(pontNeuf.id);
  });

  it('names the film of a whole alternate title only when no title is the phrase', () => {
    const wages = film('The Wages of Fear', 40, { altKeys: ['le salaire de la peur'] });
    const lovers = film('The Lovers', 20, { altKeys: ['les amants'] });
    const pontNeuf = film('Les Amants du Pont-Neuf', 30);
    const professional = film('The Professional', 10);
    const leon = film('Léon: The Professional', 90, { altKeys: ['the professional'] });
    const alt = textNames(buildIndex([wages, lovers, pontNeuf, professional, leon], []));
    expect(alt.altTitle('Le Salaire de la peur')).toEqual({ kind: 'film', id: wages.id, title: 'The Wages of Fear' });
    expect(alt.altTitle('salaire de la peur')?.id).toBe(wages.id);
    expect(alt.altTitle('Les Amants')?.id).toBe(lovers.id);
    for (const phrase of ['Le Salaire', 'le salaire de la peor', 'The Wages of Fear', 'The Professional', 'Les Amants du', '']) expect(alt.altTitle(phrase), phrase).toBeNull();
  });

  it('names no film by a one-word Latin or one-letter alternate title, though the title rule still takes it', () => {
    const raw = film('Raw', 27, { altKeys: ['grave'] });
    const victory = film('Escape to Victory', 39, { altKeys: ['victory'] });
    const love = film('Love Letter', 20, { altKeys: ['愛'] });
    const alt = textNames(buildIndex([raw, victory, love], []));
    for (const phrase of ['grave', 'Victory', '愛']) expect(alt.altTitle(phrase), phrase).toBeNull();
    expect(alt.title('grave')?.id).toBe(raw.id);
  });

  it('names the film of a one-word alternate title in another script', () => {
    const spirited = film('Spirited Away', 100, { altKeys: ['千と千尋の神隠し'] });
    const stalker = film('Stalker', 60, { altKeys: ['сталкер'] });
    const alt = textNames(buildIndex([spirited, stalker], []));
    expect(alt.altTitle('千と千尋の神隠し')?.id).toBe(spirited.id);
    expect(alt.altTitle('Сталкер')?.id).toBe(stalker.id);
  });

  it('names the better-known film when two share a whole alternate title', () => {
    const older = film('Nosferatu', 50, { altKeys: ['nosferatu eine symphonie des grauens'] });
    const twin = film('Nosferatu the Remake', 5, { altKeys: ['nosferatu eine symphonie des grauens'] });
    expect(textNames(buildIndex([twin, older], [])).altTitle('Nosferatu, eine Symphonie des Grauens')?.id).toBe(older.id);
  });
});

it('reads no catalogue title again for each year of a text', () => {
  const race = film('Death Race 2000', 20);
  const index = buildIndex([...titles, race], []);
  let reads = 0;
  for (const e of index.titles) {
    const { key } = e;
    Object.defineProperty(e, 'key', { get: () => (reads++, key) });
  }
  const own = textNames(index);
  expect(readRecency('Death Race 2000 tonight', own)).toEqual({ text: 'Death Race 2000 tonight', datedTitles: [race.id] });
  reads = 0;
  readRecency('2001 '.repeat(60).trim(), own);
  expect(reads).toBeLessThan(index.titles.length);
});

describe('the person rule', () => {
  it('reads a full name anywhere in the text, with its place', () => {
    const text = 'films by Denis Villeneuve please';
    const hit = names.person(text, ['denis', 'villeneuve'])!;
    expect(hit).toMatchObject({ id: 'Q1', name: 'Denis Villeneuve', role: 'director' });
    expect(hit.filmIds.sort()).toEqual([...villeneuveFilms, arrival].map((f) => f.id).sort());
    expect(text.slice(hit.start, hit.end)).toBe('Denis Villeneuve');
    expect(names.person('Wong Kar-wai romance', ['wong', 'kar', 'wai'])).toMatchObject({ id: 'Q3', role: 'director' });
    expect(names.person('Amy Cast', ['amy', 'cast'])).toMatchObject({ id: 'Q8', role: 'actor', filmIds: [up.id] });
  });

  it('reads a surname only when it is the one word left and one director clearly owns it', () => {
    expect(names.person('Villeneuve', ['villeneuve'])).toMatchObject({ id: 'Q1', start: 0, end: 10 });
    expect(names.person('a Villeneuve thriller', ['villeneuve'])?.id).toBe('Q1');
    expect(names.person('Villeneuve aliens', ['villeneuve', 'aliens'])).toBeNull();
    // Two directors called Lee with films of close fame: no one owns the name.
    expect(names.person('Lee', ['lee'])).toBeNull();
    expect(names.person('Wai', ['wai'])).toBeNull();
  });

  it('reads a lower-case surname only alone or after "by"', () => {
    expect(names.person('villeneuve', ['villeneuve'])?.id).toBe('Q1');
    expect(names.person('films by villeneuve', ['villeneuve'])?.id).toBe('Q1');
    expect(names.person('a film about a villeneuve', ['villeneuve'])).toBeNull();
    expect(names.person('something villeneuve', ['villeneuve'])).toBeNull();
  });

  it('falls back to an actor in eight films when no director has the surname', () => {
    expect(names.person('Actor', ['actor'])).toMatchObject({ id: 'Q4', role: 'actor' });
    expect(names.person('Cast', ['cast'])).toBeNull();
  });
});
