import { AXES, MOODS, type Axis } from '../engine/moods.ts';
import type { MoodId, ReasonFact, SeedModifier } from '../engine/types.ts';
import { axisWords, joinWords, t } from '../i18n/index.ts';
import type { GenreTheme } from './theme-ids.ts';

export interface ReasonContext {
  title(filmId: string): string;
  modifiers: readonly SeedModifier[];
}

/**
 * Facts that come from what the viewer told about themselves. Their lines show on the cards but
 * never reach the optional LLM, and a card line that holds one is not reworded.
 */
export const PRIVATE_FACTS: ReadonlySet<ReasonFact['kind']> = new Set(['era_fit', 'loved_genre', 'liked_era', 'with_kids']);

/** The middle of the 1-5 scale: a mood that targets it leaves the axis open. */
const OPEN_LEVEL = 3;

/**
 * The axes a mood leaves open. A word on any other axis only restates the mood (a light tone
 * under Cozy) or contradicts it (a light tone under Edge of the seat), so neither is named.
 */
export function openAxes(moodId: MoodId): Axis[] {
  const target = MOODS.find((m) => m.id === moodId)!.target;
  return AXES.filter((a) => target[a] === OPEN_LEVEL);
}

/** One English line per reason fact; null for a mood fact with nothing to say beyond the mood. */
export function renderReason(f: ReasonFact, ctx: ReasonContext): string | null {
  const r = t.reasons;
  switch (f.kind) {
    case 'release':
      return r.released(f.date);
    case 'similar_to_liked':
      return r.similarToLiked(joinWords(f.filmIds.map(ctx.title)));
    case 'similar_to_seed':
      return ctx.modifiers.length ? r.similarToSeedShifted(ctx.title(f.filmId), joinWords(ctx.modifiers.map((m) => t.modifiers[m]!))) : r.similarToSeed(ctx.title(f.filmId));
    case 'mood_match': {
      const words = axisWords(f.axes, { only: openAxes(f.moodId) });
      return words ? r.moodMatch(t.moods[f.moodId].label, words) : null;
    }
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

/** The reason lines of a pick in fact order, never empty. */
export function renderReasons(facts: readonly ReasonFact[], ctx: ReasonContext): string[] {
  const lines = facts.flatMap((f) => renderReason(f, ctx) ?? []);
  return lines.length ? lines : [t.reasons.fallback];
}
