import { AXES } from '../engine/moods.ts';
import type { Axes, ReasonFact, SeedModifier } from '../engine/types.ts';
import { joinWords, t } from '../i18n/index.ts';

/** An axis is worth naming when it sits at least this far from the middle. */
const AXIS_WORD_MIN = 0.2;
const AXIS_WORDS = 2;

/** Words for the most marked axes of a film, strongest first: "light tone and slow pace". */
export function axisWords(axes: Partial<Axes>, max = AXIS_WORDS): string {
  const marked = AXES.flatMap((a) => (axes[a] != null && Math.abs(axes[a] - 0.5) >= AXIS_WORD_MIN ? [{ a, d: axes[a] - 0.5 }] : []))
    .sort((x, y) => Math.abs(y.d) - Math.abs(x.d))
    .slice(0, max);
  return joinWords(marked.map(({ a, d }) => (d < 0 ? t.axes[a].low : t.axes[a].high)));
}

export interface ReasonContext {
  title(filmId: string): string;
  modifiers: readonly SeedModifier[];
}

/** One English line per reason fact. */
export function renderReason(f: ReasonFact, ctx: ReasonContext): string {
  const r = t.reasons;
  switch (f.kind) {
    case 'similar_to_liked':
      return r.similarToLiked(joinWords(f.filmIds.map(ctx.title)));
    case 'similar_to_seed':
      return ctx.modifiers.length ? r.similarToSeedShifted(ctx.title(f.filmId), joinWords(ctx.modifiers.map((m) => t.modifiers[m]!))) : r.similarToSeed(ctx.title(f.filmId));
    case 'mood_match':
      return r.moodMatch(t.moods[f.moodId].label, axisWords(f.axes));
    case 'matches_request': {
      const words = f.axes ? axisWords(f.axes) : '';
      return words ? r.matchesRequestAxes(words) : r.matchesRequest;
    }
    case 'acclaim': {
      const pct = f.criticScore != null ? Math.round(f.criticScore * 100) : null;
      if (pct != null && f.awardWins > 0) return r.acclaimBoth(pct, f.awardWins);
      return pct != null ? r.acclaimCritics(pct) : r.acclaimAwards(f.awardWins);
    }
    case 'runtime_fit':
      return r.runtimeFit(f.minutes, f.limit);
    case 'hidden_gem':
      return r.hiddenGem;
  }
}

/** The reason lines of a pick in fact order, never empty. */
export function renderReasons(facts: readonly ReasonFact[], ctx: ReasonContext): string[] {
  const lines = facts.map((f) => renderReason(f, ctx));
  return lines.length ? lines : [t.reasons.fallback];
}
