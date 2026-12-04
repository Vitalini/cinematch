/**
 * The committed tag file `catalog/film-tags.jsonl`: one row per catalogue film, numbers and ids
 * only, from one offline tagging run. The `tags` setup step applies it over the zero-shot rows; a
 * film without a row, a build with `--no-tags` and a build without the file keep zero-shot tags.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import type { Db } from '../../db/client.ts';
import { film, filmMood } from '../../db/schema.ts';
import { excludedSet } from '../../db/upsert.ts';
import { MOOD_IDS } from '../../engine/moods.ts';
import { fromRoot } from '../../paths.ts';

export const TAG_FILE = fromRoot('catalog', 'film-tags.jsonl');
export const STEP = 'tags';
/** `family_ok` of a tagged film: made for families and an estimated minimum age of PG or lower. */
export const FAMILY_OK_MAX_AGE = 8;
export const INPUT_CODES = ['p250', 'pfull', 'fx'] as const;

const level = z.number().int().min(1).max(5);
const flag = z.union([z.literal(0), z.literal(1)]);
/** A fit from 0.60 to 1.00 with at most two decimals. */
const fit = z
  .number()
  .min(0.6)
  .max(1)
  .refine((x) => Math.abs(x * 100 - Math.round(x * 100)) < 1e-9, 'a fit has at most two decimals');

export const tagRowSchema = z
  .object({
    id: z.string().regex(/^Q\d+$/),
    t: level,
    p: level,
    i: level,
    c: level,
    m: z
      .array(z.tuple([z.enum(MOOD_IDS), fit]))
      .max(3)
      .refine((ms) => new Set(ms.map(([id]) => id)).size === ms.length, 'a mood appears twice')
      .refine((ms) => ms.every(([, f], k) => k === 0 || ms[k - 1]![1] >= f), 'moods are best first'),
    fam: flag,
    age: z.number().int().min(0).max(18),
    known: flag,
    in: z.enum(INPUT_CODES),
    model: z.string().regex(/^[A-Za-z0-9._:@/-]{1,80}$/, 'a model id, not free text'),
    rubric: z.string().regex(/^[0-9a-f]{12}$/),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .strict();
export type TagRow = z.infer<typeof tagRowSchema>;

/** Parses the tag file; the error names the line. Rows must be unique by id. */
export function parseTagFile(text: string, name = 'film-tags.jsonl'): TagRow[] {
  const seen = new Set<string>();
  return text.split('\n').flatMap((line, i) => {
    if (line.trim() === '') return [];
    let raw: unknown;
    try {
      raw = JSON.parse(line);
    } catch {
      throw new Error(`${name}:${i + 1}: not valid JSON`);
    }
    const parsed = tagRowSchema.safeParse(raw);
    if (!parsed.success) throw new Error(`${name}:${i + 1}: ${parsed.error.issues.map((x) => `${x.path.join('.') || 'row'} ${x.message}`).join('; ')}`);
    if (seen.has(parsed.data.id)) throw new Error(`${name}:${i + 1}: ${parsed.data.id} appears twice`);
    seen.add(parsed.data.id);
    return [parsed.data];
  });
}

/** A short hash of the file's bytes, so the setup step reruns when the file changes. */
export const fileHash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 12);

/** The tag file's text, or null when it does not exist. */
export const readTagFile = (file: string = TAG_FILE): string | null => (existsSync(file) ? readFileSync(file, 'utf8') : null);

/** The `film_mood` row of one tag row; the stored `text_hash` is kept. */
export function moodRow(r: TagRow) {
  return {
    filmId: r.id,
    tone: r.t,
    pace: r.p,
    intensity: r.i,
    complexity: r.c,
    moods: r.m.map(([id, f]) => ({ id, fit: f })),
    family: r.fam === 1,
    tagMinAge: r.age,
    known: r.known === 1,
    familyOk: r.fam === 1 && r.age <= FAMILY_OK_MAX_AGE,
    method: 'tags' as const,
    methodVersion: `tags-${r.rubric}`,
    taggedAt: new Date(),
  };
}

export interface ApplyResult {
  applied: number;
  /** Catalogue films without a row: they keep their zero-shot tags. */
  withoutRow: number;
  /** Rows for films that are not in the catalogue: skipped. */
  notInCatalog: number;
}

/** Upserts the rows of catalogue films into `film_mood` in one transaction, so a failure applies none; other films keep their rows. */
export async function applyTags(db: Db, rows: readonly TagRow[]): Promise<ApplyResult> {
  const ids = new Set((await db.select({ id: film.id }).from(film)).map((r) => r.id));
  const inCatalog = rows.filter((r) => ids.has(r.id));
  await db.transaction(async (tx) => {
    for (let i = 0; i < inCatalog.length; i += 1000) {
      const values = inCatalog.slice(i, i + 1000).map(moodRow);
      await tx
        .insert(filmMood)
        .values(values)
        .onConflictDoUpdate({
          target: filmMood.filmId,
          set: excludedSet(filmMood, ['tone', 'pace', 'intensity', 'complexity', 'moods', 'family', 'tagMinAge', 'known', 'familyOk', 'method', 'methodVersion', 'taggedAt']),
        });
    }
  });
  return { applied: inCatalog.length, withoutRow: ids.size - inCatalog.length, notInCatalog: rows.length - inCatalog.length };
}
