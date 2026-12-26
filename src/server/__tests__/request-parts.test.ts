import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMBEDDING_DIM, QUERY_PREFIX, type Embedder } from '../../data/embed/model.ts';
import { openDb, type DbHandle } from '../../db/client.ts';
import { loadFixtureCatalog } from '../../db/fixture-catalog.ts';
import { film } from '../../db/schema.ts';
import { MOODS } from '../../engine/moods.ts';
import type { RecommendRequest } from '../../engine/types.ts';
import { handleOnboardingPost, handleProfilePatch, handleRecommend } from '../api.ts';
import { createPgSource } from '../candidates.ts';
import { parseText } from '../parse-text.ts';
import type { RecommendResponse } from '../recommend-service.ts';
import { REQUEST_PARTS, withoutParts, type Removal } from '../request-parts.ts';
import { createRuntime, type Runtime } from '../runtime.ts';
import { newProfile } from './profiles.ts';
import { loadIndex } from '../search.ts';
import { textNames, type TextNames } from '../text-names.ts';

const stubEmbedder: Embedder = {
  model: 'stub',
  dim: EMBEDDING_DIM,
  embed: async (texts) => texts.map((s) => Float32Array.from({ length: EMBEDDING_DIM }, (_, i) => Math.sin(s.length * (i + 1)) / Math.sqrt(EMBEDDING_DIM / 2))),
};

let h: DbHandle;
let rt: Runtime;
let names: TextNames;
beforeAll(async () => {
  h = await openDb('memory:');
  await loadFixtureCatalog(h.db);
  rt = await createRuntime({ db: h.db, source: createPgSource(h.db), cookieSecret: 'test-secret-test-secret-test-secret', loadEmbedder: async () => stubEmbedder });
  names = textNames(await loadIndex(h.db));
}, 60_000);
afterAll(async () => {
  await h.close();
});

const send = (path: string, method: string, body: unknown, cookie = '') => new Request(`http://localhost/api/v1${path}`, { method, headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
async function ask(body: object, cookie?: string): Promise<RecommendResponse & { runtimes: Array<number | null> }> {
  const res = await handleRecommend(rt, send('/recommend', 'POST', body, cookie));
  expect(res.status).toBe(200);
  const answer = (await res.json()) as RecommendResponse;
  return { ...answer, runtimes: answer.items.map((i) => i.film.runtimeMin) };
}
/** A new profile with these fields. */
async function profileWith(fields: object): Promise<string> {
  const cookie = await newProfile(rt);
  expect((await handleProfilePatch(rt, send('/profile', 'PATCH', fields, cookie))).ok).toBe(true);
  return cookie;
}
const about = (answers: object) => ({ about: { watchWith: [], lovedGenres: [], neverGenres: [], eras: [], intensity: null, ...answers } });
const LIKE = 'like Arrival but newer, under two hours';

describe('one country of a list left out', () => {
  const text = 'a comedy, not from the United States or the United Kingdom';
  const left = async (drop: Removal[], request = text) => (await ask({ text: request, drop })).understood.conditions?.map((c) => c.id) ?? [];

  it('comes back alone, and the other one still holds', async () => {
    expect(await left([])).toEqual(['country_out:GB-US']);
    expect(await left(['country_out:US'])).toEqual(['country_out:GB']);
    expect(await left(['country_out:GB'])).toEqual(['country_out:US']);
    expect(await left(['country_out:US', 'country_out:GB'])).toEqual([]);
    expect(await left(['country_out:GB-US'])).toEqual([]);
  });

  it('is one limit when another condition says the same: one row, one count, one check', async () => {
    const both = 'a comedy, not from the United States or the United Kingdom, nothing American, under 1 minute';
    const { understood } = await ask({ text: both, drop: ['country_out:GB'] });
    expect(understood.conditions?.map((c) => c.id)).toEqual(['country_out:US', 'minutes:0']);
    expect(understood.limits).toEqual(['genres', 'country_out:US', 'minutes:0']);
    const { request, conditions } = await parseText(both, { embedder: stubEmbedder, names });
    expect(withoutParts(request, ['country_out:GB'], { conditions }).origins).toEqual([{ kind: 'country_out', codes: ['US'] }]);
  });

  it('leaves a separate refusal of one of its countries, when the row of the whole list is taken back', async () => {
    const both = 'a comedy, not from the United States or the United Kingdom, nothing American, under 1 minute';
    expect(await left([], both)).toEqual(['country_out:GB-US', 'country_out:US', 'minutes:0']);
    expect(await left(['country_out:GB-US'], both)).toEqual(['country_out:US', 'minutes:0']);
    // The chip of one country lets that country in.
    expect(await left(['country_out:US'], both)).toEqual(['country_out:GB', 'minutes:0']);
  });

  it('leaves as a whole after one of its countries left', async () => {
    const three = 'a comedy, not French, American or British';
    expect(await left(['country_out:US'], three)).toEqual(['country_out:FR-GB']);
    expect(await left(['country_out:US', 'country_out:FR-GB'], three)).toEqual([]);
  });

  it('changes what the engine checks, and a list of wanted countries keeps its id', async () => {
    const { request, conditions } = await parseText('a Danish or Swedish film, not in English or French', { embedder: stubEmbedder, names });
    const asked = withoutParts(request, ['language_out:fr', 'country_in:SE'], { conditions });
    expect(asked.origins).toEqual([{ kind: 'country_in', codes: ['DK', 'SE'] }, { kind: 'language_out', codes: ['en'] }]);
  });
});

describe('a part of the request taken back', () => {
  it('reads a sentence into parts, with the numbers the seed gives', async () => {
    const { understood } = await ask({ text: `${LIKE} and shorter` });
    expect(understood).toMatchObject({ company: 'solo', maxRuntimeMin: 119, seed: { title: 'Arrival', modifiers: ['newer', 'shorter'] }, seedLimits: { fromYear: 2017, maxRuntimeMin: 106 } });
  });

  it('leaves the rest of the sentence in force', async () => {
    const { understood } = await ask({ text: LIKE, drop: ['runtime'] });
    expect(understood).not.toHaveProperty('maxRuntimeMin');
    expect(understood.seed).toMatchObject({ title: 'Arrival', modifiers: ['newer'] });
    const shorter = await ask({ text: 'like Arrival but newer and shorter', drop: ['newer'] });
    expect(shorter.understood.seed?.modifiers).toEqual(['shorter']);
    expect(shorter.understood.seedLimits).toEqual({ maxRuntimeMin: 106 });
    expect(shorter.runtimes.length).toBeGreaterThan(0);
    for (const min of shorter.runtimes) expect(min).toBeLessThanOrEqual(106);
  });

  it('keeps a length and a company chosen after the text lost its own', async () => {
    const text = 'a funny film with kids under two hours';
    expect((await ask({ text, maxRuntimeMin: 90 })).understood).toMatchObject({ maxRuntimeMin: 90, company: 'kids' });
    const longer = await ask({ text, maxRuntimeMin: 150, company: 'couple', drop: ['runtime', 'company'] });
    expect(longer.understood).toMatchObject({ maxRuntimeMin: 150, company: 'couple' });
    expect((await ask({ text, company: 'couple', drop: ['runtime'] })).understood).toMatchObject({ company: 'kids' });
    expect((await ask({ moodId: 'cozy', maxRuntimeMin: 90, drop: ['runtime'] })).understood.maxRuntimeMin).toBe(90);
  });

  it('takes the preset company, and never the age rule', async () => {
    const parent = await profileWith(about({ watchWith: ['kids'] }));
    expect((await ask({ moodId: 'cozy' }, parent)).understood.company).toBe('kids');
    expect((await ask({ moodId: 'cozy', drop: ['company'] }, parent)).understood.company).toBe('solo');
    const child = await profileWith({ birthYear: new Date().getFullYear() - 9 });
    expect((await ask({ text: 'a funny film with kids', drop: [...REQUEST_PARTS] }, child)).understood.suitability).toBe('child');
  });

  it('says which left-out genres the text rules out, and brings only those back', async () => {
    const cookie = await profileWith(about({ neverGenres: ['horror'] }));
    const { understood } = await ask({ text: 'a comedy, not a western' }, cookie);
    expect(understood).toMatchObject({ without: ['horror', 'western'], leftOut: ['western'] });
    expect((await ask({ text: 'a comedy, not a western', drop: ['genre_out:western'] }, cookie)).understood).toMatchObject({ without: ['horror'] });
    // An older page can still name them together; that changes nothing.
    expect((await ask({ text: 'a comedy, not a western', drop: ['without'] }, cookie)).understood).toMatchObject({ leftOut: ['western'] });
  });

  it('answers a request with every part taken back, without an error or an "unclear"', async () => {
    const { items, understood } = await ask({ text: 'a 1980s western with kids under 100 minutes, not scary, no musicals, not American', drop: [...REQUEST_PARTS, 'genre_out:music', 'country_out:US'] });
    expect(items).toHaveLength(5);
    expect(understood).toMatchObject({ company: 'solo' });
    for (const key of ['era', 'genres', 'maxRuntimeMin', 'applied', 'without', 'conditions', 'limits', 'unclear']) expect(understood, key).not.toHaveProperty(key);
  });

  it('offers no row for a never genre the text rules out again', async () => {
    const cookie = await profileWith(about({ neverGenres: ['thriller'] }));
    const { understood } = await ask({ text: 'a comedy under 60 minutes, not a thriller' }, cookie);
    expect(understood.limits).toEqual(['genres', 'minutes:59']);
  });

  it('refuses a part it does not know', async () => {
    expect((await handleRecommend(rt, send('/recommend', 'POST', { moodId: 'cozy', drop: ['age'] }))).status).toBe(400);
  });

  const fields: Array<[Removal, string, string]> = [
    ['person', 'Villeneuve under two hours', 'onlyIds'],
    ['runtime', 'a thriller under two hours', 'maxRuntimeMin'],
    ['era', 'a 1980s thriller', 'years'],
    ['genres', 'a thriller under two hours', 'genres'],
    ['axes', 'a sad thriller', 'axisTarget'],
    ['slow', 'a slow thriller', 'axisBounds'],
    ['fast', 'a fast-paced thriller', 'axisBounds'],
    ['not_dark', 'a thriller, not depressing', 'axisBounds'],
    ['not_scary', 'a thriller, not scary', 'withoutGenres'],
    ['genre_out:western', 'a thriller, not a western', 'withoutGenres'],
    ['country_in:JP', 'a Japanese thriller', 'origins'],
    ['language_out:fr', 'a thriller, not in French', 'origins'],
    ['minutes:119', 'a thriller under two hours', 'maxRuntimeMin'],
    ['documentaries', 'a documentary under two hours', 'includeDocumentaries'],
    ['lesser_known', 'an obscure thriller', 'lesserKnown'],
  ];
  it.each(fields)('%s leaves "%s" as it was but for its own field', async (part, text, field) => {
    const { request, ...asked } = await parseText(text, { embedder: stubEmbedder, names });
    const full = request as unknown as Record<string, unknown>;
    const left = withoutParts(request as RecommendRequest, [part], asked) as unknown as Record<string, unknown>;
    expect(full[field]).toBeDefined();
    expect(left[field] ?? []).toHaveLength(0);
    const own = [field, ...(part === 'genres' ? ['namedGenres'] : part === 'slow' || part === 'fast' ? ['axisTarget'] : [])];
    const rest = (r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).filter(([k]) => !own.includes(k)));
    expect(rest(left)).toEqual(rest(full));
  });
});

describe('a mood the app takes from a typed genre', () => {
  it('ranks the picks, and no line says the person asked for its feel', async () => {
    const romantic = MOODS.findIndex((m) => m.id === 'romantic');
    const embedder: Embedder = {
      ...stubEmbedder,
      embed: async (texts) =>
        texts.map((text) => {
          const prompt = MOODS.findIndex((m) => m.prompts.some((p) => text === QUERY_PREFIX + p));
          return Float32Array.from({ length: EMBEDDING_DIM }, (_, i) => (i === (prompt < 0 ? romantic : prompt) ? 1 : 0));
        }),
    };
    const typed = await createRuntime({ db: h.db, source: rt.source, cookieSecret: 'test-secret-test-secret-test-secret', loadEmbedder: async () => embedder });
    const answer = (await (await handleRecommend(typed, send('/recommend', 'POST', { text: 'a romance' }))).json()) as RecommendResponse;
    expect(answer.understood.moodId).toBe('romantic');
    expect(answer.items.length).toBeGreaterThan(0);
    for (const { why } of answer.items) expect(why).not.toContain('as you asked');
  });
});

describe('a request with too few films', () => {
  const IMPOSSIBLE = 'a western from the 1930s with kids under 60 minutes';

  it('names each limit once, and drops none by itself', async () => {
    const { items, understood } = await ask({ text: IMPOSSIBLE });
    expect(items).toEqual([]);
    expect(understood).toMatchObject({ genres: ['western'], era: { from: 1930 }, maxRuntimeMin: 59, company: 'kids' });
    expect([...understood.limits!].sort()).toEqual(['company', 'era', 'genres', 'minutes:59']);
  });

  it('names the time limit of the form beside the typed one, and "less widely known" of the form', async () => {
    const { understood } = await ask({ text: IMPOSSIBLE, maxRuntimeMin: 120, familiarity: 'less' });
    expect([...understood.limits!].sort()).toEqual(['company', 'era', 'familiarity', 'genres', 'minutes:59', 'runtime']);
  });

  it('names "less widely known" twice when the text and the form both ask, each with its own id', async () => {
    const { understood } = await ask({ text: `${IMPOSSIBLE}, a hidden gem`, familiarity: 'less' });
    expect(understood.limits!.filter((l) => l === 'familiarity' || l === 'lesser_known').sort()).toEqual(['familiarity', 'lesser_known']);
  });

  it('names no limit for a full page, a replacement card or an unread text', async () => {
    expect((await ask({ moodId: 'cozy' })).understood).not.toHaveProperty('limits');
    expect((await ask({ text: IMPOSSIBLE, taken: [] })).understood).not.toHaveProperty('limits');
    expect((await ask({ text: 'like Breaking Bad under 60 minutes' })).understood).not.toHaveProperty('limits');
  });
});

describe('the offer of less widely known films', () => {
  it('f3: comes with the twentieth rated film, and changes no picks by itself', async () => {
    const ids = (await h.db.select({ id: film.id }).from(film).orderBy(film.id).limit(20)).map((r) => r.id);
    const rate = async (cookie: string, filmIds: string[]) =>
      expect((await handleOnboardingPost(rt, send('/onboarding', 'POST', { marks: filmIds.map((filmId, i) => ({ filmId, kind: (['love', 'seen', 'dislike'] as const)[i % 3] })) }, cookie))).ok).toBe(true);
    const cookie = await newProfile(rt);
    await rate(cookie, ids.slice(0, 19));
    expect((await ask({ moodId: 'cozy' }, cookie)).understood).not.toHaveProperty('offerLessKnown');
    // A second mark on a film is no second film.
    await rate(cookie, ids.slice(0, 1));
    expect((await ask({ moodId: 'cozy' }, cookie)).understood).not.toHaveProperty('offerLessKnown');
    await rate(cookie, ids.slice(19));
    const { understood } = await ask({ moodId: 'cozy' }, cookie);
    expect(understood).toMatchObject({ offerLessKnown: true });
    expect(understood).not.toHaveProperty('lesserKnown');
    expect((await ask({ moodId: 'cozy', familiarity: 'less' }, cookie)).understood).not.toHaveProperty('offerLessKnown');
  });
});

describe('words the catalogue does not know', () => {
  it.each([
    ['a silent western from 2024', ['silent']],
    ['something funny with subtitles on Netflix', ['with subtitles', 'on Netflix']],
    ['a black-and-white film in 4K, dubbed', ['black-and-white', 'in 4K', 'dubbed']],
    ['Silent, silent and silent', ['Silent']],
    ['like Silent Running', []],
    ['a film about a peacock', []],
    ['a funny film for two', []],
  ])('names them in "%s"', async (text, unknown) => {
    expect((await parseText(text, { embedder: stubEmbedder, names })).unused ?? []).toEqual(unknown);
  });

  it.each([
    ['something funny, nothing on Netflix', 'nothing on Netflix'],
    ['a funny film, not on Hulu', 'not on Hulu'],
    ["a funny film that isn't on Disney+", "isn't on Disney+"],
  ])('read no wish in a refused service: "%s"', async (text, phrase) => {
    const { understood } = await ask({ text });
    expect(understood).not.toHaveProperty('unknown');
    expect(understood).toMatchObject({ dropped: [{ phrase, reason: 'not_supported' }] });
    const { rest, wish } = await parseText(text, { embedder: stubEmbedder, names });
    for (const read of [rest, wish]) expect(read).not.toMatch(/netflix|hulu|disney/i);
  });

  it('only names them: the request keeps its year, its genre and its text', async () => {
    const { understood } = await ask({ text: 'a silent western from 2024' });
    expect(understood).toMatchObject({ unknown: ['silent'], genres: ['western'], era: { from: 2024, to: 2024 } });
    expect((await parseText('a silent western from 2024', { embedder: stubEmbedder, names })).rest).toContain('silent');
  });
});
