import { isMain, runCli } from '../../cli.ts';
import { openDb, urlFromArgs, type Db } from '../../db/client.ts';
import { tmdbDisplay } from '../../db/schema.ts';

/** Deletes every stored TMDB row, as the TMDB terms require when API use ends. Needs no token. */
export async function purgeTmdb(db: Db): Promise<number> {
  return (await db.delete(tmdbDisplay).returning({ id: tmdbDisplay.filmId })).length;
}

if (isMain(import.meta.url)) {
  runCli(async () => {
    const { db, close } = await openDb(urlFromArgs(process.argv));
    try {
      console.log(`tmdb: ${await purgeTmdb(db)} rows deleted`);
    } finally {
      await close();
    }
  });
}
