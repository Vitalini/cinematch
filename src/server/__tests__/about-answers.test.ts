import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDb, type DbHandle } from '../../db/client.ts';
import { profile } from '../../db/schema.ts';
import { EMPTY_ABOUT, type AboutYou } from '../about-answers.ts';
import { aboutSchema, loadAboutYou, normaliseAbout, statedOf } from '../about-store.ts';

const full: AboutYou = { watchWith: ['kids', 'alone'], lovedGenres: ['comedy', 'animation'], neverGenres: ['thriller', 'horror'], eras: ['2010s_now', 'classics'], intensity: 'gentle' };
const issues = (value: unknown) => {
  const parsed = aboutSchema.safeParse(value);
  return parsed.success ? [] : parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
};

let h: DbHandle;
beforeAll(async () => {
  h = await openDb('memory:');
}, 60_000);
afterAll(async () => {
  await h.close();
});

describe('the answer shape', () => {
  it('accepts a full answer and an empty one', () => {
    expect(aboutSchema.parse(full)).toEqual(full);
    expect(aboutSchema.parse(EMPTY_ABOUT)).toEqual(EMPTY_ABOUT);
  });

  it('takes at most five loved genres', () => {
    expect(issues({ ...full, neverGenres: [], lovedGenres: ['action', 'comedy', 'drama', 'horror', 'crime', 'fantasy'] })).toEqual([{ path: 'lovedGenres', message: 'at most 5 genres' }]);
  });

  it('refuses a genre in both lists', () => {
    expect(issues({ ...full, lovedGenres: ['comedy'], neverGenres: ['comedy'] })).toEqual([{ path: 'neverGenres', message: 'a genre cannot be in both lists' }]);
  });

  it('refuses a value given twice', () => {
    expect(issues({ ...full, eras: ['classics', 'classics'] })).toEqual([{ path: 'eras', message: 'each value once' }]);
    expect(issues({ ...full, watchWith: ['kids', 'kids'] })).toEqual([{ path: 'watchWith', message: 'each value once' }]);
  });

  it('refuses a genre that is not a genre theme, an unknown intensity, and a missing or extra key', () => {
    expect(issues({ ...full, lovedGenres: ['western'] }).map((i) => i.path)).toEqual(['lovedGenres.0']);
    expect(issues({ ...full, intensity: 'loud' }).map((i) => i.path)).toEqual(['intensity']);
    expect(issues({ ...full, eras: undefined }).map((i) => i.path)).toEqual(['eras']);
    expect(issues({ ...full, birthYear: 1990 })).toHaveLength(1);
  });
});

describe('normalising', () => {
  it('puts watch company, never genres and eras in list order and keeps the loved order', () => {
    expect(normaliseAbout(full)).toEqual({ watchWith: ['alone', 'kids'], lovedGenres: ['comedy', 'animation'], neverGenres: ['horror', 'thriller'], eras: ['classics', '2010s_now'], intensity: 'gentle' });
  });

  it('turns answers with nothing chosen into null, and keeps an intensity alone', () => {
    expect(normaliseAbout(EMPTY_ABOUT)).toBeNull();
    expect(normaliseAbout({ ...EMPTY_ABOUT, intensity: 'anything' })).toEqual({ ...EMPTY_ABOUT, intensity: 'anything' });
  });

  it('gives the engine nothing without answers', () => {
    expect(statedOf(null)).toBeUndefined();
    expect(statedOf(full)).toEqual(full);
  });
});

describe('reading stored answers', () => {
  it('reads stored answers normalised with the year, and a value that fails the schema as null', async () => {
    const [good, bad, none] = await h.db
      .insert(profile)
      .values([{ about: full, birthYear: 1990 }, { about: { ...full, intensity: 'loud' } as unknown as AboutYou, birthYear: 2016 }, {}])
      .returning({ id: profile.id });
    expect(await loadAboutYou(h.db, good!.id)).toEqual({ birthYear: 1990, about: normaliseAbout(full) });
    expect(await loadAboutYou(h.db, bad!.id)).toEqual({ birthYear: 2016, about: null });
    expect(await loadAboutYou(h.db, none!.id)).toEqual({ birthYear: null, about: null });
  });
});
