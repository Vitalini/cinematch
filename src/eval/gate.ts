/**
 * The evaluation gate, run by `bash scripts/gate.sh --full` on the local catalog.
 *
 *   npm run eval:gate
 *
 * Blocking: every system's judged top-5 coverage is at least 0.9, the engine's golden
 * Precision@5 beats both baselines, the age properties P1, P3 and P4 hold, the "About you"
 * properties A1-A6 and A9-A15 hold, the typed-request properties X1-X7 hold, and no list for
 * children holds an untagged fresh-lane film. Reported only: P@5 against the 0.6 target (the labels are provisional), the age property P2, the about
 * properties A7 and A8, the cinephile requests (X8), and the optional MovieLens check.
 */
import { isMain, runCli } from '../cli.ts';
import { getEmbedder } from '../data/embed/model.ts';
import { openDb } from '../db/client.ts';
import { loadTextNames } from '../server/text-names.ts';
import { checkAboutProperties, formatAboutTable, loadAboutQueries, runAboutEval } from './about.ts';
import { checkAgeProperties, formatAgeTable, loadAgeQueries, runAgeEval } from './age.ts';
import { readArms } from './arms.ts';
import { checkUntagged, childLists } from './fresh.ts';
import { assertCoverage } from './golden.ts';
import { runMovieLens } from './movielens.ts';
import { checkTextProperties, formatTextTable, loadFrozen, runTextEval } from './text.ts';
import { openGoldenRun, runSystems, summarize, SYSTEMS } from './run.ts';

export const P5_TARGET = 0.6;

/** The gate verdict from one row per system; throws with the reason when the engine does not beat both baselines. */
export function checkEngineBeatsBaselines(rows: ReadonlyArray<{ system: string; precision5: number }>): string {
  const p = (s: string) => rows.find((r) => r.system === s)!.precision5;
  const engine = p('engine');
  const losers = rows.filter((r) => r.system !== 'engine' && r.precision5 >= engine);
  if (losers.length) throw new Error(`golden P@5 engine ${engine.toFixed(3)} does not beat ${losers.map((r) => `${r.system} ${r.precision5.toFixed(3)}`).join(', ')}`);
  return `golden P@5 engine > baselines: OK (engine ${engine.toFixed(3)}, ${rows
    .filter((r) => r.system !== 'engine')
    .map((r) => `${r.system} ${r.precision5.toFixed(3)}`)
    .join(', ')})`;
}

async function main(): Promise<void> {
  const { db, close } = await openDb();
  try {
    const { catalog, prepared, labels } = await openGoldenRun(db);
    const rankings = await runSystems(prepared, catalog);
    for (const s of SYSTEMS) assertCoverage(s, rankings[s], labels);
    console.log('coverage: OK');
    const rows = summarize(rankings, labels);
    console.log(checkEngineBeatsBaselines(rows));
    console.log(`P@5 = ${rows.find((r) => r.system === 'engine')!.precision5.toFixed(3)} (target ${P5_TARGET}, provisional)`);
    for (const set of ['relevance', 'mood'] as const) {
      const run = await openGoldenRun(db, set, catalog);
      const setRows = summarize(await runSystems(run.prepared, catalog), run.labels);
      console.log(`${set} P@5 (report only): ${setRows.map((r) => `${r.system} ${r.precision5.toFixed(3)}`).join(', ')}`);
    }
    const deps = { embedder: await getEmbedder(), names: await loadTextNames(db) };
    const age = await runAgeEval(catalog, loadAgeQueries(), deps);
    console.log(formatAgeTable(age));
    console.log(checkAgeProperties(age));
    const about = await runAboutEval(catalog, loadAboutQueries(), deps);
    console.log(formatAboutTable(about));
    console.log(checkAboutProperties(about));
    const text = await runTextEval(catalog, db, deps, loadFrozen());
    console.log(formatTextTable(text));
    console.log(checkTextProperties(text));
    const today = readArms().find((a) => a.arm === 'F')?.today;
    console.log(checkUntagged(await childLists(catalog, today), catalog.byId));
  } finally {
    await close();
  }
  await runMovieLens();
}

if (isMain(import.meta.url)) runCli(main);
