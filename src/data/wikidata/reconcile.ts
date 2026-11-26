import { sql } from 'drizzle-orm';
import { isMain, runCli } from '../../cli.ts';
import { openDb, urlFromArgs, type Db } from '../../db/client.ts';
import { readStep } from '../setup-state.ts';
import { MAX_RUNTIME, MIN_RUNTIME, STEP } from './ingest.ts';

export const MIN_FULL_CATALOG = 8000;

export interface ReconcileLine {
  label: string;
  ok: boolean;
  detail: string;
}

/**
 * Checks the stored catalog. The film-count floor is 8,000, or the ingest target when a
 * smaller sample was requested.
 */
export async function reconcile(db: Db): Promise<ReconcileLine[]> {
  const step = await readStep(db, STEP);
  const target = Number((step?.counts as Record<string, unknown> | null)?.target ?? MIN_FULL_CATALOG);
  const floor = Math.min(MIN_FULL_CATALOG, target);

  const res = await db.execute<Record<string, number>>(sql`
    select
      count(*)::int as films,
      count(*) filter (where runtime_min between ${MIN_RUNTIME} and ${MAX_RUNTIME})::int as runtime,
      count(*) filter (where cardinality(genre_buckets) > 0)::int as genres,
      count(*) filter (where title <> '' and year is not null)::int as title_year,
      count(*) filter (where primary_genre is not null)::int as primary_genre
    from film`);
  const c = res.rows[0]!;
  const pct = (n: number) => (c.films! > 0 ? (100 * n) / c.films! : 0);
  const show = (n: number) => `${Math.floor(pct(n) * 10) / 10}%`;

  return [
    { label: `films >= ${floor}`, ok: c.films! >= floor, detail: String(c.films) },
    { label: 'runtime present', ok: c.runtime === c.films && c.films! > 0, detail: show(c.runtime!) },
    { label: 'title and year present', ok: c.title_year === c.films && c.films! > 0, detail: show(c.title_year!) },
    { label: 'genre_buckets present >= 95%', ok: pct(c.genres!) >= 95, detail: show(c.genres!) },
    { label: 'ingest step done', ok: step?.status === 'done', detail: step?.status ?? 'missing' },
  ];
}

if (isMain(import.meta.url)) {
  runCli(async () => {
    const { db, close } = await openDb(urlFromArgs(process.argv));
    try {
      const lines = await reconcile(db);
      for (const l of lines) console.log(`${l.label}: ${l.ok ? 'OK' : 'FAIL'} (${l.detail})`);
      if (lines.some((l) => !l.ok)) process.exitCode = 1;
    } finally {
      await close();
    }
  });
}
