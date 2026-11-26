import { getTableName, is, sql } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { isMain, runCli } from '../cli.ts';
import { openDb, urlFromArgs, type Db } from './client.ts';
import * as schema from './schema.ts';

const TABLES = Object.values(schema).filter((v) => is(v, PgTable)) as PgTable[];

/** Row count per table, in schema order. */
export async function countRows(db: Db): Promise<Array<[string, number]>> {
  const out: Array<[string, number]> = [];
  for (const table of TABLES) {
    const name = getTableName(table);
    const res = await db.execute<{ n: number }>(sql`select count(*)::int as n from ${sql.identifier(name)}`);
    out.push([name, Number(res.rows[0]?.n ?? 0)]);
  }
  return out;
}

if (isMain(import.meta.url)) {
  runCli(async () => {
    const { db, close } = await openDb(urlFromArgs(process.argv));
    try {
      for (const [name, n] of await countRows(db)) console.log(`${name} ${n}`);
    } finally {
      await close();
    }
  });
}
