import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

/**
 * A PGlite folder takes one process at a time. The server writes a marker beside the folder it
 * holds (`<folder>.server.json`), so a command finds the server and works through it.
 */
const markerSchema = z.object({ pid: z.number().int().positive(), port: z.number().int().positive() });
export type ServerMarker = z.infer<typeof markerSchema> & { file: string };

const markerFile = (dataDir: string) => `${existsSync(dataDir) ? realpathSync(dataDir) : resolve(dataDir)}.server.json`;

export function writeServerMarker(dataDir: string, port: number): void {
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(markerFile(dataDir), `${JSON.stringify({ pid: process.pid, port })}\n`);
}


function readMarker(file: string): z.infer<typeof markerSchema> | null {
  if (!existsSync(file)) return null;
  try {
    return markerSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    return null;
  }
}

/** Removes this process's marker. After a restart the file can already name the next server, and that one stays. */
export function removeServerMarker(dataDir: string): void {
  const file = markerFile(dataDir);
  if (readMarker(file)?.pid === process.pid) rmSync(file, { force: true });
}

function isAlive(pid: number): boolean {
  try {
    // Signal 0 only checks that the process exists.
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** The running server that holds the folder; null without a marker or when its process has ended. */
export function liveServer(dataDir: string): ServerMarker | null {
  const file = markerFile(dataDir);
  const marker = readMarker(file);
  return marker && isAlive(marker.pid) ? { ...marker, file } : null;
}
