import { eq, notInArray, sql } from 'drizzle-orm';
import { isMain, runCli } from '../../cli.ts';
import { openDb, urlFromArgs, type Db } from '../../db/client.ts';
import { film, filmEmbedding, filmMood, type TagMethod } from '../../db/schema.ts';
import { excludedSet } from '../../db/upsert.ts';
import { AXES, MOODS, normaliseAxis, type Axis, type AxisPoint } from '../../engine/moods.ts';
import { dot, meanUnit } from '../../engine/vector.ts';
import { QUERY_PREFIX, type Embedder } from '../embed/model.ts';
import { fmt, writeStep } from '../setup-state.ts';
import { genrePrior } from './genre-priors.ts';
import { AXIS_PROMPTS } from './prompts.ts';
import { filmTagSchema, type FilmTag } from './schema.ts';

export const STEP = 'axes';
export const METHOD_VERSION = 'zs-1';
const PRIOR_WEIGHT = 0.3;
const MIN_FIT = 0.6;
const MAX_MOODS = 3;

export interface TagInput {
  id: string;
  vector: ArrayLike<number>;
  buckets: readonly string[];
  mpaRating: string | null;
}

/** Pole vectors per axis and one vector per mood, each a normalised mean of prompt embeddings. */
export interface PromptSet {
  poles: Record<Axis, { low: Float32Array; high: Float32Array }>;
  moods: Record<string, Float32Array>;
}

/** Every prompt the tagger embeds, without the query prefix. */
export function promptTexts(): string[] {
  return [...new Set([...AXES.flatMap((a) => [...AXIS_PROMPTS[a].low, ...AXIS_PROMPTS[a].high]), ...MOODS.flatMap((m) => m.prompts)])];
}

/** Builds the prompt set from embedded prompt texts (keyed by the text without prefix). */
export function promptSet(vectors: ReadonlyMap<string, ArrayLike<number>>): PromptSet {
  const of = (texts: readonly string[]) =>
    meanUnit(
      texts.map((t) => {
        const v = vectors.get(t);
        if (!v) throw new Error(`No vector for prompt "${t}"`);
        return v;
      }),
    );
  return {
    poles: Object.fromEntries(AXES.map((a) => [a, { low: of(AXIS_PROMPTS[a].low), high: of(AXIS_PROMPTS[a].high) }])) as PromptSet['poles'],
    moods: Object.fromEntries(MOODS.map((m) => [m.id, of(m.prompts)])),
  };
}

/** Embeds the prompts as short queries, with the model card's query prefix. */
export async function embedPrompts(embedder: Embedder): Promise<Map<string, Float32Array>> {
  const texts = promptTexts();
  const vectors = await embedder.embed(texts.map((t) => QUERY_PREFIX + t));
  return new Map(texts.map((t, i) => [t, vectors[i]!]));
}

/** Percentile rank in [0, 1] per value; ties share their mean rank. */
export function percentiles(values: readonly number[]): number[] {
  const n = values.length;
  if (n === 1) return [0.5];
  const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(n);
  for (let i = 0; i < n; ) {
    let j = i;
    while (j + 1 < n && order[j + 1]![0] === order[i]![0]) j++;
    const pct = (i + j) / 2 / (n - 1);
    for (let k = i; k <= j; k++) out[order[k]![1]] = pct;
    i = j + 1;
  }
  return out;
}

/** Catalog quintile (1-5) per value. */
export function quintiles(values: readonly number[]): number[] {
  return percentiles(values).map((p) => Math.min(5, 1 + Math.floor(p * 5)));
}

function zScores(values: readonly number[]): number[] {
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const sd = Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length) || 1;
  return values.map((v) => (v - mean) / sd);
}

const FAMILY_BUCKETS = ['family', 'animation'];
const NOT_FAMILY_BUCKETS = ['horror', 'war'];

export function familyOk(input: Pick<TagInput, 'buckets' | 'mpaRating'>, axes: AxisPoint): boolean {
  if (input.buckets.some((b) => NOT_FAMILY_BUCKETS.includes(b)) || axes.tone >= 4 || axes.intensity >= 4) return false;
  return input.mpaRating === 'G' || input.mpaRating === 'PG' || input.buckets.some((b) => FAMILY_BUCKETS.includes(b));
}

/**
 * The zero-shot tagger. Per axis: the pole difference of cosines, z-scored over the catalog,
 * mixed 0.7/0.3 with the genre prior, then cut into catalog quintiles. Mood fit mixes the
 * percentile of the mood-prompt cosine with the distance to the mood's target point.
 */
export function tagFilms(films: readonly TagInput[], prompts: PromptSet): FilmTag[] {
  const priors = films.map((f) => genrePrior(f.buckets));
  const axes = films.map(() => ({}) as AxisPoint);
  for (const a of AXES) {
    const { low, high } = prompts.poles[a];
    const raw = zScores(films.map((f) => dot(f.vector, high) - dot(f.vector, low)));
    const values = quintiles(raw.map((z, i) => (1 - PRIOR_WEIGHT) * z + PRIOR_WEIGHT * priors[i]![a]));
    values.forEach((v, i) => (axes[i]![a] = v));
  }

  const fits = films.map(() => [] as Array<{ id: string; fit: number }>);
  for (const m of MOODS) {
    const pct = percentiles(films.map((f) => dot(f.vector, prompts.moods[m.id]!)));
    films.forEach((_, i) => {
      const dist = AXES.reduce((s, a) => s + Math.abs(normaliseAxis(axes[i]![a]) - normaliseAxis(m.target[a])), 0);
      fits[i]!.push({ id: m.id, fit: 0.5 * pct[i]! + 0.5 * (1 - dist / 4) });
    });
  }

  return films.map((f, i) => ({
    film_id: f.id,
    axes: axes[i]!,
    moods: fits[i]!
      .filter((m) => m.fit >= MIN_FIT)
      .sort((x, y) => y.fit - x.fit || x.id.localeCompare(y.id))
      .slice(0, MAX_MOODS)
      .map((m) => ({ id: m.id, fit: Math.round(m.fit * 100) / 100 })),
    family_ok: familyOk(f, axes[i]!),
    method: 'zero_shot' as const,
    method_version: METHOD_VERSION,
  }));
}

/** Parses a pgvector text value such as `[0.1,0.2]`. */
const parseVector = (v: string | number[]) => (typeof v === 'string' ? Float32Array.from(JSON.parse(v) as number[]) : Float32Array.from(v));

/**
 * The `axes` setup step: tags every embedded film and stores its axes, moods and family flag.
 * Films tagged by Claude Haiku (`npm run tag:haiku`) keep those tags unless `overwriteHaiku` is set,
 * and films tagged from the committed tag file (`tags`) keep theirs unless `overwriteTags` is set.
 * With `untaggedOnly`, films that already have tags keep them and only new films are written:
 * axes are catalog quintiles, so retagging after the catalog grows would move every film a little.
 * With `staleOnly`, the quintiles are still taken over every embedded film, but rows are written
 * only for films with no tags or with tags from another text (`text_hash`). With `ids`, the same
 * quintiles are taken and only those films are written: no other film moves, nothing is pruned and
 * the setup step record is left as it is.
 */
export async function tagCatalog(
  db: Db,
  embedder: Embedder,
  opts: { log?: (l: string) => void; overwriteHaiku?: boolean; overwriteTags?: boolean; untaggedOnly?: boolean; staleOnly?: boolean; ids?: readonly string[] } = {},
): Promise<{ films: number; keptHaiku: number; seconds: number }> {
  const log = opts.log ?? (() => {});
  const started = Date.now();
  if (!opts.ids) await writeStep(db, STEP, 'running');
  const res = await db.execute<{ id: string; v: string; text_hash: string; buckets: string[]; mpa: string | null }>(sql`
    select e.film_id as id, e.embedding::text as v, e.text_hash, f.genre_buckets as buckets, f.mpa_rating as mpa
    from ${filmEmbedding} e join ${film} f on f.id = e.film_id order by e.film_id`);
  const rows = res.rows;
  const tags = tagFilms(
    rows.map((r) => ({ id: r.id, vector: parseVector(r.v), buckets: r.buckets, mpaRating: r.mpa })),
    promptSet(await embedPrompts(embedder)),
  );

  const values = tags.map((t, i) => {
    filmTagSchema.parse(t);
    return {
      filmId: t.film_id,
      ...t.axes,
      moods: t.moods,
      familyOk: t.family_ok,
      method: t.method,
      methodVersion: t.method_version,
      textHash: rows[i]!.text_hash,
      taggedAt: new Date(),
    };
  });
  const kept: TagMethod[] = [...(opts.overwriteHaiku ? [] : ['haiku' as const]), ...(opts.overwriteTags ? [] : ['tags' as const])];
  let written = values;
  if (opts.ids) {
    const only = new Set(opts.ids);
    written = values.filter((v) => only.has(v.filmId));
  } else if (opts.staleOnly) {
    const stored = await db.select({ id: filmMood.filmId, hash: filmMood.textHash }).from(filmMood);
    const hashOf = new Map(stored.map((r) => [r.id, r.hash]));
    written = values.filter((v) => hashOf.get(v.filmId) !== v.textHash);
  }
  for (let i = 0; i < written.length; i += 1000) {
    const insert = db.insert(filmMood).values(written.slice(i, i + 1000));
    await (opts.untaggedOnly
      ? insert.onConflictDoNothing({ target: filmMood.filmId })
      : insert.onConflictDoUpdate({
          target: filmMood.filmId,
          // A zero-shot row carries no tag-file columns: a `tags` row it overwrites stops counting as tagged.
          set: excludedSet(filmMood, ['tone', 'pace', 'intensity', 'complexity', 'moods', 'familyOk', 'family', 'tagMinAge', 'known', 'method', 'methodVersion', 'textHash', 'taggedAt']),
          ...(kept.length ? { setWhere: notInArray(filmMood.method, kept) } : {}),
        }));
  }
  if (opts.ids) return { films: written.length, keptHaiku: 0, seconds: (Date.now() - started) / 1000 };
  const counted = await db.execute<{ n: number }>(sql`select count(*)::int as n from ${filmMood} where ${filmMood.method} = 'haiku'`);
  const keptHaiku = opts.overwriteHaiku ? 0 : (counted.rows[0]?.n ?? 0);
  const ids = values.map((v) => v.filmId);
  await db.delete(filmMood).where(ids.length ? notInArray(filmMood.filmId, ids) : sql`true`);

  const seconds = (Date.now() - started) / 1000;
  const check = await genreToneCheck(db);
  await writeStep(db, STEP, 'done', {
    counts: { films: values.length, with_moods: tags.filter((t) => t.moods.length > 0).length, horror_tone: check.horror, family_tone: check.family, seconds: Math.round(seconds) },
  });
  log(`axes: ${values.length} films tagged in ${fmt(seconds)}; mean tone horror ${check.horror} vs family ${check.family}`);
  if (keptHaiku > 0) log(`axes: kept the Haiku tags of ${keptHaiku} films (--overwrite-haiku replaces them)`);
  return { films: values.length, keptHaiku, seconds };
}

/** Mean tone of horror films and of family films; horror must be darker. */
export async function genreToneCheck(db: Db): Promise<{ horror: number; family: number; ok: boolean }> {
  const mean = async (bucket: string) => {
    const r = await db.execute<{ m: number | null }>(sql`
      select avg(m.tone)::float as m from ${filmMood} m join ${film} f on f.id = m.film_id where ${bucket} = any(f.genre_buckets)`);
    return Math.round((r.rows[0]?.m ?? NaN) * 100) / 100;
  };
  const horror = await mean('horror');
  const family = await mean('family');
  return { horror, family, ok: horror > family };
}

/** Prints the axis values of named films. */
async function showFilms(db: Db, titles: string[]): Promise<void> {
  for (const title of titles) {
    const rows = await db
      .select({ id: film.id, title: film.title, year: film.year, tone: filmMood.tone, pace: filmMood.pace, intensity: filmMood.intensity, complexity: filmMood.complexity, moods: filmMood.moods })
      .from(film)
      .innerJoin(filmMood, eq(filmMood.filmId, film.id))
      .where(eq(film.title, title));
    for (const r of rows) {
      console.log(`${r.title} (${r.year}, ${r.id}): tone ${r.tone}, pace ${r.pace}, intensity ${r.intensity}, complexity ${r.complexity}; ${r.moods.map((m) => `${m.id} ${m.fit}`).join(', ')}`);
    }
  }
}

if (isMain(import.meta.url)) {
  runCli(async () => {
    const { db, close } = await openDb(urlFromArgs(process.argv));
    try {
      const c = await genreToneCheck(db);
      console.log(`mean tone horror > family: ${c.ok ? 'OK' : 'FAIL'} (${c.horror} vs ${c.family})`);
      const titles = process.argv.slice(2).filter((a, i, all) => a !== '--dir' && all[i - 1] !== '--dir');
      await showFilms(db, titles);
      if (!c.ok) process.exitCode = 1;
    } finally {
      await close();
    }
  });
}
