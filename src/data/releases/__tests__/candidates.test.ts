import { describe, expect, it } from 'vitest';
import { releaseCandidates } from '../candidates.ts';
import { DAY, DRAMA, sources, type Made } from './sources.ts';

describe('releaseCandidates', () => {
  it('gives the films of both windows with their facts, and the counts', async () => {
    const src = sources([
      { id: 'Q101', title: 'Made One (2026 film)', released: '{{Film date|2026|12|4|United States}}', fields: '| gross = $26 million\n| runtime = 101 minutes\n', facts: [['genre', DRAMA], ['tmdb', '55']] },
      { id: 'Q102', title: 'Made Two', dates: [['2027-01-08', 'FR', 'Q220499']], facts: [['labelEn', 'Made Two, the Film'], ['runtime', '95']] },
      // A project is how Wikidata types most films to come.
      { id: 'Q103', title: 'Made Three', class: 'Q18011172', released: '{{Film date|2027|1|15}}', categories: ['Netflix original films'] },
    ]);
    const { films, counts, unread } = await releaseCandidates(src);
    expect(films).toMatchObject([
      { id: 'Q101', title: 'Made One', article: 'Made One (2026 film)', releaseDate: '2026-12-04', releaseCountry: 'US', channels: ['cinema'], genreBuckets: ['drama'], runtimeMin: 101, tmdbId: 55 },
      { id: 'Q102', title: 'Made Two, the Film', releaseDate: '2027-01-08', releaseCountry: 'FR', channels: ['streaming'], runtimeMin: 95, tmdbId: null },
      { id: 'Q103', releaseDate: '2027-01-15', releaseCountry: null, channels: ['streaming'], genreBuckets: [] },
    ]);
    expect(films[1]!.releases).toEqual([{ day: '2027-01-08', country: 'FR', placeKind: 'country', channel: 'streaming', source: 'wikidata', revision: 9 }]);
    expect(counts).toEqual({ recent: 1, soon: 2, dated: { infobox: 2, wikidata: 1 }, releaseFields: 2, readableFields: 2 });
    expect(unread).toEqual([]);
  });

  it('leaves out a list article, a film out of the windows, and one that the other source dates earlier', async () => {
    const released = '{{Film date|2026|12|4|United States}}';
    const { films } = await releaseCandidates(
      sources([
        { id: 'Q201', title: 'List of made films', class: 'Q13406463', released },
        { id: 'Q202', title: 'Made Old', released: '{{Film date|2026|3|6|Spain}}' },
        { id: 'Q203', title: 'Made Earlier', released, dates: [['2026-10-22', 'HU']] },
        { id: 'Q204', title: 'Made Return', released, dates: [['1986-05-01', 'US']] },
        { id: 'Q205', title: 'Made Last Day', released: '{{Film date|2027|3|24|Spain}}' },
        { id: 'Q206', title: 'Made Too Far', released: '{{Film date|2027|3|25|Spain}}' },
      ]),
    );
    expect(films.map((f) => f.id)).toEqual(['Q205']);
  });

  it('reports a form that was not read with its article', async () => {
    const lines: string[] = [];
    const { counts, unread } = await releaseCandidates({ ...sources([{ id: 'Q301', title: 'Made Slash', released: '04/12/2026' }]), log: (l) => lines.push(l) });
    expect(unread).toEqual([{ article: 'Made Slash', form: '04/12/2026' }]);
    expect(counts).toMatchObject({ releaseFields: 1, readableFields: 0 });
    expect(lines.join('\n')).toContain('"Made Slash": 04/12/2026');
  });

  it('asks for the categories of each year that the windows touch, and names the day in every Wikidata query', async () => {
    const src = sources([]);
    await releaseCandidates(src);
    const asked = src.requests.map((r) => new URLSearchParams(r).get('cmtitle')).filter(Boolean);
    expect(asked).toEqual(['Category:Upcoming films', 'Category:2026 films', 'Category:2027 films']);
    expect(src.requests.filter((r) => r.startsWith('#')).every((q) => q.startsWith(`# release day ${DAY}\n`))).toBe(true);
  });

  it('stops on an answer without a page record or without the text of a page', async () => {
    const made: Made[] = [{ id: 'Q401', title: 'Made A', released: '{{Film date|2026|12|4}}' }, { id: 'Q402', title: 'Made B' }];
    await expect(releaseCandidates(sources(made, (pages) => pages.slice(1)))).rejects.toThrow('no page record for "Made A"');
    await expect(releaseCandidates(sources(made, (pages) => pages.map((p) => ({ ...p, revisions: undefined }))))).rejects.toThrow('no text for "Made A"');
  });
});
