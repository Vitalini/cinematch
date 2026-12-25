import { eq, inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { POST } from '../../../app/api/public/v1/recommend/route.ts';
import type { DbHandle } from '../../../db/client.ts';
import { film, filmMood, profile, titleOverride } from '../../../db/schema.ts';
import { byTitle, fixtureVector } from '../../../engine/__tests__/fixture-source.ts';
import type { Llm } from '../../../llm/client.ts';
import { peerStamp } from '../../admin/peer.ts';
import { handleReactionPost, handleRecommend } from '../../api.ts';
import { getRuntime, type Runtime } from '../../runtime.ts';
import { COOKIE_NAME, signProfileId } from '../../session.ts';
import { publicCatalogOf } from '../runtime.ts';
import { answerOf, only, openCatalog, post, runtimeOn, SECRET, stubEmbedder, TODAY } from './helpers.ts';

vi.mock('../../runtime.ts', async (original) => ({ ...(await original<typeof import('../../runtime.ts')>()), getRuntime: vi.fn() }));

let h: DbHandle;
let rt: Runtime;
const serve = (next: Runtime) => vi.mocked(getRuntime).mockResolvedValue(next);
const ask = async (body: unknown) => answerOf(await POST(post(body)));
const idsOf = async (body: unknown) => (await ask(body)).items.map((i) => i.id);

beforeAll(async () => {
  vi.stubEnv('CINEMATCH_TODAY', TODAY);
  h = await openCatalog();
  rt = await runtimeOn(h);
  serve(rt);
});
afterEach(() => void serve(rt));
afterAll(async () => {
  vi.unstubAllEnvs();
  await h.close();
});

describe('POST /api/public/v1/recommend', () => {
  it('answers a mood with five picks, their reasons and the assumed band', async () => {
    const res = await POST(post({ mood: 'cozy' }));
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('set-cookie')).toBeNull();
    const answer = await answerOf(res);
    expect(answer.items).toHaveLength(5);
    for (const item of answer.items) {
      expect(item.reason.length).toBeGreaterThan(0);
      expect(item.reasons.length).toBeGreaterThan(0);
      expect(item).not.toHaveProperty('look');
      expect(item).not.toHaveProperty('primaryGenre');
    }
    expect(answer).toMatchObject({ understood: { mood: 'cozy', company: 'solo' }, audience: { ageBand: '16_17', assumed: true }, ignoredIds: [], catalogVersion: rt.catalogVersion });
    expect((await ask({ ageBand: 'adult', k: 1 })).audience).toEqual({ ageBand: 'adult', assumed: false });
  });

  it.each([
    ['a year of birth', { birthYear: 1990 }],
    ['one film in two taste lists', { taste: { loved: ['Q20382729'], seen: ['Q20382729'] } }],
    ['a day before the first one', { released: { from: '0000-01-01', to: '2020-01-01' } }],
    ['a range that runs back', { years: { from: 2010, to: 2000 } }],
    ['an unknown field in taste', { taste: { watched: [] } }],
    ['no JSON', '{'],
  ])('answers 400 to %s', async (_, body) => {
    const res = await POST(post(body));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toMatch(/^invalid_/);
  });

  it('answers 403 to a caller whose address is unknown or from the network', async () => {
    for (const stamp of ['', peerStamp('192.168.1.20')]) {
      const res = await POST(post({ mood: 'cozy' }, { 'x-cinematch-peer': stamp }));
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe('forbidden');
    }
  });

  it('gives a stated taste the picks and reasons of a stored profile with the same reactions', async () => {
    const taste = {
      loved: ['My Neighbor Totoro', 'Sicario', 'The Conjuring'].map(byTitle),
      disliked: ['Airplane!', 'Hot Fuzz'].map(byTitle),
      seen: ['Memento', 'Chef'].map(byTitle),
    };
    const [row] = await h.db.insert(profile).values({}).returning({ id: profile.id });
    const cookie = `${COOKIE_NAME}=${encodeURIComponent(signProfileId(row!.id, SECRET))}`;
    for (const [kind, ids] of [['love', taste.loved], ['dislike', taste.disliked], ['seen', taste.seen]] as const) {
      for (const filmId of ids) expect((await handleReactionPost(rt, post({ filmId, kind }, { cookie }))).status).toBe(200);
    }
    const app = (await (await handleRecommend(rt, post({ moodId: 'cozy', k: 10 }, { cookie }))).json()) as { items: Array<{ film: { id: string }; reasons: string[] }> };
    const open = await ask({ mood: 'cozy', k: 10, ageBand: 'adult', taste });
    expect(open.items.map((i) => [i.id, i.reasons])).toEqual(app.items.map((i) => [i.film.id, i.reasons]));
    expect(open.items.flatMap((i) => i.reasons).join(' ')).toContain('My Neighbor Totoro');
  });

  it('treats a hidden film and an unknown id in the taste the same way', async () => {
    const hidden = byTitle('Arrival');
    await h.db.insert(titleOverride).values({ kind: 'film', titleId: hidden, hidden: true });
    try {
      serve(await runtimeOn(h));
      const { ignoredIds, ...withHidden } = await ask({ mood: 'cozy', taste: { loved: [hidden] } });
      const { ignoredIds: unknown, ...withUnknown } = await ask({ mood: 'cozy', taste: { loved: ['Q999999999'] } });
      expect([ignoredIds, unknown]).toEqual([[hidden], ['Q999999999']]);
      expect(withHidden).toEqual(withUnknown);
    } finally {
      await h.db.delete(titleOverride);
    }
  });

  it('does not know a word that only a hidden film has', async () => {
    const id = byTitle('Paterson');
    const text = 'xqzvbn paterson';
    expect((await ask({ text, ageBand: 'adult' })).understood.unclear).toBeUndefined();
    await h.db.insert(titleOverride).values({ kind: 'film', titleId: id, hidden: true });
    try {
      serve(await runtimeOn(h));
      expect((await ask({ text, ageBand: 'adult' })).understood.unclear).toBe(true);
    } finally {
      await h.db.delete(titleOverride);
    }
  });

  it('lets explicit dates win over a decade in the text', async () => {
    const text = 'a film from the 1990s';
    expect((await ask({ text })).understood.years).toEqual({ from: 1990, to: 1999 });
    const years = await ask({ text, years: { from: 2010, to: 2019 } });
    expect(years.understood.years).toEqual({ from: 2010, to: 2019 });
    expect(years.items.length).toBeGreaterThan(0);
    for (const i of years.items) expect(i.year).toSatisfy((y: number) => y >= 2010 && y <= 2019);
    const released = await ask({ text, released: { from: '2016-01-01', to: '2017-12-31' } });
    expect(released.understood).toMatchObject({ released: { from: '2016-01-01', to: '2017-12-31' } });
    expect(released.understood.years).toBeUndefined();
    expect(released.items.length).toBeGreaterThan(0);
    for (const i of released.items) expect(i.releaseDate).toMatch(/^201[67]-/);
  });

  it('answers 503 without the loader message when the model does not load, and still answers a mood', async () => {
    serve(await runtimeOn(h, { loadEmbedder: () => Promise.reject(new Error('no weights in /secret/place/model.onnx')) }));
    const res = await POST(post({ text: 'something about chess' }));
    expect(res.status).toBe(503);
    const body = await res.text();
    expect(JSON.parse(body).error.code).toBe('model_unavailable');
    expect(body).not.toContain('secret/place');
    expect((await ask({ mood: 'cozy' })).items).toHaveLength(5);
  });

  it('never asks the optional language model', async () => {
    const called = vi.fn();
    // Whatever method a caller reads is this one function.
    serve(await runtimeOn(h, { llm: new Proxy({} as Llm, { get: () => called }) }));
    await ask({ text: 'a slow film about the sea' });
    await ask({ mood: 'cozy' });
    expect(called).not.toHaveBeenCalled();
  });

  it('shows a catalogue change after a refresh, and gives each runtime its own public catalogue', async () => {
    const id = byTitle('Chef');
    const mine = await runtimeOn(h);
    serve(mine);
    const chef = async () => (await ask({ ageBand: 'adult', ...only(id) })).items.map((i) => i.title);
    expect(await chef()).toEqual(['Chef']);
    const [saved] = await h.db.select({ v: film.catalogVersion }).from(film).where(eq(film.id, id));
    try {
      await h.db.insert(titleOverride).values({ kind: 'film', titleId: id, title: 'Chef, edited' });
      await h.db.update(film).set({ catalogVersion: 'v-next' }).where(eq(film.id, id));
      await mine.refreshCatalog();
      expect(await chef()).toEqual(['Chef, edited']);
      expect((await ask({ mood: 'cozy' })).catalogVersion).toBe('v-next');
    } finally {
      await h.db.delete(titleOverride);
      await h.db.update(film).set({ catalogVersion: saved!.v }).where(eq(film.id, id));
    }
    expect(publicCatalogOf(mine)).toBe(publicCatalogOf(mine));
    expect(publicCatalogOf(mine)).not.toBe(publicCatalogOf(rt));
  });
});

describe('the age band', () => {
  /** Films planted on fixture rows: what the band reads of each one. */
  const planted = {
    family: byTitle('My Neighbor Totoro'),
    from10: byTitle('Paterson'),
    from13: byTitle('Chef'),
    from16: byTitle('Arrival'),
    r: byTitle('Hot Fuzz'),
    nc17: byTitle('Seven'),
    horror: byTitle('The Conjuring'),
    newFresh: byTitle('Perfect Days'),
    newNoLane: byTitle('Paddington 2'),
  };
  const untagged = { family: null, tagMinAge: null };
  let saved: { films: Array<typeof film.$inferSelect>; moods: Array<typeof filmMood.$inferSelect> };
  let bands: Runtime;
  const passing = async (body: object) => {
    const ids = await idsOf({ ...only(...Object.values(planted)), ...body });
    return Object.entries(planted).flatMap(([name, id]) => (ids.includes(id) ? [name] : []));
  };

  beforeAll(async () => {
    const ids = Object.values(planted);
    saved = { films: await h.db.select().from(film).where(inArray(film.id, ids)), moods: await h.db.select().from(filmMood).where(inArray(filmMood.filmId, ids)) };
    for (const [id, minAge] of [[planted.from10, 10], [planted.from13, 13], [planted.from16, 16]] as const) {
      await h.db.update(film).set({ minAge }).where(eq(film.id, id));
      await h.db.update(filmMood).set({ family: false, tagMinAge: minAge, known: true, intensity: 2 }).where(eq(filmMood.filmId, id));
    }
    await h.db.update(film).set({ minAge: 18, mpaRating: 'NC-17' }).where(eq(film.id, planted.nc17));
    await h.db.update(film).set({ minAge: null, mpaRating: null }).where(eq(film.id, planted.horror));
    await h.db.update(film).set({ lane: 'fresh', releaseDate: '2024-03-01', minAge: null, mpaRating: null }).where(eq(film.id, planted.newFresh));
    await h.db.update(film).set({ lane: null, releaseDate: '2024-03-01' }).where(eq(film.id, planted.newNoLane));
    await h.db.update(filmMood).set(untagged).where(inArray(filmMood.filmId, [planted.horror, planted.newFresh, planted.newNoLane]));
    bands = await runtimeOn(h);
  });
  afterAll(async () => {
    for (const { id, ...f } of saved.films) await h.db.update(film).set(f).where(eq(film.id, id));
    for (const { filmId, ...m } of saved.moods) await h.db.update(filmMood).set(m).where(eq(filmMood.filmId, filmId));
  });

  it.each([
    ['under_10', ['family']],
    ['10_12', ['family', 'from10']],
    ['13_15', ['family', 'from10', 'from13']],
    ['16_17', ['family', 'from10', 'from13', 'from16']],
    [undefined, ['family', 'from10', 'from13', 'from16']],
    ['adult', ['family', 'from10', 'from13', 'from16', 'r', 'nc17', 'horror', 'newFresh', 'newNoLane']],
  ])('%s', async (ageBand, expected) => {
    serve(bands);
    expect(await passing({ ageBand })).toEqual(expected);
  });

  it('keeps to films for children when the request or its text names them, for an adult too', async () => {
    serve(bands);
    expect(await passing({ ageBand: 'adult', company: 'kids' })).toEqual(['family']);
    expect(await passing({ ageBand: 'adult', company: 'solo', text: 'something to watch with my kids' })).toEqual(['family']);
    expect(await passing({ ageBand: 'adult', company: 'kids', text: 'a film for date night' })).toEqual(['family']);
  });

  it('says how old a viewer should be, and on what basis', async () => {
    serve(bands);
    const { items } = await ask({ ageBand: 'adult', ...only(...Object.values(planted)) });
    const age = (id: string) => items.find((i) => i.id === id)!.minAge;
    expect(age(planted.nc17)).toEqual({ value: 18, basis: 'rating' });
    expect(age(planted.newFresh)).toBeNull();
    expect(age(planted.family)).toEqual({ value: expect.any(Number), basis: 'estimate' });
  });

  it('never names a film outside the band, typed exactly or with a wrong letter', async () => {
    for (const text of ['films like Hereditary', 'films like Hereditarry', 'a film like The Shining']) {
      const answer = await ask({ text, ageBand: '10_12' });
      expect(answer.items).toEqual([]);
      expect(answer.understood.unclear).toBe(true);
      expect(JSON.stringify(answer)).not.toMatch(/Heredit|Shining/i);
    }
    const adult = await ask({ text: 'films like Hereditary', ageBand: 'adult' });
    expect(adult.items.length).toBeGreaterThan(0);
    expect((await ask({ text: 'films like Hereditarry', ageBand: 'adult' })).understood.didYouMean).toMatchObject({ title: 'Hereditary' });
  });

  /** An answer that says nothing but the request's own fields. */
  const unread = { items: [], understood: { company: 'solo', unclear: true } };

  it('never names a person whose films are all outside the band', async () => {
    const text = 'films by Ari Aster';
    expect(await ask({ text })).toMatchObject(unread);
    expect((await ask({ text })).understood).toEqual(unread.understood);
    const adult = await ask({ text, ageBand: 'adult' });
    expect(adult.understood.person).toMatchObject({ name: 'Ari Aster' });
    expect(adult.items.map((i) => i.title)).toEqual(['Hereditary']);
    // One film inside the band is enough, and only that film is picked.
    expect((await ask({ text: 'films by Richard Linklater', ageBand: '13_15' })).items.map((i) => i.title)).toEqual(['School of Rock']);
  });

  it.each([
    ['its text', 'xqzvbn hereditary', stubEmbedder],
    // The typed words are in no film's text, and their meaning is near that film alone.
    ['its meaning', 'xqzvbn', { ...stubEmbedder, embed: async (texts: string[]) => texts.map(() => fixtureVector(byTitle('Hereditary'))) }],
  ])('does not read a text that only a film outside the band knows, by %s', async (_, text, embedder) => {
    serve(await runtimeOn(h, { loadEmbedder: async () => embedder }));
    expect((await ask({ text })).understood).toEqual(unread.understood);
    expect((await ask({ text })).items).toEqual([]);
    expect((await ask({ text, ageBand: 'adult' })).items.length).toBeGreaterThan(0);
    await h.db.insert(titleOverride).values({ kind: 'film', titleId: byTitle('Hereditary'), hidden: true });
    try {
      serve(await runtimeOn(h, { loadEmbedder: async () => embedder }));
      expect((await ask({ text, ageBand: 'adult' })).understood).toEqual(unread.understood);
    } finally {
      await h.db.delete(titleOverride);
    }
  });

  it.each([
    ['a year', 'Death Race 2000', 'Death Race 2000 tonight'],
    ['a word for new films', 'The New Mutants', 'The New Mutants film tonight'],
    ['the words of its other title', 'Date Night Western', 'cidade de deus'],
  ])('takes nothing from the title of a film outside the band: %s', async (_, title, text) => {
    await h.db.insert(titleOverride).values({ kind: 'film', titleId: byTitle('City of God'), title });
    try {
      serve(await runtimeOn(h));
      expect((await ask({ text })).understood).toEqual(unread.understood);
      expect((await ask({ text, ageBand: 'adult' })).understood).not.toHaveProperty('years');
    } finally {
      await h.db.delete(titleOverride);
    }
  });
});
