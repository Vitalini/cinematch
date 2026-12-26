import { asc, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDb, type DbHandle } from '../../../db/client.ts';
import { film } from '../../../db/schema.ts';
import { countryCode } from '../../releases/places.ts';
import { readStep } from '../../setup-state.ts';
import type { Row, WikidataClient } from '../client.ts';
import { addFilms } from '../extra.ts';
import { ingest } from '../ingest.ts';
import { fetchTitle } from '../one-title.ts';
import { codesOf, countryName, LANGUAGES, parseOrigins, PLACES, REGIONS } from '../origin-table.ts';
import { originReady, storeOrigins } from '../origin.ts';
import { originQuery } from '../queries.ts';
import { refreshFacts } from '../refresh.ts';
import { answer, FILM } from './fixtures/one-title-network.ts';

const country = (id: string, value: string): Row => ({ film: id, kind: 'country', value });
const language = (id: string, value: string): Row => ({ film: id, kind: 'language', value });
const FRANCE = 'Q142';
/** Star Wars has the one property that Die Hard misses; the setup refuses an answer without it. */
const POOL: Row[] = [{ film: FILM, sl: '78', title: 'Die Hard', dur: '131' }, { film: 'Q17738', sl: '95', title: 'Star Wars (film)', dur: '121' }];
const ENGLISH = 'Q1860';
const FRENCH = 'Q150';

/** Answers the origin query from `rows`; `failAt` makes that request (1-based) fail. */
function client(rows: Row[], failAt?: number): WikidataClient & { asked: string[][] } {
  const asked: string[][] = [];
  return {
    asked,
    stats: { requests: 0, cacheHits: 0, rateLimited: 0 },
    async query(q) {
      const ids = [...q.matchAll(/wd:(Q\d+)/g)].map((m) => m[1]!);
      asked.push(ids);
      if (asked.length === failAt) throw new Error('network down');
      return rows.filter((r) => ids.includes(r.film!));
    },
  };
}

let h: DbHandle;
beforeEach(async () => {
  h = await openDb('memory:');
}, 60_000);
afterEach(async () => {
  await h.close();
});
const stored = async () => (await h.db.select({ id: film.id, c: film.countryCodes, l: film.languageCodes }).from(film).orderBy(asc(film.id))).map((r) => [r.id, r.c, r.l]);

describe('the table of places and languages', () => {
  it('gives every item and every code to one row', () => {
    for (const rows of [PLACES, LANGUAGES]) {
      const qids = rows.flatMap((r) => r.qids);
      expect(new Set(qids).size).toBe(qids.length);
      expect(new Set(rows.map((r) => r.code)).size).toBe(rows.length);
    }
    const codes = new Set(PLACES.map((p) => p.code));
    expect(PLACES.flatMap((p) => p.also ?? []).concat(Object.values(REGIONS).flat()).filter((c) => !codes.has(c))).toEqual([]);
  });

  it('names every present country as the release lists read it, and the former states itself', () => {
    expect(PLACES.filter((p) => !p.name && countryCode(countryName(p.code)) !== p.code)).toEqual([]);
    expect(['SU', 'DD', 'CS', 'YU'].map(countryName)).toEqual(['Soviet Union', 'East Germany', 'Czechoslovakia', 'Yugoslavia']);
  });

  it('reads the former states with the words that cover them', () => {
    const adjective = (word: string) => codesOf(PLACES.filter((p) => p.adjectives.includes(word)));
    expect(adjective('Russian')).toEqual(['RU', 'SU']);
    expect(adjective('Soviet')).toEqual(['SU']);
    expect(adjective('German')).toEqual(['DD', 'DE']);
    expect(adjective('Czech')).toEqual(['CS', 'CZ']);
    expect(adjective('Congolese')).toEqual(['CD', 'CG']);
    expect(codesOf(LANGUAGES.filter((l) => l.names.includes('Chinese')))).toEqual(['cmn', 'yue', 'zh']);
  });
});

describe('the origin rows', () => {
  it('asks for every statement that is not deprecated', () => {
    const q = originQuery(['Q1']);
    expect(q).toContain('p:P495');
    expect(q).toContain('p:P364');
    expect(q).not.toMatch(/wdt:/);
    expect(q).toContain('wikibase:DeprecatedRank');
  });

  it('keeps three countries, a former state, a value without a code, and drops an unknown value', () => {
    const rows = [country('Q1', FRANCE), country('Q1', 'Q30'), country('Q1', 'Q145'), country('Q2', 'Q713750'), country('Q2', 'Q15180'), language('Q2', 'Q56437'), language('Q3', 'http://www.wikidata.org/.well-known/genid/51aa')];
    expect(Object.fromEntries(parseOrigins(rows, ['Q1', 'Q2', 'Q3']))).toEqual({
      Q1: { countryCodes: ['FR', 'GB', 'US'], languageCodes: [] },
      Q2: { countryCodes: ['DE', 'SU'], languageCodes: ['Q56437'] },
      Q3: { countryCodes: [], languageCodes: [] },
    });
  });
});

describe('the origin step', () => {
  it('fills the films without an answer, an empty list when the source has none, and a stopped run goes on', async () => {
    await h.db.insert(film).values([{ id: 'Q1', title: 'One' }, { id: 'Q2', title: 'Two' }, { id: 'Q3', title: 'Three' }]);
    const rows = [country('Q1', FRANCE), language('Q1', FRENCH), country('Q3', 'Q999999')];
    await expect(storeOrigins(h.db, client(rows, 2), { chunk: 2 })).rejects.toThrow('network down');
    expect(await stored()).toEqual([['Q1', ['FR'], ['fr']], ['Q2', [], []], ['Q3', null, null]]);
    expect(await originReady(h.db)).toBe(false);

    const resumed = client(rows);
    // A value without a code is stored and counts as no mapped country.
    expect(await storeOrigins(h.db, resumed, { chunk: 2 })).toEqual({ films: 3, not_asked: 0, with_country: 1, with_language: 1, no_country: 1, no_language: 2, asked: 1 });
    expect(resumed.asked).toEqual([['Q3']]);
    expect((await stored())[2]).toEqual(['Q3', ['Q999999'], []]);
    expect(await originReady(h.db)).toBe(true);
    expect((await readStep(h.db, 'origin'))?.counts).toMatchObject({ films: 3, asked: 1 });

    const again = client(rows);
    await storeOrigins(h.db, again);
    expect(again.asked).toEqual([]);
  });
});

/** Row d1 of the registered scenarios: a second original language is never lost, whichever comes first. */
describe.each([
  ['English first', [language(FILM, ENGLISH), language(FILM, FRENCH)]],
  ['French first', [language(FILM, FRENCH), language(FILM, ENGLISH)]],
])('a film with two original languages, %s', (_, languages) => {
  const origins = [...languages, country(FILM, 'Q30'), country(FILM, FRANCE)];
  const both = { countryCodes: ['FR', 'US'], languageCodes: ['en', 'fr'] };
  const wikidata: WikidataClient = {
    stats: { requests: 0, cacheHits: 0, rateLimited: 0 },
    async query(q) {
      if (q.includes('p:P495')) return origins.filter((r) => q.includes(`wd:${r.film} `));
      if (q.includes('wikibase:sitelinks ?sl') && !q.includes('VALUES ?film')) return POOL;
      return answer(q);
    },
  };
  const now = new Date('2026-12-25T00:00:00Z');
  const row = async () => (await h.db.select({ countryCodes: film.countryCodes, languageCodes: film.languageCodes }).from(film).where(eq(film.id, FILM)))[0];

  it('keeps both in the step, the setup, an added film, a refresh of facts and a film fetched for Admin', async () => {
    await h.db.insert(film).values({ id: FILM, title: 'Die Hard', runtimeMin: 131 });
    await storeOrigins(h.db, wikidata);
    expect(await row()).toEqual(both);

    // The refresh overwrites what is stored.
    await h.db.update(film).set({ countryCodes: ['DE'], languageCodes: null }).where(eq(film.id, FILM));
    await refreshFacts(h.db, wikidata, { ids: [FILM] });
    expect(await row()).toEqual(both);

    const forget = () => h.db.delete(film).where(eq(film.id, FILM));
    await forget();
    await addFilms(h.db, [FILM], { pipeline: 'facts', wikidata });
    expect(await row()).toEqual(both);

    await forget();
    await ingest(h.db, wikidata, { target: 2 });
    expect(await row()).toEqual(both);

    expect((await fetchTitle(wikidata, wikidata, FILM, now)).film).toMatchObject(both);
  }, 60_000);
});
