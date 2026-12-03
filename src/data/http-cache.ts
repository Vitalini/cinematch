import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { FIXTURE_CACHE_ROOT } from './cache-root.ts';

/** Recorded test answers name invented items in this range; no real Wikidata item has such an id yet. */
export const RECORDED_ID = /\bQ9000\d{5}\b/;

export class RecordedCacheError extends Error {}

/**
 * A folder of JSON responses keyed by a hash of the request, so an interrupted run resumes. Outside
 * the recorded-answers folder, an entry that names a recorded test id is refused: it came from a
 * test run, and a build on it would store test data.
 */
export interface JsonFileCache {
  get<T>(key: string): T | undefined;
  set(key: string, value: unknown): void;
}

export function jsonFileCache(dir: string | null): JsonFileCache {
  if (!dir) return { get: () => undefined, set: () => {} };
  mkdirSync(dir, { recursive: true });
  const recordedRoot = resolve(dir).startsWith(resolve(FIXTURE_CACHE_ROOT));
  const file = (key: string) => join(dir, `${createHash('sha256').update(key).digest('hex').slice(0, 24)}.json`);
  return {
    get<T>(key: string) {
      let text: string;
      try {
        text = readFileSync(file(key), 'utf8');
      } catch {
        return undefined;
      }
      const recorded = recordedRoot ? null : RECORDED_ID.exec(text);
      if (recorded) throw new RecordedCacheError(`${file(key)} holds the recorded test id ${recorded[0]}: this cache saw recorded test answers; remove the entry or use a clean cache`);
      try {
        return JSON.parse(text) as T;
      } catch {
        return undefined;
      }
    },
    set(key, value) {
      writeFileSync(file(key), JSON.stringify(value));
    },
  };
}

export const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
