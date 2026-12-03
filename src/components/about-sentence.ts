import { joinWords, t } from '../i18n/index.ts';
import type { AboutYou } from '../server/about-answers.ts';

/**
 * The starting point in one sentence, built by a fixed template from the answers alone (never the
 * year of birth): loved genres, never genres, eras, intensity, then the watch company, each part
 * only when answered. Null without answers, where the screen invites the viewer instead.
 */
export function aboutSentence(about: AboutYou | null): string | null {
  if (!about) return null;
  const p = t.aboutYou.parts;
  const parts = [
    about.lovedGenres.length > 0 && p.loved(joinWords(about.lovedGenres.map((g) => t.themes[g].what))),
    about.neverGenres.length > 0 && p.never(joinWords(about.neverGenres.map((g) => t.themes[g].what))),
    about.eras.length > 0 && p.eras(joinWords(about.eras.map((e) => t.aboutYou.eras[e].phrase))),
    about.intensity && p.intensity[about.intensity],
    about.watchWith.length > 0 && p.watchWith(joinWords(about.watchWith.map((w) => p.with[w]))),
  ].filter((part): part is string => !!part);
  return parts.length > 0 ? t.aboutYou.sentence(joinWords(parts)) : null;
}
