import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseInfobox, type SourceDate } from '../infobox.ts';
import { channelsOf, P437_CHANNELS, releaseOf, type FilmSources } from '../merge.ts';

const TODAY = '2026-12-24';
const infobox = (released: string) => parseInfobox(`{{Infobox film\n| released = ${released}\n}}`)!.dates;
/** A Wikidata date: a two-letter place is a country, any other place an event. */
const stated = (date: string, place: string | null = null, format: string | null = null): SourceDate => {
  const country = place?.length === 2 ? place : null;
  return { date, country, placeKind: country ? 'country' : place ? 'event' : 'none', channel: format ? P437_CHANNELS[format]! : null, evidence: format };
};
const film = (over: Partial<FilmSources>): FilmSources => ({ infobox: [], infoboxRevision: 7, gross: null, wikidata: [], wikidataRevision: 9, categories: [], ...over });
const day = (over: Partial<FilmSources>) => {
  const r = releaseOf(film(over), TODAY);
  return r && `${r.releaseDate} ${r.releaseCountry}`;
};
const channels = (over: Partial<FilmSources>, releaseDate = '2026-12-04') => channelsOf({ ...film(over), releaseDate }, TODAY).channels;

describe('release day', () => {
  it('is the first public day of both sources, not the festival day, and keeps every statement', () => {
    const r = releaseOf(film({ wikidata: [stated('2026-10-02', 'festival')], infobox: infobox('{{Film date|2026|12|3|Hungary|2026|12|4|United States}}') }), TODAY)!;
    expect(r).toMatchObject({ releaseDate: '2026-12-03', releaseCountry: 'HU' });
    expect(r.releases).toEqual([
      { day: '2026-10-02', country: null, placeKind: 'event', channel: null, source: 'wikidata', revision: 9 },
      { day: '2026-12-03', country: 'HU', placeKind: 'country', channel: null, source: 'infobox', revision: 7 },
      { day: '2026-12-04', country: 'US', placeKind: 'country', channel: null, source: 'infobox', revision: 7 },
    ]);
  });

  it('gives none for a film with a date before the 24 months, by either source', () => {
    expect(day({ wikidata: [stated('1986'), stated('2026-11-20', 'US')] })).toBeNull();
    expect(day({ wikidata: [stated('2026-11-20', 'US')], infobox: infobox('{{Film date|1986|5|1|Cannes}}') })).toBeNull();
    // A year that is only partly before the window proves nothing.
    expect(day({ wikidata: [stated('2024'), stated('2026-11-20', 'US')] })).toBe('2026-11-20 US');
  });

  it('takes the infobox day of a country that both sources date, and stores both', () => {
    const both = { infobox: infobox('{{Film date|2026|12|4|United States}}'), wikidata: [stated('2026-12-01', 'US')] };
    expect(day(both)).toBe('2026-12-04 US');
    expect(releaseOf(film(both), TODAY)!.releases).toHaveLength(2);
  });

  it('gives none without a counting day: a month, an event, or a Wikidata day without a place', () => {
    expect(day({ infobox: infobox('{{Film date|2026|4||Festival|2027|1||United States}}') })).toBeNull();
    expect(day({ infobox: infobox('{{Film date|2027|1|22|Sundance}}') })).toBeNull();
    expect(day({ wikidata: [stated('2026-12-04')] })).toBeNull();
  });

  it('names the country when only one of two statements of the day has it', () => {
    expect(day({ infobox: infobox('{{Film date|2026|12|25}}') })).toBe('2026-12-25 null');
    expect(day({ infobox: infobox('{{Film date|2026|12|25}}'), wikidata: [stated('2026-12-25', 'FR')] })).toBe('2026-12-25 FR');
  });

  it('takes a limited release and a worldwide one as public days', () => {
    expect(day({ infobox: infobox('{{Film date|2026|11|25|United States (limited)|2026|12|25|United States}}') })).toBe('2026-11-25 US');
    expect(day({ infobox: infobox('{{Film date|2026|12|4|Worldwide|2027|1|8|Japan}}') })).toBe('2026-12-04 null');
  });

  it('counts a platform day only when there is no other public day', () => {
    expect(day({ infobox: infobox('{{Film date|2026|12|11|Netflix}}') })).toBe('2026-12-11 null');
    expect(day({ infobox: infobox('{{Film date|2026|12|11|Netflix|2026|12|18|United States}}') })).toBe('2026-12-18 US');
  });
});

interface LateDay {
  title: string;
  released: string;
  wikidata: Array<[day: string, country: string | null, placeKind: SourceDate['placeKind']]>;
  reported: string;
  outside: { day: string; country: string; source: string };
}

/**
 * Films whose first public day was earlier than both sources report, with the outside page that shows
 * it. No rule can find these days; the cases hold the reported day and how late it is.
 */
const lateDays = JSON.parse(readFileSync(new URL('./fixtures/late-days.json', import.meta.url), 'utf8')) as LateDay[];

describe('films that opened before the first reported day', () => {
  it.each(lateDays)('$title: reported $reported, outside $outside.day', ({ released, wikidata, reported, outside }) => {
    const r = releaseOf(film({ infobox: infobox(released), wikidata: wikidata.map(([date, country, placeKind]) => ({ ...stated(date), country, placeKind })) }), TODAY)!;
    expect(r.releaseDate).toBe(reported);
    // Neither source states the outside day, so no rule could have found it.
    expect(r.releases.map((s) => s.day)).not.toContain(outside.day);
  });
});

describe('channels', () => {
  const us = infobox('{{Film date|2026|12|4|United States}}');

  it.each<[string, Partial<FilmSources>, string[]]>([
    ['a country day alone', { infobox: us }, []],
    ['a streaming day in a country', { wikidata: [stated('2026-12-04', 'US', 'Q220499')] }, ['streaming']],
    ['a limited release', { wikidata: [stated('2026-12-04', 'US', 'Q3491297')] }, ['cinema']],
    ['a limited release still to come', { wikidata: [stated('2026-12-25', 'US', 'Q3491297')] }, []],
    ['a theatrical release in a month that is not over', { wikidata: [stated('2026-12', 'US', 'Q47544021')] }, []],
    ['a gross', { gross: '$26 million' }, ['cinema']],
    ['a gross and a platform day', { gross: '$26 million', infobox: infobox('{{Film date|2026|12|4|United States|2026|12|18|Netflix}}') }, ['cinema', 'streaming']],
    ['original films of a platform', { infobox: us, categories: ['2026 films', 'Upcoming Netflix original films'] }, ['streaming']],
    ['television films', { categories: ['2026 television films'] }, ['tv']],
    ['direct-to-video films', { categories: ['Direct-to-video animated films'] }, ['video']],
    ['films about or from other channels', { categories: ['Films about television', 'Films based on television films', 'Films based on streaming television series'] }, []],
  ])('%s gives %j', (_, sources, expected) => {
    expect(channels(sources)).toEqual(expected);
  });

  it('takes no gross as a cinema run before the first release day, as for "Tender Loving Care" (2027-02-12)', () => {
    const released = infobox('{{Film date|2027|2|12}}');
    expect(channels({ infobox: released, gross: '$26 million' }, '2027-02-12')).toEqual([]);
    expect(channels({ infobox: released, gross: '$26 million' }, TODAY)).toEqual(['cinema']);
    // An explicit statement of a run that has begun still counts, for example a limited run before the public day.
    expect(channels({ infobox: released, wikidata: [stated('2026-12-20', 'a city', 'Q3491297')] }, '2027-02-12')).toEqual(['cinema']);
  });

  it('gives no mark now for a dated statement still to come, as for "Ink" (video on demand on 2027-01-08), and keeps its day', () => {
    const ink = { infobox: infobox('{{Film date|2026|12|11|United States}}'), gross: '$651,683', wikidata: [stated('2027-01-08', 'US', 'Q723685')] };
    const release = releaseOf(film(ink), TODAY)!;
    expect(channelsOf({ ...film(ink), releaseDate: release.releaseDate }, TODAY)).toEqual({ channels: ['cinema'], channelEvidence: { cinema: [{ kind: 'gross', value: '$651,683' }] } });
    expect(release.releases).toContainEqual({ day: '2027-01-08', country: 'US', placeKind: 'country', channel: 'streaming', source: 'wikidata', revision: 9 });
  });

  it.each([
    ['yesterday', '2026-12-23', ['streaming']],
    ['today', TODAY, ['streaming']],
    ['tomorrow', '2026-12-25', []],
  ])('a streaming statement or a platform day dated %s gives %j', (_, date, expected) => {
    expect(channels({ wikidata: [stated(date, 'US', 'Q220499')] })).toEqual(expected);
    expect(channels({ infobox: infobox(`{{Film date|${date.replaceAll('-', '|')}|Netflix}}`) })).toEqual(expected);
  });

  it('keeps each statement once, with its value', () => {
    const { channelEvidence } = channelsOf(
      { releaseDate: '2026-12-04', ...film({ gross: '$26 million', wikidata: [stated('2026-12-04', 'US', 'Q47544021'), stated('2026-12-05', 'GB', 'Q47544021')], infobox: infobox('{{Film date|2026|12|18|[[Netflix]]}}'), categories: ['Netflix original films'] }) },
      TODAY,
    );
    expect(channelEvidence).toEqual({
      cinema: [{ kind: 'p437', value: 'Q47544021' }, { kind: 'gross', value: '$26 million' }],
      streaming: [{ kind: 'platform', value: 'Netflix' }, { kind: 'category', value: 'Netflix original films' }],
    });
  });
});
