/**
 * `npm run tags:assemble -- [--run data/plan-b/tagging] [--out catalog/film-tags.jsonl]`
 *
 * Builds the tag file from the accepted batches: each film's first accepted tagging by batch number
 * (an anchor's first occurrence), sorted by numeric id. It refuses to write while any film of the run
 * (every catalogue film and every fixture film) has no accepted row.
 */
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isMain, runCli } from '../../../cli.ts';
import { readFixture } from '../../../db/load-fixture.ts';
import { byQid } from '../../wikidata/queries.ts';
import { TAG_FILE, type TagRow } from '../tagfile.ts';
import { DEFAULT_RUN, readRun, type Run } from './export.ts';
import { acceptedRows } from './save.ts';

/** Each film's first accepted tagging, by batch number. */
export function firstRows(run: Run): Map<string, TagRow> {
  const first = new Map<string, TagRow>();
  for (const { n } of run.plan.batches) for (const r of acceptedRows(run.dir, n) ?? []) if (!first.has(r.id)) first.set(r.id, r);
  return first;
}

export function assembleRun(dir: string, fixtureIds: readonly string[] = readFixture().map((f) => f.id)): { text: string; rows: number } {
  const run = readRun(dir);
  const first = firstRows(run);
  const missing = [...new Set([...run.films.keys(), ...fixtureIds])].filter((id) => !first.has(id)).sort(byQid);
  if (missing.length > 0) throw new Error(`tags:assemble: ${missing.length} films have no accepted row (${missing.slice(0, 10).join(' ')}${missing.length > 10 ? ' ...' : ''}); nothing written`);
  const rows = [...first.values()].sort((a, b) => byQid(a.id, b.id));
  return { text: rows.map((r) => JSON.stringify(r)).join('\n') + '\n', rows: rows.length };
}

async function main() {
  const { values } = parseArgs({ options: { run: { type: 'string', default: DEFAULT_RUN }, out: { type: 'string', default: TAG_FILE } } });
  const r = assembleRun(values.run);
  writeFileSync(values.out, r.text);
  console.log(`tags:assemble: ${r.rows} rows in ${values.out}`);
}

if (isMain(import.meta.url)) runCli(main);
