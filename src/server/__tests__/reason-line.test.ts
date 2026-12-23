import { describe, expect, it } from 'vitest';
import { byTitle, fixtureFilms, fixtureSource, fixtureVector, input } from '../../engine/__tests__/fixture-source.ts';
import { AXES, MOODS } from '../../engine/moods.ts';
import { recommend } from '../../engine/recommend.ts';
import type { Axes, MoodId, ReasonFact } from '../../engine/types.ts';
import { normalize } from '../../engine/vector.ts';
import { axisWords, t } from '../../i18n/index.ts';
import { cardLines, type CardPick } from '../reason-line.ts';
import { openAxes, renderReasons } from '../reason-templates.ts';

const titles: Record<string, string> = { Q1: 'Pulp Fiction', Q2: 'Arrival' };
const ctx = { title: (id: string) => titles[id] ?? id, modifiers: [] };
const mood = (moodId: MoodId, axes: Partial<Axes>): ReasonFact => ({ kind: 'mood_match', moodId, axes: { tone: 0.5, pace: 0.5, intensity: 0.5, complexity: 0.5, ...axes } });
const acclaim = (pct: number): ReasonFact => ({ kind: 'acclaim', criticScore: pct / 100, awardWins: 0 });
const pick = (facts: ReasonFact[], directors: string[] = []): CardPick => ({ facts, directors });
const lines = (page: CardPick[]) => cardLines(page, ctx).map((l) => l.why);

/** Every mood word, for finding one inside a line. */
const WORDS = AXES.flatMap((a) => [t.axes[a].low, t.axes[a].high].map((word) => ({ axis: a, word })));

describe('the card line', () => {
  it('names no mood word under Cozy, which sets every axis: the director, then the acclaim', () => {
    const page = [pick([mood('cozy', { tone: 0, pace: 0.1, intensity: 0, complexity: 0.1 }), acclaim(94)], ['Billy Wilder'])];
    expect(lines(page)).toEqual(['Directed by Billy Wilder · 94% critic score']);
  });

  it('leads with words only on the axes the mood leaves open', () => {
    const page = [pick([mood('tense', { tone: 1, pace: 1, intensity: 1, complexity: 0.5 })], ['Francis Ford Coppola'])];
    expect(lines(page)).toEqual(['Directed by Francis Ford Coppola · Fast pace']);
  });

  it('gives a third card with the same word pair its next candidate', () => {
    const same = (pct: number) => pick([mood('tense', { pace: 1, complexity: 0.9 }), acclaim(pct)]);
    expect(lines([same(90), same(91), same(92), same(93), same(94)])).toEqual(['Fast pace and layered', 'Fast pace and layered', 'Fast pace', 'Fast pace', '94% critic score']);
  });

  it('keeps one director or one loved film on at most two cards of a page', () => {
    const page = [1, 2, 3].map((n) => pick([{ kind: 'similar_to_liked', filmIds: ['Q1'] }, acclaim(80 + n)], ['Alfred Hitchcock']));
    expect(lines(page)).toEqual([
      'Close to Pulp Fiction, which you loved · 81% critic score',
      'Close to Pulp Fiction, which you loved · 82% critic score',
      'Directed by Alfred Hitchcock · 83% critic score',
    ]);
  });

  it('puts the viewer’s own answer before mood words, and a loved film before the director', () => {
    const [line] = cardLines([pick([{ kind: 'similar_to_liked', filmIds: ['Q1'] }, mood('mind_bending', { tone: 1, pace: 0 }), { kind: 'era_fit' }], ['Quentin Tarantino'])], ctx);
    expect(line).toEqual({ why: `Close to Pulp Fiction, which you loved · ${t.reasons.eraFit}`, private: true });
  });

  it('opens with the release of the film the kept place brought in, before a loved film and the director', () => {
    const facts: ReasonFact[] = [{ kind: 'release', date: '2026-10-09' }, { kind: 'similar_to_liked', filmIds: ['Q1'] }, acclaim(94)];
    expect(lines([pick(facts, ['Billy Wilder'])])).toEqual(['Released in October 2026 · 94% critic score']);
    expect(renderReasons(facts, ctx)[0]).toBe('Released in October 2026');
  });

  it('falls back to the default line with no director and nothing to add', () => {
    expect(cardLines([pick([mood('cozy', { tone: 0 })])], ctx)).toEqual([{ why: t.reasons.fallback, private: false }]);
  });

  it('never leads with the seed, the typed text or the runtime limit, which stay in the details', () => {
    const facts: ReasonFact[] = [{ kind: 'similar_to_seed', filmId: 'Q2' }, { kind: 'matches_request', similarity: 0.5 }, { kind: 'runtime_fit', minutes: 94, limit: 100 }];
    expect(lines([pick(facts, ['Denis Villeneuve'])])).toEqual(['Directed by Denis Villeneuve']);
    expect(renderReasons(facts, ctx)).toEqual(['In the spirit of Arrival', t.reasons.matchesRequest, '94 min, inside your 100-minute limit']);
  });
});

describe('the mood words', () => {
  it.each(MOODS.map((m) => [m.id] as const))('name no axis %s sets, at either end', (moodId) => {
    const target = MOODS.find((m) => m.id === moodId)!.target;
    for (const a of AXES)
      for (const v of [0, 1]) {
        const words = axisWords({ [a]: v }, { only: openAxes(moodId) });
        if (target[a] === 3) expect(words, `${moodId} ${a} ${v}`).not.toBe('');
        else expect(words, `${moodId} ${a} ${v}`).toBe('');
      }
  });

  it('leave a mood line with no open word out of the details, and keep one with an open word', () => {
    expect(renderReasons([mood('cozy', { tone: 0, intensity: 0 }), acclaim(90)], ctx)).toEqual(['90% critic score']);
    expect(renderReasons([mood('tense', { tone: 0, pace: 1 })], ctx)).toEqual(['Fits ‘Edge of the seat’: fast pace']);
  });
});

describe('the card lines of real picks on the fixture catalog', () => {
  const loved = ['Arrival', 'Paddington 2', 'Memento'].map(byTitle);
  const taste = normalize(loved.reduce((sum, id) => sum.map((x, i) => x + fixtureVector(id)[i]!), new Float32Array(fixtureVector(loved[0]!).length)));
  const profiles = { noTaste: {}, threeLoved: { taste, ratedCount: 3, likedIds: new Set(loved) } };
  const films = new Map(fixtureFilms.map((f) => [f.id, f]));
  const fixtureCtx = { title: (id: string) => films.get(id)?.title ?? id, modifiers: [] };
  /** The part after the film fact, as a set of words: "Fast pace and layered" and "Layered and fast pace" are one set. */
  const fitKey = (why: string) => {
    const parts = why.split(t.reasons.part);
    const fit = parts.length > 1 || !/^(Directed by|Close to) /.test(why) ? parts.at(-1)! : null;
    return fit && fit.toLowerCase().split(t.reasons.and).sort().join('+');
  };

  const closeMoodLines = new Set(MOODS.map((m) => t.reasons.closeMood(m.label)));

  it('lead no word set on more than two cards, name no word on an axis the mood sets, and leave no card without a line', async () => {
    const source = fixtureSource();
    let pages = 0;
    for (const m of MOODS)
      for (const [name, profile] of Object.entries(profiles))
        for (const company of ['solo', 'kids'] as const) {
          const { items } = await recommend(input({ moodId: m.id, company }, profile), { source });
          const page = items.map((i) => pick(i.reasons, films.get(i.filmId)!.directors));
          const whys = cardLines(page, fixtureCtx).map((l) => l.why);
          const label = `${m.id} ${name} ${company}`;
          const counts = new Map<string, number>();
          for (const why of whys) {
            expect(why, label).not.toBe('');
            const key = fitKey(why);
            // A kids fill pick names its close mood on every card; that label is not a word set.
            if (key && !closeMoodLines.has(why.split(t.reasons.part).at(-1)!)) counts.set(key, (counts.get(key) ?? 0) + 1);
            const set = WORDS.filter(({ axis, word }) => m.target[axis] !== 3 && why.toLowerCase().includes(word));
            expect(set, `${label}: ${why}`).toEqual([]);
          }
          expect(Math.max(0, ...counts.values()), `${label}: ${whys.join(' | ')}`).toBeLessThanOrEqual(2);
          pages++;
        }
    expect(pages).toBe(MOODS.length * 4);
  });
});
