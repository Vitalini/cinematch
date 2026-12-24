import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { byTitle, fixtureFilms, fixtureSource, fixtureTaggedCandidates, fixtureVector, input } from '../../engine/__tests__/fixture-source.ts';
import { AXES, MOODS, type AxisPoint } from '../../engine/moods.ts';
import { recommend } from '../../engine/recommend.ts';
import type { MoodId, ReasonFact } from '../../engine/types.ts';
import { normalize } from '../../engine/vector.ts';
import { t } from '../../i18n/index.ts';
import { reasonFaults } from '../../eval/reasons.ts';
import { cardLines, isWeakKey, KEY_RE, opening, type CardContext, type CardLine, type CardPick } from '../reason-line.ts';
import { askedLevels, renderReasons } from '../reason-templates.ts';

const titles: Record<string, string> = { Q1: 'Once', Q2: 'Arrival', Q3: 'Loved' };
const context = (over: Partial<CardContext> = {}): CardContext => ({ title: (id) => titles[id] ?? id, modifiers: [], asked: {}, ...over });
const point = (tone: number, pace: number, intensity: number, complexity: number): AxisPoint => ({ tone, pace, intensity, complexity });
let next = 100;
const pick = (over: Partial<CardPick['film']> = {}, facts: ReasonFact[] = []): CardPick => ({
  film: { id: `Q${next++}`, title: 'A Film', year: 1994, runtimeMin: 95, primaryGenre: 'comedy', look: point(1, 1, 1, 1), ...over },
  facts,
});
const untagged = (over: Partial<CardPick['film']> = {}, facts: ReasonFact[] = []) => pick({ look: undefined, ...over }, facts);
const whys = (page: CardPick[], ctx = context()) => cardLines(page, ctx).map((l) => l.why);
const liked = (id = 'Q1'): ReasonFact => ({ kind: 'similar_to_liked', filmIds: [id] });
const seedFact: ReasonFact = { kind: 'similar_to_seed', filmId: 'Q2' };
const markedText = (l: CardLine) => l.title && l.why.slice(l.title.start, l.title.start + l.title.length);

describe('the lead of a card line', () => {
  it('is the loved film, without critics, awards or a lesser-known film', () => {
    const [line] = cardLines([pick({}, [liked(), { kind: 'acclaim', criticScore: 0.94, awardWins: 3 }, { kind: 'hidden_gem', popPct: 0.1 }])], context());
    expect(line).toEqual({ why: 'Close to Once, which you loved.', key: 'loved:Q1', title: { start: 9, length: 4 }, private: false, lead: ['Once'] });
  });

  it('is something else on the second card close to the same loved film', () => {
    expect(whys([pick({}, [liked()]), pick({}, [liked()])])).toEqual(['Close to Once, which you loved.', 'Light tone and slow pace.']);
  });

  it('marks the title the template puts there, also when the line has the same word twice', () => {
    titles.Q4 = 'you';
    const [line] = cardLines([pick({}, [liked('Q4')])], context());
    expect(line!.why).toBe('Close to you, which you loved.');
    expect(line!.title).toEqual({ start: 9, length: 3 });
    expect(markedText(line!)).toBe('you');
  });

  it('names only true differences from the seed', () => {
    const ctx = context({ seed: { year: 2016, runtimeMin: 116 } });
    const line = (film: Partial<CardPick['film']>) => whys([pick(film, [seedFact])], ctx)[0];
    expect(line({ year: 2020, runtimeMin: 104 })).toBe('Like Arrival, 4 years newer and 12 minutes shorter.');
    expect(line({ year: 2017, runtimeMin: 130 })).toBe('Like Arrival, a year newer.');
    expect(line({ year: 1994, runtimeMin: 115 })).toBe('Like Arrival, a minute shorter.');
    expect(line({ year: 1994, runtimeMin: null })).toBe('In the spirit of Arrival.');
    expect(whys([pick({ year: 2020 }, [seedFact])], context({ seed: { year: null, runtimeMin: null } }))).toEqual(['In the spirit of Arrival.']);
  });

  it('says "as you asked" only for two words the film meets', () => {
    const cozy = context({ asked: askedLevels({ moodId: 'cozy' }) });
    expect(whys([pick({ look: point(3, 1, 1, 3) })], cozy)).toEqual(['Slow and gentle, as you asked.']);
    expect(whys([pick({ look: point(5, 1, 3, 5) })], cozy)[0]).not.toContain('as you asked');
    // A kids fill pick fits another mood than the one asked for.
    expect(whys([pick({ look: point(1, 1, 1, 1) }, [{ kind: 'close_mood', moodId: 'cozy' }])], cozy)).toEqual(['Light tone and slow pace.']);
  });

  it('is an answer from "About you" before the film’s own words, and private', () => {
    const [line] = cardLines([pick({}, [{ kind: 'era_fit' }])], context());
    expect(line).toEqual({ why: t.reasons.eraFit, key: 'about:era_fit', private: true, lead: [] });
    expect(cardLines([pick({}, [{ kind: 'era_fit' }]), pick({}, [{ kind: 'era_fit' }])], context())[1]!.private).toBe(false);
  });

  it('gives five films with equal values five different pairs', () => {
    for (const look of [point(1, 1, 1, 1), point(3, 3, 3, 3), point(5, 3, 3, 1)]) {
      const lines = cardLines(Array.from({ length: 5 }, () => pick({ look })), context());
      expect(new Set(lines.map((l) => l.key)).size).toBe(5);
      expect(lines.every((l) => l.key.startsWith('feel:'))).toBe(true);
      expect(new Set(lines.map((l) => opening(l.why))).size).toBe(5);
    }
  });

  it('states genre, length and year for a film without tags, and no number it does not know', () => {
    const line = (over: Partial<CardPick['film']>) => whys([untagged(over)])[0];
    expect(line({})).toBe('A 95-minute comedy from 1994.');
    expect(line({ runtimeMin: 87, primaryGenre: 'drama' })).toBe('An 87-minute drama from 1994.');
    expect(line({ runtimeMin: 118, primaryGenre: null })).toBe('A 118-minute film from 1994.');
    expect(line({ runtimeMin: null, primaryGenre: 'action' })).toBe('An action film from 1994.');
    expect(line({ runtimeMin: null, year: null })).toBe('A comedy.');
  });

  it('never repeats a line for films without tags that share genre and length', () => {
    expect(whys([untagged(), untagged(), untagged({ title: 'Speed' })])).toEqual(['A 95-minute comedy from 1994.', 'From 1994, a comedy of 95 minutes.', 'Speed is a comedy.']);
  });
});

describe('the cards that stay on the page', () => {
  it('keep their lines from the new card, whatever film it is', () => {
    const page = Array.from({ length: 4 }, () => pick());
    const taken = cardLines(page, context()).map((l, i) => ({ filmId: page[i]!.film.id, key: l.key }));
    const [line] = cardLines([pick()], context(), taken);
    expect(taken.map((l) => l.key)).not.toContain(line!.key);
    expect(isWeakKey(line!.key)).toBe(false);
  });

  it('hold their loved film and its opening words', () => {
    titles.Q5 = 'The Lord of the Rings: The Two Towers';
    titles.Q6 = 'The Lord of the Rings: The Return of the King';
    const [line] = cardLines([pick({}, [liked('Q5')])], context(), [{ filmId: 'Q900', key: 'loved:Q6' }]);
    expect(line!.key).not.toMatch(/^loved/);
  });

  it('keep their own key when the new answer has them again', () => {
    const [stays, fresh] = [pick(), pick()];
    const lines = cardLines([fresh, stays], context(), [{ filmId: stays.film.id, key: 'feel:tone-low+pace-low' }]);
    expect(lines.map((l) => l.key)).toEqual(['feel:tone-low+intensity-low', 'feel:tone-low+pace-low']);
  });
});

describe('any page of films', () => {
  const level = fc.integer({ min: 1, max: 5 });
  const arbFilm = fc.record({
    year: fc.option(fc.integer({ min: 1960, max: 1963 })),
    runtimeMin: fc.option(fc.constantFrom(87, 95, 110)),
    primaryGenre: fc.option(fc.constantFrom('comedy', 'science_fiction')),
    look: fc.option(fc.record({ tone: level, pace: level, intensity: level, complexity: level }), { nil: undefined }),
  });
  const arbFacts = fc.subarray<ReasonFact>([liked('Q1'), liked('Q3'), seedFact, { kind: 'era_fit' }, { kind: 'with_kids' }, { kind: 'close_mood', moodId: 'cozy' }]);

  it('gets one line per film in the same order, with no repeated key or opening, a marked title and a key the request accepts', async () => {
    await fc.assert(
      fc.property(fc.array(fc.tuple(arbFilm, arbFacts), { maxLength: 5 }), fc.constantFrom<MoodId>(...MOODS.map((m) => m.id)), (films, moodId) => {
        const page = films.map(([film, facts], i) => pick({ ...film, title: `Film ${i}` }, facts));
        const lines = cardLines(page, context({ asked: askedLevels({ moodId }), seed: { year: 1961, runtimeMin: 100 } }));
        expect(lines).toHaveLength(page.length);
        expect(new Set(lines.map((l) => l.key)).size).toBe(page.length);
        expect(new Set(lines.map((l) => opening(l.why))).size).toBe(page.length);
        lines.forEach((l, i) => {
          expect(l.key).toMatch(KEY_RE);
          expect(l.why.length).toBeLessThan(110);
          expect(isWeakKey(l.key) && page[i]!.film.look != null).toBe(false);
          if (l.title) expect([...Object.values(titles), `Film ${i}`]).toContain(markedText(l));
        });
      }),
      { numRuns: 300 },
    );
  });
});

describe('the detail reasons', () => {
  it('are full sentences in fact order, without critics and awards', () => {
    const facts: ReasonFact[] = [
      seedFact,
      { kind: 'mood_match', moodId: 'cozy', axes: { tone: 0, pace: 0.25, intensity: 0.5, complexity: 0.5 } },
      { kind: 'matches_request', similarity: 0.5 },
      { kind: 'acclaim', criticScore: 0.94, awardWins: 2 },
      { kind: 'runtime_fit', minutes: 94, limit: 100 },
    ];
    expect(renderReasons(facts, context(), 'x')).toEqual(['In the spirit of Arrival.', 'Fits “Cozy”: light tone, slow pace.', 'Close to what you described.', '94 min, inside your 100-minute limit.']);
  });

  it('name no word the film does not meet, and fall back to the card line', () => {
    expect(renderReasons([{ kind: 'mood_match', moodId: 'cozy', axes: { tone: 1, pace: 0.5, intensity: 1, complexity: 1 } }], context(), 'x')).toEqual(['Fits “Cozy”.']);
    const axes = { tone: 1, pace: 0, intensity: 0.5, complexity: 0.5 };
    expect(renderReasons([{ kind: 'matches_request', similarity: 0.5, axes }], context({ asked: askedLevels({ axisTarget: { tone: 0.9 }, axisBounds: { pace: { min: 0.5 } } }) }), 'x')).toEqual(['What you asked for: dark tone.']);
    expect(renderReasons([{ kind: 'acclaim', awardWins: 1 }], context(), 'The card line.')).toEqual(['The card line.']);
  });
});

describe('the card lines of real picks on the fixture catalog', () => {
  const loved = ['Arrival', 'Paddington 2', 'Memento'].map(byTitle);
  const taste = normalize(loved.reduce((sum, id) => sum.map((x, i) => x + fixtureVector(id)[i]!), new Float32Array(fixtureVector(loved[0]!).length)));
  const profiles = { noTaste: {}, threeLoved: { taste, ratedCount: 3, likedIds: new Set(loved) } };
  const films = new Map(fixtureFilms.map((f) => [f.id, f]));
  const looks = new Map(fixtureTaggedCandidates.map((c) => [c.id, c.mood && (Object.fromEntries(AXES.map((a) => [a, c.mood!.axes[a] * 4 + 1])) as AxisPoint)]));

  it.each(MOODS.map((m) => [m.id] as const))('repeat no pair, no loved film and no opening words under %s', async (moodId) => {
    const source = fixtureSource(fixtureTaggedCandidates);
    for (const [name, profile] of Object.entries(profiles))
      for (const company of ['solo', 'kids'] as const) {
        const { items } = await recommend(input({ moodId, company }, profile), { source });
        const page = items.map((i): CardPick => {
          const f = films.get(i.filmId)!;
          return { film: { id: f.id, title: f.title, year: f.year, runtimeMin: f.runtime_min, primaryGenre: f.primary_genre, look: looks.get(f.id) ?? undefined }, facts: i.reasons };
        });
        const lines = cardLines(page, { title: (id) => films.get(id)?.title ?? id, modifiers: [], asked: askedLevels({ moodId }) });
        expect(reasonFaults(page, lines), `${moodId} ${name} ${company}: ${lines.map((l) => l.why).join(' | ')}`).toEqual([]);
      }
  });

  it('are refused by the check when a key, an opening or a weak line repeats', () => {
    const page = [untagged(), untagged(), pick()];
    const line = (key: string, why: string): CardLine => ({ key, why, private: false, lead: [] });
    expect(reasonFaults(page, [line('plain:comedy:95', 'A 95-minute comedy from 1994.'), line('plain:comedy:95', 'A 95-minute comedy from 1995.'), line('title:Q1', 'Once is a comedy.')])).toEqual([
      'repeated key plain:comedy:95',
      'repeated opening "a 95-minute comedy from"',
      'weak line on the tagged film A Film',
      '3 weak lines',
    ]);
  });
});
