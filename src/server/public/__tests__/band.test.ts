import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DbHandle } from '../../../db/client.ts';
import { film, filmMood, newRelease } from '../../../db/schema.ts';
import { byTitle, fixtureCandidates, fixtureFilms } from '../../../engine/__tests__/fixture-source.ts';
import { getRuntime } from '../../runtime.ts';
import { openCatalog, runtimeOn, send, TODAY, type Call } from './helpers.ts';

/** One age rule for the five operations: no answer names a film outside the band, however the call asks for it. */

vi.mock('../../runtime.ts', async (original) => ({ ...(await original<typeof import('../../runtime.ts')>()), getRuntime: vi.fn() }));

const BANDS = ['under_10', '10_12', '13_15', '16_17'] as const;
type Band = (typeof BANDS)[number] | 'adult' | undefined;
/** A film of this year in cinemas that nobody has tagged. */
const untagged = byTitle('Perfect Days');
/** A film with an adult rating that came to cinemas this year, so the release list holds it. */
const adultRelease = byTitle('Hereditary');
const TITLES = new Map(fixtureFilms.map((f) => [f.id, f.title]));

let h: DbHandle;

beforeAll(async () => {
  vi.stubEnv('CINEMATCH_TODAY', TODAY);
  h = await openCatalog();
  await h.db.update(film).set({ lane: 'fresh', releaseDate: '2024-05-20', minAge: null, mpaRating: null }).where(eq(film.id, untagged));
  await h.db.update(film).set({ releaseDate: '2024-05-20', minAge: 18 }).where(eq(film.id, adultRelease));
  await h.db.update(filmMood).set({ family: null, tagMinAge: null }).where(eq(filmMood.filmId, untagged));
  const [release] = await h.db.select().from(newRelease).limit(1);
  for (const id of [untagged, adultRelease]) {
    const row = { ...release!, id, title: TITLES.get(id)!, releaseDate: '2024-05-20' };
    await h.db.insert(newRelease).values(row).onConflictDoUpdate({ target: newRelease.id, set: row });
  }
  vi.mocked(getRuntime).mockResolvedValue(await runtimeOn(h));
}, 120_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  await h.close();
});

const withBand = ([path, body]: Call, ageBand: Band): Call => (!ageBand ? [path, body] : body ? [path, { ...body, ageBand }] : [`${path}${path.includes('?') ? '&' : '?'}ageBand=${ageBand}`]);
async function answer(call: Call, band: Band): Promise<{ status: number; body: string }> {
  const res = await send(withBand(call, band));
  return { status: res.status, body: await res.text() };
}

/** The calls that ask for one film: by its id, its title, a wrong letter, its director, its place in a list. */
function callsFor(id: string): Call[] {
  const title = TITLES.get(id)!;
  const wrong = `${title.slice(0, -1)}x`;
  const director = fixtureFilms.find((f) => f.id === id)!.directors[0];
  return [
    [`films/${id}`],
    ...[title, wrong].map((q): Call => [`films/search?q=${encodeURIComponent(q)}&limit=25`]),
    ...[id, title, wrong].map((name): Call => ['similar', { film: name }]),
    ...[title, `films like ${title}`, `films like ${wrong}`, `films by ${director}`].map((text): Call => ['recommend', { text, k: 10 }]),
  ];
}
const LISTS: Call[] = [['recommend', { mood: 'cozy', k: 10 }], ['recommend', { mood: 'scary', k: 10 }], ['recommend', { text: 'a new film', k: 10 }], ['fresh', { k: 10 }], ['fresh', { cinemaRelease: true, k: 10 }]];

/** The films the facts of a band leave out: the answer for an id the catalogue does not have. */
async function outsideOf(band: Band): Promise<string[]> {
  const out = [];
  for (const { id } of fixtureCandidates) if ((await answer([`films/${id}`], band)).status === 404) out.push(id);
  return out;
}

describe('the age rule of the five operations', () => {
  it.each(BANDS)('%s: no answer names a film outside the band', async (band) => {
    const outside = await outsideOf(band);
    expect(outside).toEqual(expect.arrayContaining([untagged, adultRelease]));
    const names = (body: string) => outside.filter((id) => body.includes(`"${id}"`) || body.includes(`"title":${JSON.stringify(TITLES.get(id))}`));
    const unknown = await answer(['films/Q999999999'], band);
    for (const call of LISTS) expect(names((await answer(call, band)).body), JSON.stringify(call)).toEqual([]);
    for (const id of outside) {
      for (const call of callsFor(id)) {
        const { status, body } = await answer(call, band);
        expect(names(body), JSON.stringify(call)).toEqual([]);
        if (call[0] === `films/${id}` || (call[1] as { film?: string } | undefined)?.film === id) expect({ status, body }).toEqual(unknown);
      }
    }
  });

  it('an adult gets those films, so the calls above can name them', async () => {
    expect(await outsideOf('adult')).toEqual([]);
    for (const id of [untagged, adultRelease]) {
      for (const call of callsFor(id).slice(0, 5)) expect((await answer(call, 'adult')).body, JSON.stringify(call)).toContain(id);
      expect((await answer(['fresh', { cinemaRelease: true, k: 10 }], 'adult')).body).toContain(id);
    }
  });

  it('no band answers as 16_17 and says that it assumed it', async () => {
    const calls = [...LISTS, ...[untagged, adultRelease, byTitle('Arrival'), byTitle('Coco')].flatMap(callsFor)];
    for (const call of calls) {
      const [none, named] = [await answer(call, undefined), await answer(call, '16_17')];
      expect({ ...none, body: none.body.replace('"assumed":true', '"assumed":false') }, JSON.stringify(call)).toEqual(named);
    }
  });
});
