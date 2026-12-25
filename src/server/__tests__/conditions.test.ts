import { describe, expect, it } from 'vitest';
import { EMBEDDING_DIM, type Embedder } from '../../data/embed/model.ts';
import { noConditionTexts, originAsks, parseTable } from '../../eval/usability.ts';
import { isConditionId, type Condition } from '../conditions.ts';
import { parseText } from '../parse-text.ts';
import { buildIndex } from '../search.ts';
import { textNames } from '../text-names.ts';

const embedder: Embedder = { model: 'stub', dim: EMBEDDING_DIM, embed: async (texts) => texts.map(() => new Float32Array(EMBEDDING_DIM).fill(EMBEDDING_DIM ** -0.5)) };
/** The titles that the texts of the tables name. */
const TITLES: Array<[string, string, number]> = [
  ...parseTable().flatMap(({ expect: { seed } }): Array<[string, string, number]> => (seed ? [[seed.filmId, seed.title, seed.year]] : [])),
  ['Q1', 'The Italian Job', 1969],
  ['Q2', 'An American Werewolf in London', 1981],
  ['Q3', 'The French Connection', 1971],
  ['Q4', 'The English Patient', 1996],
  ['Q5', 'A Serbian Film', 2010],
];
const names = textNames(buildIndex(TITLES.map(([id, title, year]) => ({ id, kind: 'film' as const, title, year, sitelinks: 100, embedded: true, hidden: false })), []));
const read = (text: string) => parseText(text, { embedder, names });
const itemOf = ({ id: _, ...c }: Condition) => ('names' in c ? { kind: c.kind, codes: c.codes } : c);
/** The words an answer names as not used. */
const unusedOf = (r: Awaited<ReturnType<typeof read>>) => [...(r.unused ?? []), ...(r.dropped ?? []).flatMap((d) => (d.reason === 'not_supported' ? [d.phrase] : []))];
const ids = async (text: string) => ((await read(text)).conditions ?? []).map((c) => c.id);

describe('the parse table', () => {
  it.each(parseTable().map((row) => [row.id, row.text, row] as const))('%s %s', async (_, text, { expect: want, form }) => {
    const r = await read(text);
    const got: unknown[] = (r.conditions ?? []).map(itemOf);
    if (form?.maxRuntimeMin) got.push({ kind: 'minutes', max: form.maxRuntimeMin });
    expect(got).toHaveLength(want.items.length);
    expect(got).toEqual(expect.arrayContaining(want.items));
    if (want.genres) expect([...(r.request.genres ?? [])].sort()).toEqual([...want.genres].sort());
    if (want.released) expect(r.recency).toBe('new');
    if (want.years) expect(r.request.years).toEqual(want.years);
    if (want.seed) expect(r.request.seed).toEqual({ filmId: want.seed.filmId, modifiers: want.seed.modifiers });
    if (want.pace) expect(r.request.axisTarget?.pace).toBe(0);
    const unused = unusedOf(r);
    expect(unused).toHaveLength(want.unused?.length ?? 0);
    for (const word of want.unused ?? []) expect(unused.join(', ')).toContain(word);
  });

  it.each(noConditionTexts().map((row) => [row.id, row.text, row.unused] as const))('%s %s sets no condition', async (_, text, unused) => {
    const r = await read(text);
    expect(r.conditions ?? []).toEqual([]);
    expect(unusedOf(r)).toEqual(unused);
  });
});

describe('the conditions of a text', () => {
  it.each([
    ['a Korean or Japanese thriller', ['country_in:JP-KR']],
    ['a South Korean thriller', ['country_in:KR']],
    ['a Russian drama', ['country_in:RU-SU']],
    ['a German film', ['country_in:DD-DE']],
    ['a West German film', ['country_in:DE']],
    ['something Korean', ['country_in:KR']],
    ['a thriller from the UK or Ireland', ['country_in:GB-IE']],
    ['a drama with no Hong Kong films', ['country_out:HK']],
    ['a comedy, not from Hong Kong', ['country_out:HK']],
    ['a comedy in French or Italian', ['language_in:fr-it']],
    ['not in English, a thriller', ['language_out:en']],
    ['a comedy, not French-language', ['language_out:fr']],
    ['a film in American Sign Language', ['language_in:ase']],
    ['no Japanese horror', ['country_out:JP']],
    ['no westerns or musicals', ['genre_out:music', 'genre_out:western']],
    ['no horror or thrillers', ['not_scary', 'genre_out:thriller']],
    ['not a romantic comedy', ['genre_out:romance']],
    ['a film like a Danish film', ['country_in:DK']],
  ])('reads "%s"', async (text, want) => {
    const got = await ids(text);
    expect(got).toEqual(want);
    expect(got.filter((id) => id !== 'not_scary').every(isConditionId)).toBe(true);
  });

  it.each([
    ['anything but a French film', ['French']],
    ["I don't want an American film", ['American']],
    ['Hollywood drama', ['Hollywood']],
    ['a drama, not Hollywood', ['Hollywood']],
    ['a European thriller', ['European']],
    ['a foreign film', ['foreign']],
    ['a Korean War drama', ['Korean']],
    ['a French music teacher', ['French']],
    ['a comedy, about 2 hours', ['about 2 hours']],
    ['a drama over 2 hours', ['over 2 hours']],
  ])('sets nothing on "%s", and names the word', async (text, unused) => {
    const r = await read(text);
    expect(r.conditions ?? []).toEqual([]);
    expect(unusedOf(r)).toEqual(unused);
  });

  it.each([
    ['under 90 minutes', 89],
    ['less than an hour and a half', 89],
    ['shorter than 1.5 hours', 89],
    ['below 1 hour 40 minutes', 99],
    ['up to 90 minutes', 90],
    ['no more than two hours', 120],
    ['no longer than 95 min', 95],
    ['at most 2.05 hours', 123],
    ['under 2.05 hours', 122],
    ['under 1.67 hours', 100],
    ['something short', 100],
    ['a short film under 20 minutes', 19],
  ])('reads "%s" as at most %i minutes', async (text, max) => {
    expect((await read(text)).request.maxRuntimeMin).toBe(max);
  });

  it('reads no company, no fame and no country from the subject, but keeps the words that ask for kids', async () => {
    expect((await read('a film about a family farm')).request.company).toBeUndefined();
    expect((await read('a film about a dog for the kids')).request.company).toBe('kids');
    expect((await read('how about a Danish comedy')).conditions).toMatchObject([{ id: 'country_in:DK' }]);
    expect((await read('not a hidden gem, a comedy')).request.lesserKnown).toBeUndefined();
  });
});

describe('a title that reads as a request', () => {
  it('asks for the country unless it is typed as a title', async () => {
    expect(await ids('a Serbian film')).toEqual(['country_in:RS']);
    expect(await ids('a Serbian film under 90 minutes')).toEqual(['country_in:RS', 'minutes:89']);
    expect(await ids('A Serbian Film')).toEqual([]);
    expect((await read('like A Serbian Film')).request.seed?.filmId).toBe('Q5');
  });
});

describe('the id of a condition', () => {
  it('stays valid for a long list of countries', async () => {
    const [id] = await ids('a Danish, Swedish, Norwegian, French, Italian, Spanish, Polish, Greek, Irish, Belgian, Austrian or Dutch film');
    expect(id!.split('-').length).toBeGreaterThan(10);
    expect(isConditionId(id!)).toBe(true);
  });
});

describe('every country and language the grammar can name', () => {
  it('is one condition with its codes, in and out', async () => {
    const wrong: string[] = [];
    for (const { id, body, expect: want } of originAsks()) {
      const { conditions = [], unused } = await read(body.text!);
      if (JSON.stringify(conditions.map(itemOf)) !== JSON.stringify(want.items) || unused) wrong.push(id);
    }
    expect(wrong).toEqual([]);
  });
});
