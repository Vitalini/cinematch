/**
 * The reason check: the five card lines of every mood, for an empty profile and for one with three
 * loved films. It reads the catalogue and writes nothing.
 *
 *   npm run eval:reasons -- --dir <catalogue>
 *
 * It fails when two lines of a set share a key or their first four words, when a film with tags
 * gets a line without a feel word, a loved film or a word of the request, or when a set has more
 * than one such line. It also marks the lines that use a middle word such as "steady pace"; those
 * are for a reader to judge.
 */
import { parseArgs } from 'node:util';
import { isMain, runCli } from '../cli.ts';
import { openDb } from '../db/client.ts';
import { MOODS } from '../engine/moods.ts';
import { recommend } from '../engine/recommend.ts';
import { filmViews } from '../server/films.ts';
import { buildProfile } from '../server/build-profile.ts';
import { filmVectors } from '../server/profile.ts';
import { cardLines, isWeakKey, opening, type CardLine, type CardPick } from '../server/reason-line.ts';
import { askedLevels } from '../server/reason-templates.ts';
import { loadEvalCatalog } from './run.ts';

/** The loved films of the rated profile: Arrival, Paddington 2 and Memento. */
const LOVED = ['Q20382729', 'Q27590871', 'Q190525'];

/** What is wrong with the lines of one page. */
export function reasonFaults(page: readonly CardPick[], lines: readonly CardLine[]): string[] {
  const repeated = (values: readonly string[]) => [...new Set(values.filter((v, i) => values.indexOf(v) !== i))];
  const weak = lines.flatMap((l, i) => (isWeakKey(l.key) ? [page[i]!] : []));
  return [
    ...repeated(lines.map((l) => l.key)).map((k) => `repeated key ${k}`),
    ...repeated(lines.map((l) => opening(l.why))).map((o) => `repeated opening "${o}"`),
    ...weak.filter((p) => p.film.look).map((p) => `weak line on the tagged film ${p.film.title}`),
    ...(weak.length > 1 ? [`${weak.length} weak lines`] : []),
  ];
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { dir: { type: 'string' } } });
  if (!values.dir) throw new Error('usage: reasons --dir <catalogue>');
  const { db, close } = await openDb(`pglite:${values.dir}`);
  try {
    const { source, catalogVersion } = await loadEvalCatalog(db);
    const profiles = {
      'no ratings': buildProfile([], new Map()),
      'three loved films': buildProfile(LOVED.map((filmId) => ({ filmId, kind: 'love', rating: null })), await filmVectors(db, LOVED)),
    };
    const loved = new Map((await filmViews(db, LOVED)).map((f) => [f.id, f.title]));
    const total = { sets: 0, faults: 0, weak: 0, middle: 0 };
    for (const [name, profile] of Object.entries(profiles)) {
      console.log(`\n${name}`);
      for (const mood of MOODS) {
        const request = { moodId: mood.id };
        const { items } = await recommend({ request, profile, catalogVersion }, { source });
        const films = new Map((await filmViews(db, items.map((i) => i.filmId))).map((f) => [f.id, f]));
        const page = items.flatMap((i) => (films.has(i.filmId) ? [{ film: films.get(i.filmId)!, facts: i.reasons }] : []));
        const lines = cardLines(page, { title: (id) => loved.get(id) ?? id, modifiers: [], asked: askedLevels(request) });
        const faults = reasonFaults(page, lines);
        console.log(`${mood.label}${faults.length ? `: FAIL (${faults.join('; ')})` : ''}`);
        lines.forEach((l, i) => {
          const marks = [...(isWeakKey(l.key) ? ['weak'] : []), ...(l.key.includes('-mid') ? ['middle word'] : [])];
          console.log(`  ${l.why}  [${page[i]!.film.title}]${marks.length ? ` (${marks.join(', ')})` : ''}`);
        });
        total.sets++;
        total.faults += faults.length;
        total.weak += lines.filter((l) => isWeakKey(l.key)).length;
        total.middle += lines.filter((l) => l.key.includes('-mid')).length;
      }
    }
    console.log(`\n${total.sets} sets: ${total.faults} faults, ${total.weak} weak lines, ${total.middle} lines with a middle word`);
    console.log(total.faults ? 'FAIL' : 'OK');
    process.exitCode = total.faults ? 1 : 0;
  } finally {
    await close();
  }
}

if (isMain(import.meta.url)) runCli(main);
