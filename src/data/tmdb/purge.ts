import { parseArgs } from 'node:util';
import { isMain, runCli } from '../../cli.ts';
import { DEFAULT_DATABASE_URL, openDb, type Db } from '../../db/client.ts';
import { tmdbDisplay, tmdbWatch } from '../../db/schema.ts';
import { filmImageStore, type ImageStore } from '../../server/film-images/store.ts';
import { runOnLiveServer, type CommandIo } from '../server-job.ts';

/** Deletes every stored TMDB row and every film image file, as the TMDB terms require when API use ends. Needs no token. */
export async function purgeTmdb(db: Db, log: (line: string) => void = () => {}, store: Pick<ImageStore, 'sweep'> = filmImageStore()): Promise<number> {
  const display = await db.delete(tmdbDisplay).returning({ id: tmdbDisplay.filmId });
  const watch = await db.delete(tmdbWatch).returning({ id: tmdbWatch.filmId });
  const deleted = display.length + watch.length;
  // The rows go first: without them no request can ask for a file again.
  const files = await store.sweep(new Set());
  log(`tmdb: ${deleted} rows and ${files} image files deleted`);
  return deleted;
}

/** `npm run tmdb:purge`: works through the running server when one holds the data folder. */
export async function purgeCommand(args: string[], io: CommandIo = {}): Promise<void> {
  const { values } = parseArgs({ args, options: { dir: { type: 'string' } } });
  const url = values.dir ? `pglite:${values.dir}` : process.env.DATABASE_URL || DEFAULT_DATABASE_URL;
  if (await runOnLiveServer(url, 'tmdb-purge', {}, io)) return;
  const { db, close } = await openDb(url);
  try {
    await purgeTmdb(db, io.log ?? console.log);
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(() => purgeCommand(process.argv.slice(2)));
