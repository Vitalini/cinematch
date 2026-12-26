import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import type { Runtime } from '../runtime.ts';
import { watchDays, watchOn } from '../watch.ts';
import { currentJob, type JobView } from './jobs.ts';

export interface Overview {
  counts: { films: number; series: number; profiles: number; marks: number };
  catalogVersion: string;
  model: string;
  /** Percent of films (or series) with each field, one decimal. */
  coverage: {
    films: { plot: number; vector: number; axes: number; runtime: number; cast: number };
    series: { episodes: number; seasons: number; episodeRuntime: number };
  };
  admin: { hidden: number; edited: number; added: number };
  /** Bytes under the PGlite folder; null for memory and Postgres. */
  dataBytes: number | null;
  lastJob: JobView | null;
  /** The days of the data on where to watch; absent while that layer is off. */
  watch?: Awaited<ReturnType<typeof watchDays>>;
}

const pct = (n: number, of: number) => (of === 0 ? 0 : Math.round((1000 * n) / of) / 10);

let sizeCache: { dir: string; at: number; bytes: number } | null = null;

/** The sum of file sizes under a folder, cached for 60 s. */
export function folderBytes(dir: string, now = Date.now()): number {
  if (sizeCache && sizeCache.dir === dir && now - sizeCache.at < 60_000) return sizeCache.bytes;
  let bytes = 0;
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) bytes += statSync(p).size;
    }
  };
  walk(dir);
  sizeCache = { dir, at: now, bytes };
  return bytes;
}

export async function overview(rt: Runtime): Promise<Overview> {
  const res = await rt.db.execute<Record<string, number>>(sql`select
    (select count(*)::int from film) as films,
    (select count(*)::int from tv_series) as series,
    (select count(*)::int from profile) as profiles,
    (select count(*)::int from (select distinct profile_id, film_id from reaction) r) + (select count(*)::int from tv_series_watch) as marks,
    (select count(*)::int from film_text where text_quality = 'full') as plot,
    (select count(*)::int from film_embedding) as vector,
    (select count(*)::int from film_mood) as axes,
    (select count(*)::int from film where runtime_min is not null) as runtime,
    (select count(*)::int from film where cardinality(cast_qids) > 0) as cast_n,
    (select count(*)::int from tv_series where episodes is not null) as episodes,
    (select count(*)::int from tv_series where seasons is not null) as seasons,
    (select count(*)::int from tv_series where episode_runtime_min is not null) as episode_runtime,
    (select count(*)::int from title_override where hidden) as hidden,
    (select count(*)::int from title_override where title is not null or year is not null or runtime_min is not null or genre_buckets is not null
      or tone is not null or pace is not null or intensity is not null or complexity is not null) as edited,
    (select count(*)::int from admin_title) as added`);
  const r = res.rows[0]!;
  const dir = rt.handle?.dataDir ?? null;
  return {
    counts: { films: r.films!, series: r.series!, profiles: r.profiles!, marks: r.marks! },
    catalogVersion: rt.catalogVersion,
    model: rt.modelState(),
    coverage: {
      films: { plot: pct(r.plot!, r.films!), vector: pct(r.vector!, r.films!), axes: pct(r.axes!, r.films!), runtime: pct(r.runtime!, r.films!), cast: pct(r.cast_n!, r.films!) },
      series: { episodes: pct(r.episodes!, r.series!), seasons: pct(r.seasons!, r.series!), episodeRuntime: pct(r.episode_runtime!, r.series!) },
    },
    admin: { hidden: r.hidden!, edited: r.edited!, added: r.added! },
    dataBytes: dir ? folderBytes(dir) : null,
    lastJob: currentJob(),
    ...(watchOn() && { watch: await watchDays(rt.db) }),
  };
}
