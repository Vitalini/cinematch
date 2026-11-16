/**
 * Golden-set labelling.
 *
 *   npm run golden:label -- --auto-pool      # writes data/golden/pool.jsonl: unlabelled films from the
 *                                            # pooled top 10 of every system, shuffled, systems hidden
 *   npm run golden:label -- --apply <file>   # merges {query_id, film_id, label} lines into labels.jsonl
 *
 * Every merged label is provisional until the owner reviews it.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { isMain, runCli } from '../cli.ts';
import { openDb } from '../db/client.ts';
import { GOLDEN_DIR, LABELS_FILE, labelSchema, loadGolden, parseJsonl, type GoldenLabel } from './golden.ts';
import { seededRandom } from './metrics.ts';
import { openGoldenRun, runSystems, SYSTEMS } from './run.ts';

export const POOL_FILE = resolve(import.meta.dirname, '..', '..', 'data', 'golden', 'pool.jsonl');

/** Fisher-Yates with a seeded generator. */
export function shuffled<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  const rand = seededRandom(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const applySchema = z.object({ query_id: z.string(), film_id: z.string().regex(/^Q\d+$/), label: z.enum(['fit', 'miss']) }).passthrough();

/** Adds new labels and replaces existing ones for the same pair; keeps the file order otherwise. */
export function mergeLabels(existing: readonly GoldenLabel[], incoming: ReadonlyArray<{ query_id: string; film_id: string; label: 'fit' | 'miss'; title?: string }>): GoldenLabel[] {
  const key = (l: { query_id: string; film_id: string }) => `${l.query_id} ${l.film_id}`;
  const merged = new Map(existing.map((l) => [key(l), l]));
  for (const l of incoming) merged.set(key(l), { query_id: l.query_id, film_id: l.film_id, ...(l.title ? { title: l.title } : {}), label: l.label, provisional: true });
  return [...merged.values()];
}

async function autoPool(): Promise<void> {
  const { db, close } = await openDb();
  try {
    const { catalog, prepared, labels } = await openGoldenRun(db);
    const rankings = await runSystems(prepared, catalog);
    const lines: string[] = [];
    for (const p of prepared) {
      const pooled = [...new Set(SYSTEMS.flatMap((s) => rankings[s].get(p.query.id) ?? []))].filter((id) => !labels.get(p.query.id)?.has(id));
      for (const id of shuffled(pooled.sort(), Number(p.query.id.slice(1)))) {
        const f = catalog.info.get(id)!;
        lines.push(JSON.stringify({ query_id: p.query.id, query: p.query.text, film_id: id, title: f.title, year: f.year, runtime: f.runtimeMin, genres: f.buckets, description: f.description, lead: f.lead }));
      }
    }
    mkdirSync(resolve(POOL_FILE, '..'), { recursive: true });
    writeFileSync(POOL_FILE, lines.join('\n') + (lines.length ? '\n' : ''));
    console.log(`pool: ${lines.length} unlabelled pairs over ${prepared.length} queries -> data/golden/pool.jsonl`);
  } finally {
    await close();
  }
}

function apply(file: string): void {
  const golden = loadGolden();
  const incoming = parseJsonl(readFileSync(file, 'utf8'), applySchema, file);
  const queryIds = new Set(golden.queries.map((q) => q.id));
  for (const l of incoming) if (!queryIds.has(l.query_id)) throw new Error(`${file}: unknown query ${l.query_id}`);
  const merged = mergeLabels(
    golden.labels,
    incoming.map((l) => ({ query_id: l.query_id, film_id: l.film_id, label: l.label, title: typeof l.title === 'string' ? l.title : undefined })),
  );
  for (const l of merged) labelSchema.parse(l);
  writeFileSync(resolve(GOLDEN_DIR, LABELS_FILE), merged.map((l) => JSON.stringify(l)).join('\n') + '\n');
  console.log(`labels: ${golden.labels.length} -> ${merged.length} (${incoming.length} applied)`);
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { 'auto-pool': { type: 'boolean', default: false }, apply: { type: 'string' } } });
  if (values['auto-pool']) return autoPool();
  if (values.apply) return apply(values.apply);
  throw new Error('usage: golden:label -- --auto-pool | --apply <file>');
}

if (isMain(import.meta.url)) runCli(main);
