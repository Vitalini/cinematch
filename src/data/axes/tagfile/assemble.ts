/**
 * `npm run tags:assemble -- [--run data/plan-b/tagging] [--retry data/plan-b/tagging-retry] [--out catalog/film-tags.jsonl]`
 *
 * Builds the tag file from the accepted batches: each film's first accepted tagging by batch number
 * (an anchor's first occurrence), sorted by numeric id. With `--retry`, the plot-only retry's row
 * replaces the first run's row of every film the retry tagged again (every film with `known` 0 in the
 * first run). It refuses to write while any film of the run (every catalogue film and every fixture
 * film) or of the retry has no accepted row.
 */
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isMain, runCli } from '../../../cli.ts';
import { readFixture } from '../../../db/load-fixture.ts';
import { byQid } from '../../wikidata/queries.ts';
import { TAG_FILE, type TagRow } from '../tagfile.ts';
import { DEFAULT_RUN, readRetry, readRun, type Run } from './export.ts';
import { acceptedRows } from './save.ts';

/** Each film's first accepted tagging, by batch number. */
export function firstRows(run: Run): Map<string, TagRow> {
  const first = new Map<string, TagRow>();
  for (const { n } of run.plan.batches) for (const r of acceptedRows(run.dir, n) ?? []) if (!first.has(r.id)) first.set(r.id, r);
  return first;
}

/** Rows as the tag file holds them: one JSON line each, sorted by numeric id. */
export const rowsText = (rows: Iterable<TagRow>) =>
  [...rows]
    .sort((a, b) => byQid(a.id, b.id))
    .map((r) => JSON.stringify(r))
    .join('\n') + '\n';

const noRow = (ids: readonly string[], rows: ReadonlyMap<string, TagRow>) => ids.filter((id) => !rows.has(id)).sort(byQid);
export const listed = (ids: readonly (string | number)[]) => `${ids.slice(0, 10).join(' ')}${ids.length > 10 ? ' ...' : ''}`;

export function assembleRun(dir: string, fixtureIds: readonly string[] = readFixture().map((f) => f.id), retryDir?: string): { text: string; rows: number } {
  const run = readRun(dir);
  const first = firstRows(run);
  const missing = noRow([...new Set([...run.films.keys(), ...fixtureIds])], first);
  if (missing.length > 0) throw new Error(`tags:assemble: ${missing.length} films have no accepted row (${listed(missing)}); nothing written`);
  if (retryDir) {
    const retry = readRetry(retryDir);
    const again = firstRows(retry);
    const open = noRow([...retry.films.keys()], again);
    if (open.length > 0) throw new Error(`tags:assemble: ${open.length} retry films have no accepted retry row (${listed(open)}); nothing written`);
    for (const [id, r] of again) first.set(id, r);
  }
  return { text: rowsText(first.values()), rows: first.size };
}

async function main() {
  const { values } = parseArgs({ options: { run: { type: 'string', default: DEFAULT_RUN }, retry: { type: 'string' }, out: { type: 'string', default: TAG_FILE } } });
  const r = assembleRun(values.run, undefined, values.retry);
  writeFileSync(values.out, r.text);
  console.log(`tags:assemble: ${r.rows} rows in ${values.out}`);
}

if (isMain(import.meta.url)) runCli(main);
