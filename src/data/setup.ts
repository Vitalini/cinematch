import { parseArgs } from 'node:util';
import { isMain, runCli } from '../cli.ts';
import { openDb, type Db } from '../db/client.ts';
import { readStep } from './setup-state.ts';
import { createWikidataClient } from './wikidata/client.ts';
import { ingest } from './wikidata/ingest.ts';

export const DEFAULT_TARGET = 12_000;
const CACHE_DIR = 'data/cache/wikidata';

interface StepContext {
  db: Db;
  target: number;
  log: (line: string) => void;
}

interface Step {
  name: string;
  run(ctx: StepContext): Promise<string>;
}

/** Setup steps in run order. */
export const STEPS: Step[] = [
  {
    name: 'ingest',
    async run({ db, target, log }) {
      const client = createWikidataClient({ cacheDir: CACHE_DIR });
      const r = await ingest(db, client, { target, log });
      return `${r.films} films (pool ${r.pool}) in ${Math.round(r.poolSeconds + r.detailSeconds)}s, ${client.stats.requests} requests, ${client.stats.cacheHits} cached`;
    },
  },
];

export function selectSteps(opts: { only?: string; from?: string }): Step[] {
  const names = STEPS.map((s) => s.name);
  for (const n of [opts.only, opts.from]) {
    if (n && !names.includes(n)) throw new Error(`Unknown step "${n}". Steps: ${names.join(', ')}`);
  }
  if (opts.only) return STEPS.filter((s) => s.name === opts.only);
  if (opts.from) return STEPS.slice(names.indexOf(opts.from));
  return STEPS;
}

async function main() {
  const { values } = parseArgs({
    options: {
      limit: { type: 'string' },
      target: { type: 'string' },
      only: { type: 'string' },
      from: { type: 'string' },
      status: { type: 'boolean', default: false },
      force: { type: 'boolean', default: false },
    },
  });
  const target = Number(values.limit ?? values.target ?? DEFAULT_TARGET);
  if (!Number.isInteger(target) || target <= 0) throw new Error('--limit and --target take a positive integer');

  const { db, close } = await openDb();
  try {
    if (values.status) {
      for (const s of STEPS) {
        const row = await readStep(db, s.name);
        console.log(`${s.name}: ${row?.status ?? 'pending'}${row?.counts ? ' ' + JSON.stringify(row.counts) : ''}`);
      }
      return;
    }
    for (const step of selectSteps(values)) {
      const prev = await readStep(db, step.name);
      const prevTarget = (prev?.counts as Record<string, unknown> | null)?.target;
      if (!values.force && prev?.status === 'done' && prevTarget === target) {
        console.log(`${step.name}: done, skipped (use --force to rerun)`);
        continue;
      }
      const started = Date.now();
      const summary = await step.run({ db, target, log: (l) => console.log(l) });
      console.log(`${step.name}: done in ${Math.round((Date.now() - started) / 1000)}s, ${summary}`);
    }
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(main);
