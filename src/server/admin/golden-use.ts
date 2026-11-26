import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GOLDEN_DIR } from '../../eval/golden.ts';

let cached: Map<string, Set<string>> | null = null;

/**
 * The title ids each golden file names (labels, seeds, profiles), read once. A named film cannot
 * be deleted in the admin, only hidden: the scores are measured against these ids.
 */
export function goldenUse(dir = GOLDEN_DIR): Map<string, Set<string>> {
  if (cached && dir === GOLDEN_DIR) return cached;
  const out = new Map<string, Set<string>>();
  let files: string[];
  try {
    files = readdirSync(dir);
  } catch (err) {
    // An install without the evaluation folder has no golden set to protect.
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    files = [];
  }
  for (const file of files.filter((f) => f.endsWith('.jsonl'))) {
    for (const id of readFileSync(join(dir, file), 'utf8').match(/\bQ\d+\b/g) ?? []) {
      if (!out.has(id)) out.set(id, new Set());
      out.get(id)!.add(file);
    }
  }
  if (dir === GOLDEN_DIR) cached = out;
  return out;
}

/** The golden files that name a title, sorted. */
export const goldenFilesOf = (id: string): string[] => [...(goldenUse().get(id) ?? [])].sort();
