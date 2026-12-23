import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { liveServer, removeServerMarker, writeServerMarker } from '../server-marker.ts';

let root: string;
let dir: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'cm-marker-'));
  dir = join(root, 'pglite');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('the server marker', () => {
  it('names this process until it removes the marker', () => {
    writeServerMarker(dir, 4321);
    expect(liveServer(dir)).toMatchObject({ pid: process.pid, port: 4321 });
    removeServerMarker(dir);
    expect(liveServer(dir)).toBeNull();
  });

  it('a server that ends leaves the marker of the next one', () => {
    writeServerMarker(dir, 4321);
    const file = liveServer(dir)!.file;
    // The parent runs for the whole test, so it stands for the next server.
    writeFileSync(file, JSON.stringify({ pid: process.ppid, port: 4322 }));
    removeServerMarker(dir);
    expect(existsSync(file)).toBe(true);
    expect(liveServer(dir)).toMatchObject({ pid: process.ppid, port: 4322 });
  });
});
