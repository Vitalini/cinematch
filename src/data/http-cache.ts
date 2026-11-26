import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** A folder of JSON responses keyed by a hash of the request, so an interrupted run resumes. */
export interface JsonFileCache {
  get<T>(key: string): T | undefined;
  set(key: string, value: unknown): void;
}

export function jsonFileCache(dir: string | null): JsonFileCache {
  if (!dir) return { get: () => undefined, set: () => {} };
  mkdirSync(dir, { recursive: true });
  const file = (key: string) => join(dir, `${createHash('sha256').update(key).digest('hex').slice(0, 24)}.json`);
  return {
    get<T>(key: string) {
      try {
        return JSON.parse(readFileSync(file(key), 'utf8')) as T;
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
