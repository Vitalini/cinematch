import { describe, expect, it } from 'vitest';
import { parseInfobox } from '../infobox.ts';

const box = (fields: Record<string, string>) => parseInfobox(`{{Short description|x}}\n{{Infobox film\n${Object.entries(fields).map(([k, v]) => `| ${k} = ${v}`).join('\n')}\n}}\n'''Made Film''' is a film.`)!;
/** The dates of a release field as "date place"; the place is a country code or the kind. */
const dates = (released: string) => box({ released }).dates.map((d) => `${d.date} ${d.country ?? d.placeKind}`);
const unread = (released: string) => box({ released }).unread.length;

describe('Film date', () => {
  it.each([
    ['two countries', '{{Film date|2027|2|12|United Kingdom|2027|2|19|United States}}', ['2027-02-12 GB', '2027-02-19 US']],
    ['"and" between countries', '{{Film date|2026|11|6|United Kingdom and United States}}', ['2026-11-06 GB', '2026-11-06 US']],
    ['a slash between countries', '{{Film date|2026|11|6|United Kingdom/United States}}', ['2026-11-06 GB', '2026-11-06 US']],
    ['a line break between linked countries', '{{Film date|2026|11|6|[[Czech Republic]]<br />[[Turkey]]}}', ['2026-11-06 CZ', '2026-11-06 TR']],
    ['a country whose name has an "and"', '{{Film date|2026|11|6|Trinidad and Tobago}}', ['2026-11-06 TT']],
    ['two cities', '{{Film date|2026|10|23|New York and Los Angeles}}', ['2026-10-23 event']],
    ['a country and an unknown part', '{{Film date|2026|10|23|India and overseas}}', ['2026-10-23 event']],
    ['named parameters and a reference', '{{Film date|df=y|2027|01|22|Poland|ref1=<ref>{{cite web|title=A|date=1 May 2020}}</ref>}}', ['2027-01-22 PL']],
    ['a pipe inside a festival link', '{{Film date|2026|9|3|[[83rd Made Festival|Made]]|2026|12|4|Italy}}', ['2026-09-03 event', '2026-12-04 IT']],
    ['months only', '{{Film date|2026|4||Festival|2027|1||United States}}', ['2026-04 event', '2027-01 US']],
    ['a festival', '{{Film date|2027|1|22|Sundance}}', ['2027-01-22 event']],
    ['a country with the kind of release', '{{Film date|2026|11|25|United States (limited)|2026|12|4|United Kingdom, limited release|2026|12|25|United States<br />{{small|(wide)}}}}', ['2026-11-25 US', '2026-12-04 GB', '2026-12-25 US']],
    ['words that name a public release and no country', '{{Film date|2026|11|25|Limited|2026|12|2|Theatres|2026|12|4|Worldwide|2026|12|25|North America|2027|1|8|Japan}}', ['2026-11-25 none', '2026-12-02 none', '2026-12-04 none', '2026-12-25 none', '2027-01-08 JP']],
    ['a cinema and a premiere', '{{Film date|2026|11|11|TCL Chinese Theatre|2026|11|12|Lagos premiere|2026|11|13|Limited Festival}}', ['2026-11-11 event', '2026-11-12 event', '2026-11-13 event']],
    ['no place', '{{Film date|2026|12|25}}', ['2026-12-25 none']],
    ['a comment as the place', '{{Film date|2026|12|25|<!-- country -->}}', ['2026-12-25 none']],
    ['numbered slots', '{{Film date|1=2026|2=12|3=25|4=Spain}}', ['2026-12-25 ES']],
    ['empty groups', '{{Film date|2026|12|25|Spain|||||2027|1|8|France}}', ['2026-12-25 ES', '2027-01-08 FR']],
    ['a platform', '{{Film date|2026|12|25|[[Netflix]]}}', ['2026-12-25 platform']],
    ['a place in brackets after the template', '{{Film date|2026|12|25}}<br>(Venice)', ['2026-12-25 event']],
    ['two templates in a list', '{{plainlist|\n* {{Film date|2026|10|2|Venice}}\n* {{Film date|2026|12|4|Germany}}\n}}', ['2026-10-02 event', '2026-12-04 DE']],
  ])('reads %s', (_, field, expected) => {
    expect(dates(field)).toEqual(expected);
    expect(unread(field)).toBe(0);
  });

  it.each([
    ['an impossible day', '{{Film date|2026|2|30}}'],
    ['a group without its day slot, which shifts the next one', '{{Film date|2026|12|Spain|2026|12|20|France}}'],
    ['a template that is not known', '{{Made date|2026|12|4}}'],
    ['a template that is not closed', '{{Film date|2026|12|4'],
  ])('refuses %s', (_, field) => {
    const film = parseInfobox(`{{Infobox film\n| released = ${field}\n}}`)!;
    expect(film.dates).toEqual([]);
    expect(film.unread).toHaveLength(1);
  });
});

describe('other date forms', () => {
  it.each([
    ['the hour of a Start date', '{{Start date|2026|12|4|18}}', ['2026-12-04 none']],
    ['a Start date with its place', '{{Start date|2026|12|4|df=y}} (United States)', ['2026-12-04 US']],
    ['a day first', '4 December 2026', ['2026-12-04 none']],
    ['a month first, with places', 'December 4, 2026 (United States)<br>December 11, 2026 (Made Festival)', ['2026-12-04 US', '2026-12-11 event']],
    ['a kind of release in brackets', '18 December 2026 (United States, limited)<br>8 January 2027 (theatrical)', ['2026-12-18 US', '2027-01-08 none']],
    ['a month and a year', 'December 2026 (France), 2027', ['2026-12 FR', '2027 none']],
  ])('reads %s', (_, field, expected) => {
    expect(dates(field)).toEqual(expected);
    expect(unread(field)).toBe(0);
  });

  it.each(['04/12/2026', '2026-12-04', '4–5 December 2026', '4 December 2026, Venice', '31 November 2026', 'early 2027', 'TBA'])('refuses "%s" and keeps it for the log', (field) => {
    expect(box({ released: field })).toMatchObject({ hasRelease: true, dates: [], unread: [field] });
  });

  it('keeps the read template beside text that is not read', () => {
    expect(dates('{{Film date|2027|2|6|China}} (first part)')).toEqual(['2027-02-06 CN']);
    expect(unread('{{Film date|2027|2|6|China}} (first part)')).toBe(1);
  });

  it('takes an empty field and an article without a film infobox as no release', () => {
    expect(box({ released: '<!-- not yet -->' })).toMatchObject({ hasRelease: false, dates: [], unread: [] });
    expect(parseInfobox('{{Infobox album\n| released = {{Start date|2026|12|4}}\n}}')).toBeNull();
    expect(parseInfobox('')).toBeNull();
  });
});

describe('an article that somebody broke', () => {
  it('is read in a short time, whatever a part holds', () => {
    const started = performance.now();
    expect(dates(`{{Film date|2026|12|4}}\n|${' '.repeat(4000)}x!`)).toEqual(['2026-12-04 none']);
    expect(dates(`{{Film date|2026|12|4|a${' '.repeat(60_000)}b}}`)).toEqual(['2026-12-04 event']);
    expect(box({ gross: '9'.repeat(60_000) }).gross).toBeNull();
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it('gives no date from 3,000 lists inside each other, and does not throw', () => {
    expect(box({ released: '{{ubl|'.repeat(3000) + '4 December 2026' + '}}'.repeat(3000) })).toMatchObject({ hasRelease: true, dates: [] });
  });
});

describe('gross and runtime', () => {
  it.each([
    ['$26 million<ref>[https://example.org Made]</ref>', '$26 million'],
    ['{{INRConvert|45|c}}', '₹45 c'],
    ['US$1,250,000 (estimate)', 'US$1,250,000 (estimate)'],
    ['3 million €', '3 million €'],
    ['', null],
    ['<!-- $26 million -->', null],
    ['TBA', null],
    ['$0', null],
    ['2026: $0 million', null],
    ['26 million', null],
  ])('gross "%s" is %s', (field, expected) => {
    expect(box({ gross: field }).gross).toBe(expected);
  });

  it.each([
    ['102 minutes<ref name="a" />', 102],
    ['1 hour and 42 minutes', 102],
    ['102–110 minutes', null],
    ['', null],
  ])('runtime "%s" is %s', (field, expected) => {
    expect(box({ runtime: field }).runtimeMin).toBe(expected);
  });
});
