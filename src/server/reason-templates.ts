import type { ReasonFact, SeedModifier } from '../engine/types.ts';
import { axisWords, joinWords, t } from '../i18n/index.ts';
import type { GenreTheme } from './theme-ids.ts';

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
    case 'era_fit':
      return r.eraFit;
    case 'loved_genre':
      return r.lovedGenre(t.themes[f.genre as GenreTheme].what);
    case 'liked_era':
      return r.likedEra(t.aboutYou.eras[f.era].phrase);
    case 'with_kids':
      return r.withKids;
  }
}

/** The reason lines of a pick in fact order, never empty. */
export function renderReasons(facts: readonly ReasonFact[], ctx: ReasonContext): string[] {
  const lines = facts.map((f) => renderReason(f, ctx));
  return lines.length ? lines : [t.reasons.fallback];
}
