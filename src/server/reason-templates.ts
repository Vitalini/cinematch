import { AXES, MOODS, normalisePoint, type Axis } from '../engine/moods.ts';
import type { Axes, ReasonFact, RecommendRequest, SeedModifier } from '../engine/types.ts';
import { axisLevel, axisPhrase, joinWords, t, type AxisLevel } from '../i18n/index.ts';
import type { GenreTheme } from './theme-ids.ts';

/** The levels a request names, by axis; an axis it leaves open is absent. */
export type AskedLevels = Partial<Record<Axis, AxisLevel>>;

export interface ReasonContext {
  title(filmId: string): string;
  modifiers: readonly SeedModifier[];
  asked: AskedLevels;
}

/**
 * Facts that come from what the viewer told about themselves. Their lines show on the cards but
 * never reach the optional LLM, and a card line that holds one is not reworded.
 */
export const PRIVATE_FACTS: ReadonlySet<ReasonFact['kind']> = new Set(['era_fit', 'loved_genre', 'liked_era', 'with_kids']);

/** The levels outside the middle: a target in the middle leaves the axis open. */
const namedLevels = (axes: Partial<Axes>): AskedLevels =>
  Object.fromEntries(AXES.flatMap((a) => (axes[a] != null && axisLevel(axes[a]) !== 'mid' ? [[a, axisLevel(axes[a])]] : [])));

const moodAxes = (moodId: RecommendRequest['moodId']) => (moodId ? normalisePoint(MOODS.find((m) => m.id === moodId)!.target) : {});

/**
 * What a request asks a film to feel like: the mood's target, the axes the text names in its
 * place, and the pace the words "slow" and "fast" bound.
 */
export function askedLevels({ moodId, axisTarget, axisBounds }: Pick<RecommendRequest, 'moodId' | 'axisTarget' | 'axisBounds'>): AskedLevels {
  const asked = namedLevels({ ...moodAxes(moodId), ...axisTarget });
  if (axisBounds?.pace?.max != null) asked.pace = 'low';
  if (axisBounds?.pace?.min != null) asked.pace = 'high';
  return asked;
}

/** The axes on which the film has the asked level, the most marked first. */
export const metAxes = (axes: Axes, asked: AskedLevels): Axis[] =>
  AXES.filter((a) => asked[a] != null && asked[a] === axisLevel(axes[a])).sort((x, y) => Math.abs(axes[y] - 0.5) - Math.abs(axes[x] - 0.5));

/** The two most marked words a film meets, in the fixed axis order: "light tone, slow pace". */
const metWords = (axes: Axes, asked: AskedLevels) => {
  const met = metAxes(axes, asked).slice(0, 2);
  return AXES.filter((a) => met.includes(a)).map((a) => axisPhrase(a, axisLevel(axes[a]))).join(t.reasons.list);
};

/** One English sentence per reason fact; null for critics and awards, which say nothing about the viewer's request. */
export function renderReason(f: ReasonFact, ctx: ReasonContext): string | null {
  const r = t.reasons;
  switch (f.kind) {
    case 'similar_to_liked':
      return r.similarToLiked(joinWords(f.filmIds.map(ctx.title)));
    case 'similar_to_seed':
      return ctx.modifiers.length ? r.similarToSeedShifted(ctx.title(f.filmId), joinWords(ctx.modifiers.map((m) => t.modifiers[m]!))) : r.similarToSeed(ctx.title(f.filmId));
    case 'mood_match':
      return r.moodMatch(t.moods[f.moodId].label, metWords(f.axes, namedLevels(moodAxes(f.moodId))));
    case 'matches_request': {
      const words = f.axes ? metWords(f.axes, ctx.asked) : '';
      return words ? r.matchesRequestAxes(words) : r.matchesRequest;
    }
    case 'acclaim':
      return null;
    case 'runtime_fit':
      return r.runtimeFit(f.minutes, f.limit);
    case 'hidden_gem':
      return r.hiddenGem;
    case 'era_fit':
      return r.eraFit;
    case 'loved_genre':
      return r.lovedGenre(t.themes[f.genre as GenreTheme].what);
    case 'liked_era':
      return r.likedEra(t.aboutYou.eras[f.era].phrase);
    case 'with_kids':
      return r.withKids;
    case 'close_mood':
      return r.closeMood(t.moods[f.moodId].label);
  }
}

/** The reasons of a pick in fact order; the card's own line when no fact has one. */
export function renderReasons(facts: readonly ReasonFact[], ctx: ReasonContext, cardLine: string): string[] {
  const lines = facts.flatMap((f) => renderReason(f, ctx) ?? []);
  return lines.length ? lines : [cardLine];
}
