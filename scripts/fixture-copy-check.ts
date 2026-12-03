import { cacheDir } from '../src/data/cache-root.ts';
import { isMain, runCli } from '../src/cli.ts';
import { createWikipediaClient, TITLES_PER_REQUEST } from '../src/data/wikipedia/client.ts';
import { cleanLead } from '../src/data/wikipedia/text.ts';
import { readFixture } from '../src/db/load-fixture.ts';

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];

/** The first run of `n` consecutive words that `text` shares with `source`, else null. */
export function sharedRun(text: string, source: string, n = 8): string | null {
  const src = words(source);
  const runs = new Set<string>();
  for (let i = 0; i + n <= src.length; i++) runs.add(src.slice(i, i + n).join(' '));
  const own = words(text);
  for (let i = 0; i + n <= own.length; i++) {
    const run = own.slice(i, i + n).join(' ');
    if (runs.has(run)) return run;
  }
  return null;
}

/** Checks that no fixture synopsis copies 8 words in a row from its film's Wikipedia lead. */
if (isMain(import.meta.url)) {
  runCli(async () => {
    const films = readFixture();
    const client = createWikipediaClient({ cacheDir: cacheDir('wikipedia') });
    let checked = 0;
    let copied = 0;
    for (let i = 0; i < films.length; i += TITLES_PER_REQUEST) {
      const batch = films.slice(i, i + TITLES_PER_REQUEST);
      const leads = await client.leads(batch.map((f) => f.enwiki_title));
      batch.forEach((f, j) => {
        const lead = leads[j]!.extract;
        if (!lead) return;
        checked++;
        const run = sharedRun(f.synopsis, cleanLead(lead));
        if (run) {
          copied++;
          console.log(`${f.id} ${f.title}: copies "${run}"`);
        }
      });
    }
    console.log(`fixture synopses with no copied 8-word run: ${copied === 0 ? 'OK' : 'FAIL'} (${checked - copied}/${checked} checked against leads)`);
    if (copied > 0 || checked < films.length) process.exitCode = 1;
  });
}
