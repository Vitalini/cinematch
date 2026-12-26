import { eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbHandle } from '../../../db/client.ts';
import { film, filmMood, filmText, person, titleOverride, tmdbDisplay, tmdbWatch } from '../../../db/schema.ts';
import { byTitle } from '../../../engine/__tests__/fixture-source.ts';
import { getRuntime } from '../../runtime.ts';
import { factsResponse, searchResponse, similarResponse } from '../schemas.ts';
import { openCatalog, runtimeOn, send, TODAY, type Call } from './helpers.ts';

// Any file that exists stands in for the logo, so film images can be on.
vi.mock('../../../data/tmdb/logo.ts', () => ({ TMDB_LOGO: 'package.json' }));
vi.mock('../../runtime.ts', async (original) => ({ ...(await original<typeof import('../../runtime.ts')>()), getRuntime: vi.fn() }));

const PADDINGTON = byTitle('Paddington 2');
const TOTORO = byTitle('My Neighbor Totoro');
const CHEF = byTitle('Chef');
const ARRIVAL = byTitle('Arrival');
const SHINING = byTitle('The Shining');
const HIDDEN = byTitle('Dune');
const NO_SUCH_FILM = { error: { code: 'unknown_film', message: 'No such film, or not for this age band.' } };
const LEAD = `Paddington 2 is a 2017 film by Paul King. ${'It is a sequel. '.repeat(14)}This sentence does not fit in the excerpt any more.`;

let h: DbHandle;

/** The body of an answer with this status. */
async function read(call: Call, status = 200): Promise<unknown> {
  const res = await send(call);
  const body: unknown = await res.json();
  expect(res.status, JSON.stringify(body)).toBe(status);
  expect(res.headers.get('cache-control')).toBe('no-store');
  return body;
}
const search = async (query: string) => searchResponse.parse(await read([`films/search?${query}`]));
const titles = async (query: string) => (await search(query)).items.map((f) => f.title);
const facts = async (path: string) => factsResponse.parse(await read([`films/${path}`]));
const similar = async (body: object) => similarResponse.parse(await read(['similar', body]));

beforeAll(async () => {
  vi.stubEnv('CINEMATCH_TODAY', TODAY);
  vi.stubEnv('TMDB_API_TOKEN', 'test-token');
  vi.stubEnv('FILM_IMAGES', 'on');
  h = await openCatalog();
  await h.db.insert(person).values([{ id: 'Q90000001', name: 'First Actor' }, { id: 'Q90000002', name: 'Second Actor' }]);
  await h.db.update(film).set({ castQids: ['Q90000002', 'Q90000001'] }).where(eq(film.id, PADDINGTON));
  await h.db.update(filmText).set({ leadExcerpt: LEAD, wpRevid: 1234567890 }).where(eq(filmText.filmId, PADDINGTON));
  await h.db.update(filmText).set({ leadExcerpt: 'A film. It is short.', wpRevid: null }).where(eq(filmText.filmId, TOTORO));
  await h.db.update(film).set({ minAge: 18, mpaRating: 'NC-17' }).where(eq(film.id, SHINING));
  await h.db.insert(titleOverride).values({ kind: 'film', titleId: HIDDEN, hidden: true });
  // Texts and TMDB values no answer may contain.
  await h.db.update(film).set({ description: 'quokkaplot', tmdbId: sql`771000000 + ${film.sitelinks}` });
  await h.db.update(filmText).set({ textEn: 'quokkatext' });
  const films = await h.db.select({ id: film.id }).from(film);
  await h.db.delete(tmdbDisplay);
  await h.db.insert(tmdbDisplay).values(films.map(({ id }, i) => ({ filmId: id, tmdbId: 772000000 + i, posterPath: '/quokkaposter.jpg', backdropPath: '/quokkabackdrop.jpg', backdropAsked: true, voteAverage: 7.7125, voteCount: 773001 })));
  await h.db.insert(tmdbWatch).values(films.map(({ id }, i) => ({ filmId: id, tmdbId: 772000000 + i, regions: { CA: { link: null, stream: ['Quokkaservice'], rent: [], buy: [] } } })));
}, 120_000);
beforeEach(async () => void vi.mocked(getRuntime).mockResolvedValue(await runtimeOn(h)));
afterAll(async () => {
  vi.unstubAllEnvs();
  await h.close();
});

describe('GET /api/public/v1/films/search', () => {
  it('finds a film by a part of its title, also with one wrong letter', async () => {
    const answer = await search('q=Paddington');
    expect(answer.items[0]).toMatchObject({ id: PADDINGTON, title: 'Paddington 2', year: 2017 });
    expect(answer.audience).toEqual({ ageBand: '16_17', assumed: true });
    expect(await titles('q=Padington')).toContain('Paddington 2');
  });

  it.each(['q=', 'q=a', '', `q=${'a'.repeat(101)}`, 'q=dune&limit=31', 'q=dune&limit=0', 'q=dune&ageBand=12', 'q=dune&q=chef', 'q=dune&page=2'])('answers 400 to "%s"', async (query) => {
    expect(await read([`films/search?${query}`], 400)).toMatchObject({ error: { code: 'invalid_request' } });
  });

  it('shows only films of the age band, and counts the limit after that', async () => {
    await h.db.insert(titleOverride).values({ kind: 'film', titleId: TOTORO, title: 'The Shining Star' });
    vi.mocked(getRuntime).mockResolvedValue(await runtimeOn(h));
    try {
      expect(await titles('q=the shining&ageBand=adult&limit=1')).toEqual(['The Shining']);
      for (const band of ['&ageBand=under_10', '&ageBand=13_15', '']) expect(await titles(`q=the shining${band}&limit=1`), band).toEqual(['The Shining Star']);
    } finally {
      await h.db.delete(titleOverride).where(eq(titleOverride.titleId, TOTORO));
    }
  });

  it('does not find a hidden film', async () => {
    expect(await titles('q=dune&ageBand=adult')).not.toContain('Dune');
  });
});

describe('GET /api/public/v1/films/{id}', () => {
  it('gives every fact of the stored film', async () => {
    const [row] = await h.db.select().from(film).innerJoin(filmMood, eq(filmMood.filmId, film.id)).where(eq(film.id, PADDINGTON));
    const { film: f, ...rest } = await facts(PADDINGTON);
    const { film: stored, film_mood: mood } = row!;
    expect(f).toEqual({
      id: PADDINGTON,
      title: stored.title,
      year: stored.year,
      releaseDate: '2017-11-05',
      runtimeMin: stored.runtimeMin,
      genres: ['family', 'comedy', 'adventure'],
      fresh: false,
      minAge: { value: expect.any(Number), basis: expect.any(String) },
      wikipediaUrl: 'https://en.wikipedia.org/wiki/Paddington_2',
      directors: ['Paul King'],
      cast: ['Second Actor', 'First Actor'],
      moods: mood.moods.map((m) => m.id),
      axes: { tone: mood.tone, pace: mood.pace, intensity: mood.intensity, complexity: mood.complexity },
      excerpt: expect.any(Object),
    });
    expect(f.moods.length).toBeGreaterThan(0);
    expect(rest).toMatchObject({ audience: { ageBand: '16_17', assumed: true }, engineVersion: expect.any(String), catalogVersion: expect.any(String) });
  });

  it('gives the article text with its full credit, cut at the end of a sentence', async () => {
    const { film: f, attribution } = await facts(PADDINGTON);
    expect(f.excerpt).toEqual({
      text: expect.stringMatching(/^Paddington 2 is a 2017 film by Paul King\. .*It is a sequel\.$/),
      source: 'English Wikipedia',
      credit: 'English Wikipedia contributors',
      licence: 'CC BY-SA 4.0',
      licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
      url: 'https://en.wikipedia.org/wiki/Paddington_2',
      revisionUrl: 'https://en.wikipedia.org/w/index.php?oldid=1234567890',
      changes: 'cleaned and shortened',
    });
    expect(f.excerpt!.text.length).toBeLessThanOrEqual(300);
    expect(attribution).toContain('CC BY-SA 4.0');
  });

  it('gives no revision link without a revision, and no excerpt from a description', async () => {
    expect((await facts(TOTORO)).film.excerpt).toMatchObject({ text: 'A film. It is short.', revisionUrl: null });
    const chef = await facts(`${CHEF}?ageBand=adult`);
    expect(chef.film.excerpt).toBeNull();
    expect(chef.attribution).not.toContain('BY-SA');
  });

  it('gives the same bytes for an unknown id, a hidden film and a film outside the band', async () => {
    const answers = [];
    for (const path of ['Q1', `${HIDDEN}?ageBand=adult`, SHINING, `${SHINING}?ageBand=under_10`, `${SHINING}?ageBand=13_15`]) {
      const res = await send([`films/${path}`]);
      answers.push(JSON.stringify([res.status, [...res.headers], await res.text()]));
    }
    expect(new Set(answers).size).toBe(1);
    expect(await read(['films/Q1'], 404)).toEqual(NO_SUCH_FILM);
    expect((await facts(`${SHINING}?ageBand=adult`)).film.title).toBe('The Shining');
  });

  it.each(['abc', `${PADDINGTON}?ageBand=12`, `${PADDINGTON}?lang=en`, `${PADDINGTON}?id=${CHEF}`])('answers 400 to %s', async (path) => {
    await read([`films/${path}`], 400);
  });

  it.each([
    ['the rating alone', 12, null, { value: 12, basis: 'rating' }],
    ['the tag alone', null, 13, { value: 13, basis: 'estimate' }],
    ['the higher of both', 7, 13, { value: 13, basis: 'estimate' }],
    ['the higher of both, the rating', 13, 7, { value: 13, basis: 'rating' }],
    ['none', null, null, null],
  ])('takes the minimum age from %s', async (_, minAge, tagMinAge, expected) => {
    await h.db.update(film).set({ minAge }).where(eq(film.id, CHEF));
    await h.db.update(filmMood).set({ tagMinAge }).where(eq(filmMood.filmId, CHEF));
    vi.mocked(getRuntime).mockResolvedValue(await runtimeOn(h));
    expect((await facts(`${CHEF}?ageBand=adult`)).film.minAge).toEqual(expected);
  });
});

describe('POST /api/public/v1/similar', () => {
  it('gives the same picks for an id and a title, and never the film itself', async () => {
    const byId = await similar({ film: ARRIVAL, k: 10 });
    const named = await similar({ film: 'Arrival', k: 10 });
    expect(byId.items).toHaveLength(10);
    expect(named.items).toEqual(byId.items);
    expect(byId.seed.title).toBe('Arrival');
    expect(byId.alternatives).toEqual([]);
    expect(byId.items.map((i) => i.id)).not.toContain(ARRIVAL);
    for (const i of byId.items) expect(i.reason.length).toBeGreaterThan(0);
  });

  it('follows the modifiers and leaves out the excluded films', async () => {
    const first = await similar({ film: ARRIVAL });
    const exclude = first.items.map((i) => i.id);
    const next = await similar({ film: ARRIVAL, exclude });
    expect(next.items.filter((i) => exclude.includes(i.id))).toEqual([]);
    const shorter = await similar({ film: ARRIVAL, modifiers: ['shorter'] });
    expect(shorter.items).not.toEqual(first.items);
    for (const i of shorter.items) expect(i.runtimeMin).toBeLessThan(first.seed.runtimeMin!);
  });

  it('names the other films a title may mean', async () => {
    await h.db.insert(titleOverride).values({ kind: 'film', titleId: TOTORO, title: 'Paddington Station' });
    vi.mocked(getRuntime).mockResolvedValue(await runtimeOn(h));
    try {
      const { seed, alternatives } = await similar({ film: 'paddington' });
      expect([seed, ...alternatives].map((f) => f.id).sort()).toEqual([PADDINGTON, TOTORO].sort());
    } finally {
      await h.db.delete(titleOverride).where(eq(titleOverride.titleId, TOTORO));
    }
  });

  it('answers a film outside the band like an unknown one, by id and by title', async () => {
    const calls = [{ film: 'Q1' }, { film: 'zzqqxx' }, { film: HIDDEN, ageBand: 'adult' }];
    for (const named of [SHINING, 'The Shining']) calls.push({ film: named }, { film: named, ageBand: 'under_10' }, { film: named, ageBand: '13_15' });
    for (const body of calls) expect(await read(['similar', body], 404), JSON.stringify(body)).toEqual(NO_SUCH_FILM);
    expect((await similar({ film: 'The Shining', ageBand: 'adult' })).seed.id).toBe(SHINING);
  });

  it.each([{}, { film: 'a' }, { film: ARRIVAL, k: 11 }, { film: ARRIVAL, modifiers: ['louder'] }, { film: ARRIVAL, mood: 'cozy' }])('answers 400 to %j', async (body) => {
    await read(['similar', body], 400);
  });
});

it('treats a call with no band as one that says 16_17, in every operation', async () => {
  // Films between the bands: rated 17, one of them named in the text, by title and by id.
  const [r, near] = [CHEF, TOTORO];
  const saved = await h.db.select({ id: film.id, minAge: film.minAge, mpaRating: film.mpaRating }).from(film).where(inArray(film.id, [r, near]));
  await h.db.update(film).set({ minAge: 17, mpaRating: 'R' }).where(inArray(film.id, [r, near]));
  await h.db.insert(titleOverride).values({ kind: 'film', titleId: near, title: 'Paddington Station' });
  vi.mocked(getRuntime).mockResolvedValue(await runtimeOn(h));
  const posts: Array<[string, object]> = [
    ['recommend', { mood: 'cozy', k: 10 }],
    ['recommend', { mood: 'funny', k: 10, taste: { loved: [r, ARRIVAL] } }],
    ['recommend', { text: 'something about a chef, warm and slow', k: 10 }],
    ['recommend', { text: 'films like Chef' }],
    ['recommend', { text: 'films like Paddington Statoin' }],
    ['recommend', { mood: 'cozy', company: 'kids', k: 10 }],
    ['similar', { film: ARRIVAL, k: 10 }],
    ['similar', { film: 'paddington', k: 10 }],
    ['similar', { film: r }],
    ['similar', { film: 'Chef' }],
    ['fresh', { k: 10 }],
    ['fresh', { cinemaRelease: true, k: 10 }],
  ];
  const gets = ['films/search?q=paddington', 'films/search?q=chef', 'films/search?q=the&limit=30', `films/${PADDINGTON}?`, `films/${r}?`];
  const pairs: Array<[Call, Call]> = [
    ...posts.map(([path, body]): [Call, Call] => [[path, body], [path, { ...body, ageBand: '16_17' }]]),
    ...gets.map((path): [Call, Call] => [[path], [`${path}&ageBand=16_17`]]),
  ];
  try {
    for (const [none, sent] of pairs) {
      const [a, b] = [await send(none), await send(sent)];
      const [assumed, named] = [await a.text(), await b.text()];
      expect(a.status, JSON.stringify(none)).toBe(b.status);
      expect(assumed.replace('"assumed":true', '"assumed":false'), JSON.stringify(none)).toBe(named);
      if (a.status === 200) expect(assumed).toContain('"audience":{"ageBand":"16_17","assumed":true}');
    }
    expect((await search('q=paddington&ageBand=adult')).items).toHaveLength(2);
    expect(await titles('q=paddington')).toEqual(['Paddington 2']);
    expect((await similar({ film: 'paddington' })).alternatives).toEqual([]);
    await read([`films/${r}`], 404);
  } finally {
    await h.db.delete(titleOverride).where(eq(titleOverride.titleId, near));
    for (const { id, ...f } of saved) await h.db.update(film).set(f).where(eq(film.id, id));
  }
});

it('puts no TMDB value, no plot and no embedding text into any answer, and answers the same bytes without TMDB rows', async () => {
  const calls: Call[] = [
    ['recommend', { mood: 'cozy', k: 10, ageBand: 'adult' }],
    ['recommend', { text: 'films like Arrival', k: 10 }],
    ['similar', { film: 'Arrival', k: 10, taste: { loved: [TOTORO] } }],
    ['fresh', { ageBand: 'adult' }],
    ['fresh', { cinemaRelease: true, ageBand: 'adult' }],
    ['films/search?q=the&limit=30&ageBand=adult'],
    ...[PADDINGTON, TOTORO, CHEF].map((id): Call => [`films/${id}?ageBand=adult`]),
  ];
  const answers = async () => {
    const all: string[] = [];
    for (const call of calls) all.push(JSON.stringify(await read(call)));
    return all;
  };
  const withRows = await answers();
  withRows.forEach((text, i) => expect(text, calls[i]![0]).not.toMatch(/tmdb|quokka|77[123]0\d{2}|7\.71|"images"/i));
  await h.db.delete(tmdbDisplay);
  await h.db.delete(tmdbWatch);
  expect(await answers()).toEqual(withRows);
});
