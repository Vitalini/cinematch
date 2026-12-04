/**
 * Delivery of a batch in parts, for a run folder whose `plan.json` has `"delivery": "parts"`: `tags:next`
 * prints the batch number and its number of parts, `tags:part` prints one part and journals the read, and
 * `tags:save` refuses a batch until its session has read every part.
 *
 * The output of one command reaches the tagger only up to a limit, so no part is longer than `PART_CHARS`.
 * A part holds whole film lines, as `tags:next` prints them in a run without parts, in batch order. A film
 * line longer than a part is printed alone, split at spaces over consecutive parts: each piece is marked,
 * and the pieces join with one space. The last line of every part is `END PART k of K`, so a cut is visible.
 */
import type { Run, TagInput } from './export.ts';
import type { JournalLine } from './next.ts';

export const PART_CHARS = 14_000;
/** Room in a part for its marker lines and its END line. */
const MARKER_ROOM = 200;

/** A film's input as the tagger reads it: one JSON line. */
export const filmLine = (f: TagInput) => JSON.stringify({ id: f.id, title: f.title, year: f.year, runtime: f.runtime, directors: f.directors, genres: f.genres, text: f.text });

/** Splits a line at spaces into pieces of at most `max` characters; the pieces join with one space. */
function split(id: string, line: string, max: number): string[] {
  const out: string[] = [];
  let rest = line;
  while (rest.length > max) {
    const cut = rest.lastIndexOf(' ', max);
    if (cut <= 0) throw new Error(`film ${id}: no space in ${max} characters to split its line at`);
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut + 1);
  }
  return [...out, rest];
}

/** The parts of batch `n` as `tags:part` prints them, each ending in a newline. */
export function batchParts(run: Run, n: number): string[] {
  const room = PART_CHARS - MARKER_ROOM;
  const bodies: Array<{ lines: string[]; from?: string; on?: string }> = [];
  let lines: string[] = [];
  let size = 0;
  const close = () => {
    if (lines.length > 0) bodies.push({ lines });
    lines = [];
    size = 0;
  };
  for (const id of run.plan.batches[n - 1]!.ids) {
    const line = filmLine(run.films.get(id)!);
    if (line.length + 1 > room) {
      close();
      const pieces = split(id, line, room - 1);
      pieces.forEach((piece, k) => bodies.push({ lines: [piece], from: k > 0 ? id : undefined, on: k < pieces.length - 1 ? id : undefined }));
      continue;
    }
    if (size + line.length + 1 > room) close();
    lines.push(line);
    size += line.length + 1;
  }
  close();
  return bodies.map(
    (b, k) =>
      [
        ...(b.from ? [`CONTINUED: the line of film ${b.from} from part ${k} goes on here, after one space`] : []),
        ...b.lines,
        ...(b.on ? [`TO BE CONTINUED: the line of film ${b.on} goes on in part ${k + 2}`] : []),
        `END PART ${k + 1} of ${bodies.length}`,
      ].join('\n') + '\n',
  );
}

/** The parts of batch `n` (of `of`) that `session` has no read line for in `journal`. */
export function unreadParts(journal: readonly JournalLine[], n: number, session: string, of: number): number[] {
  const read = new Set(journal.filter((l) => l.event === 'read' && l.batch === n && l.session === session && l.of === of).map((l) => l.part));
  return Array.from({ length: of }, (_, k) => k + 1).filter((k) => !read.has(k));
}
