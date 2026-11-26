import { and, eq, inArray, sql } from 'drizzle-orm';
import { isMain, runCli } from '../../cli.ts';
import { openDb, urlFromArgs, type Db } from '../../db/client.ts';
import { filmEmbedding, filmText } from '../../db/schema.ts';
import { excludedSet } from '../../db/upsert.ts';
import { fmt, noStep, progress, readStep, writeStep } from '../setup-state.ts';
import type { Embedder } from './model.ts';

export const STEP = 'embed';
/** Rows written per insert. */
export const BATCH = 32;

export interface EmbedResult {
  embedded: number;
  skipped: number;
  seconds: number;
  rate: number;
}

/**
 * Embeds every film text whose vector is missing or was made from another text or model. With
 * `ids`, only those films, and the setup step record is left as it is.
 */
export async function embedFilms(db: Db, embedder: Embedder, opts: { log?: (l: string) => void; ids?: readonly string[] } = {}): Promise<EmbedResult> {
  const log = opts.log ?? (() => {});
  const step = opts.ids ? noStep : writeStep;
  await step(db, STEP, 'running');
  const pending = await db
    .select({ id: filmText.filmId, text: filmText.textEn, hash: filmText.textHash })
    .from(filmText)
    .leftJoin(
      filmEmbedding,
      and(eq(filmEmbedding.filmId, filmText.filmId), eq(filmEmbedding.textHash, filmText.textHash), eq(filmEmbedding.model, embedder.model)),
    )
    .where(and(sql`${filmEmbedding.filmId} is null`, opts.ids ? inArray(filmText.filmId, [...opts.ids]) : undefined))
    .orderBy(filmText.filmId);
  const total = await db.$count(filmText);

  const started = Date.now();
  for (let i = 0; i < pending.length; i += BATCH) {
    const batch = pending.slice(i, i + BATCH);
    const vectors = await embedder.embed(batch.map((p) => p.text));
    await db
      .insert(filmEmbedding)
      .values(batch.map((p, j) => ({ filmId: p.id, model: embedder.model, embedding: Array.from(vectors[j]!), textHash: p.hash })))
      .onConflictDoUpdate({ target: filmEmbedding.filmId, set: excludedSet(filmEmbedding, ['model', 'embedding', 'textHash']) });
    const done = i + batch.length;
    if (done >= 200 && (done % 1024 < BATCH || done === pending.length)) {
      log(progress('embed', done, pending.length, started));
      await step(db, STEP, 'running', { cursor: { done } });
    }
  }

  const seconds = (Date.now() - started) / 1000;
  const rate = pending.length / Math.max(seconds, 0.001);
  const result = { embedded: pending.length, skipped: total - pending.length, seconds, rate };
  await step(db, STEP, 'done', {
    counts: { films: total, embedded: pending.length, skipped: result.skipped, dim: embedder.dim, model: embedder.model, seconds: Math.round(seconds), rate: Number(rate.toFixed(1)) },
  });
  log(`embed: ${pending.length} embedded, ${result.skipped} unchanged in ${fmt(seconds)} (${rate.toFixed(1)}/s)`);
  return result;
}

/** `embedded = films with text` check, plus the rate of the last run. */
export async function embedReport(db: Db): Promise<{ ok: boolean; lines: string[] }> {
  const res = await db.execute<{ texts: number; current: number; dim: number | null }>(sql`
    select count(*)::int as texts, count(e.film_id)::int as current, max(vector_dims(e.embedding))::int as dim
    from film_text t left join film_embedding e on e.film_id = t.film_id and e.text_hash = t.text_hash`);
  const c = res.rows[0]!;
  const step = await readStep(db, STEP);
  const counts = (step?.counts ?? {}) as Record<string, unknown>;
  const ok = c.texts > 0 && c.current === c.texts;
  return {
    ok,
    lines: [
      `embedded = films with text: ${ok ? 'OK' : 'FAIL'} (${c.current}/${c.texts}, dim ${c.dim ?? '-'})`,
      `rate ${counts.rate ?? '-'}/s (${counts.embedded ?? 0} embedded in the last run, model ${counts.model ?? '-'})`,
    ],
  };
}

if (isMain(import.meta.url)) {
  runCli(async () => {
    const { db, close } = await openDb(urlFromArgs(process.argv));
    try {
      const r = await embedReport(db);
      for (const l of r.lines) console.log(l);
      if (!r.ok) process.exitCode = 1;
    } finally {
      await close();
    }
  });
}
