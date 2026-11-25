import { isMain, runCli } from '../../cli.ts';
import { openDb, urlFromArgs } from '../../db/client.ts';
import { pruneSeasonItems } from './series.ts';

/** Removes season items from a stored series catalog: `npm run series:prune [-- --dir <pglite folder>]`, else DATABASE_URL. */
if (isMain(import.meta.url)) {
  runCli(async () => {
    const { db, close } = await openDb(urlFromArgs(process.argv));
    try {
      const ids = await pruneSeasonItems(db);
      console.log(`season items removed: ${ids.length}${ids.length ? ` (${ids.join(', ')})` : ''}`);
    } finally {
      await close();
    }
  });
}
