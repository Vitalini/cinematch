import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db/client.ts';
import { profile } from '../db/schema.ts';
import { ERA_IDS, INTENSITIES, WATCH_WITH } from '../engine/about.ts';
import type { StatedTaste } from '../engine/types.ts';
import { isEmptyAbout, MAX_LOVED_GENRES, type AboutYou } from './about-answers.ts';
import { GENRE_THEME_IDS } from './theme-ids.ts';

const distinct = (xs: readonly string[]) => new Set(xs).size === xs.length;
const EACH_ONCE = 'each value once';
const choices = <const T extends readonly string[]>(values: T) => z.array(z.enum(values));

/** The answer shape, checked on every write and every read. */
export const aboutSchema: z.ZodType<AboutYou> = z
  .object({
    watchWith: choices(WATCH_WITH).refine(distinct, EACH_ONCE),
    lovedGenres: choices(GENRE_THEME_IDS).max(MAX_LOVED_GENRES, `at most ${MAX_LOVED_GENRES} genres`).refine(distinct, EACH_ONCE),
    neverGenres: choices(GENRE_THEME_IDS).refine(distinct, EACH_ONCE),
    eras: choices(ERA_IDS).refine(distinct, EACH_ONCE),
    intensity: z.enum(INTENSITIES).nullable(),
  })
  .strict()
  .refine((a) => !a.neverGenres.some((g) => a.lovedGenres.includes(g)), { message: 'a genre cannot be in both lists', path: ['neverGenres'] });

const inListOrder = <T>(list: readonly T[], chosen: readonly T[]) => list.filter((x) => chosen.includes(x));

/**
 * Equal answers give equal engine input: watch company, never genres and eras in list order;
 * loved genres keep the viewer's order. Answers with nothing chosen become null.
 */
export function normaliseAbout(a: AboutYou): AboutYou | null {
  if (isEmptyAbout(a)) return null;
  return {
    watchWith: inListOrder(WATCH_WITH, a.watchWith),
    lovedGenres: [...a.lovedGenres],
    neverGenres: inListOrder(GENRE_THEME_IDS, a.neverGenres),
    eras: inListOrder(ERA_IDS, a.eras),
    intensity: a.intensity,
  };
}

/**
 * What a profile told about itself: the year of birth and the answers, each null when not given.
 * Stored answers that fail the schema read as null and are never logged. Both reach the browser
 * only through the profile and onboarding GETs.
 */
export async function loadAboutYou(db: Db, profileId: string): Promise<{ birthYear: number | null; about: AboutYou | null }> {
  const [row] = await db.select({ birthYear: profile.birthYear, about: profile.about }).from(profile).where(eq(profile.id, profileId));
  const parsed = aboutSchema.safeParse(row?.about ?? null);
  return { birthYear: row?.birthYear ?? null, about: parsed.success ? normaliseAbout(parsed.data) : null };
}

/** The answers as the engine reads them: undefined, never null, without answers, so the engine input stays as it was. */
export const statedOf = (about: AboutYou | null): StatedTaste | undefined => (about ? { ...about } : undefined);
