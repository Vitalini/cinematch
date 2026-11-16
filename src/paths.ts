import { resolve } from 'node:path';

/**
 * The repository root. Scripts and tests know their own folder; inside the Next.js server
 * bundle `import.meta.dirname` is not set, and the server always runs from the root.
 */
export const ROOT = import.meta.dirname ? resolve(import.meta.dirname, '..') : process.cwd();

export const fromRoot = (...parts: string[]) => resolve(ROOT, ...parts);
