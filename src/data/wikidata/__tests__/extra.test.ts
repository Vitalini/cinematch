import { asc, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDb, type DbHandle } from '../../../db/client.ts';
import { film } from '../../../db/schema.ts';
import { readStep } from '../../setup-state.ts';
import type { Row, WikidataClient } from '../client.ts';
import { addFilms, buildList, LIST_RULE } from '../extra.ts';
import { WD } from '../queries.ts';
import { answer } from './fixtures/one-title-network.ts';

const DIE_HARD = 'Q105598';
const STAR_WARS = 'Q17738';
const LOTR = 'Q127367';
const ARRIVAL = 'Q20382729';

/** Pool fields of the recorded films (the core, relation, award and review answers are recorded). */
const ENTRIES: Row[] = [
  { film: DIE_HARD, sl: '78', title: 'Die Hard', dur: '131' },
  { film: STAR_WARS, sl: '95', title: 'Star Wars (film)', dur: '121' },
  { film: LOTR, sl: '97', title: 'The Lord of the Rings: The Fellowship of the Ring', dur: '178' },
  { film: ARRIVAL, sl: '66', title: 'Arrival (film)', dur: '116' },
];
const has = (q: string, id: string) => q.includes(`wd:${id} `) || q.includes(`wd:${id} }`);

/** Answers from the recorded responses; `failOnce` makes the first entry query naming that id fail, like a stopped run. */
function client(failOnce?: string): WikidataClient & { queries: string[] } {
  const queries: string[] = [];
  let failed = false;
  return {
    queries,
    stats: { requests: 0, cacheHits: 0, rateLimited: 0 },
    async query(q) {
      queries.push(q);
      if (q.includes('wikibase:sitelinks ?sl') && q.includes('VALUES ?film')) {
        if (failOnce && !failed && has(q, failOnce)) {
          failed = true;
          throw new Error('connection reset');
        }
        return ENTRIES.filter((r) => has(q, r.film!));
      }
      return answer(q);
    },
  };
}

const now = () => new Date('2026-12-03T00:00:00Z');
let h: DbHandle;
beforeEach(async () => {
  h = await openDb('memory:');
});
afterEach(async () => {
  await h.close();
});

describe('the id list', () => {
  const row = (film: string, sl: number, dur: number, cls: string = WD.animatedFilm): Row => ({ film, cls, sl: String(sl), title: film, dur: String(dur) });

  it('keeps 20 sitelinks and 60 minutes, drops 19 sitelinks and 59 minutes, one entry per item, by QID', () => {
    const rows = [
      row('Q300', 20, 60),
      row('Q20', 19, 90),
      row('Q100', 40, 59),
      row('Q9', 25, 300),
      row('Q9', 25, 301, WD.animeFilm),
      row('Q1000', 30, 301),
    ];
    expect(buildList(rows, LIST_RULE)).toEqual([
      { id: 'Q9', sitelinks: 25, class: 'anime' },
      { id: 'Q300', sitelinks: 20, class: 'animated' },
    ]);
  });
});

describe('adding films by id', () => {
  const ids = [STAR_WARS, DIE_HARD, LOTR, ARRIVAL];
  const rows = async () => Object.fromEntries((await h.db.select().from(film).orderBy(asc(film.id))).map((r) => [r.id, r]));

  it('writes the new films in chunks, resumes a stopped run at the next chunk and never rewrites a stored film', async () => {
    await addFilms(h.db, [DIE_HARD], { pipeline: 'facts', wikidata: client(), now });
    const dieHard = (await h.db.select().from(film).where(eq(film.id, DIE_HARD)))[0];
    expect(dieHard).toMatchObject({ title: 'Die Hard', runtimeMin: 131, countryCodes: ['US'], languageCodes: ['de', 'en'], catalogVersion: 'wd-2026-12-03' });

    // The second chunk fails: the first is kept with its cursor.
    const first = client(LOTR);
    await expect(addFilms(h.db, ids, { pipeline: 'facts', wikidata: first, chunk: 2, now })).rejects.toThrow('connection reset');
    expect(Object.keys(await rows())).toEqual([DIE_HARD, STAR_WARS]);
    expect(first.queries.some((q) => has(q, DIE_HARD))).toBe(false);
    expect(await readStep(h.db, 'extra')).toMatchObject({ status: 'running', cursor: { done: 2 } });
    const starWars = (await rows())[STAR_WARS];

    // The rerun starts at the second chunk: chunk 1 is not asked for again.
    const second = client();
    const r = await addFilms(h.db, ids, { pipeline: 'facts', wikidata: second, chunk: 2, now });
    expect(r).toMatchObject({ added: 2, present: 0, resumedAt: 2, chunks: 1, noArticle: [] });
    expect(r.noEnglishLabel).toEqual([{ id: LOTR, title: 'The Lord of the Rings: The Fellowship of the Ring' }]);
    expect(second.queries.some((q) => has(q, STAR_WARS) || has(q, DIE_HARD))).toBe(false);
    const after = await rows();
    expect(Object.keys(after)).toEqual([DIE_HARD, LOTR, STAR_WARS, ARRIVAL]);
    expect(after[DIE_HARD]).toEqual(dieHard);
    expect(after[STAR_WARS]).toEqual(starWars);
    expect(after[ARRIVAL]).toMatchObject({ title: 'Arrival', year: 2016, runtimeMin: 116, sitelinks: 66 });
    expect(await readStep(h.db, 'extra')).toMatchObject({ status: 'done', cursor: { done: 4 } });

    // A run after a finished one finds every film stored: nothing is written and nothing is asked.
    const third = client();
    expect(await addFilms(h.db, ids, { pipeline: 'facts', wikidata: third, chunk: 2, now })).toMatchObject({ added: 0, present: 4, resumedAt: 0 });
    expect(third.queries).toEqual([]);
    expect(await rows()).toEqual(after);
  }, 60_000);

  it('skips an id without an English article', async () => {
    const r = await addFilms(h.db, [ARRIVAL, 'Q900000009'], { pipeline: 'facts', wikidata: client(), now });
    expect(r).toMatchObject({ added: 1, noArticle: ['Q900000009'], noEnglishLabel: [] });
  }, 60_000);
});
