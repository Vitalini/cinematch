import type { ReasonFact } from '../engine/types.ts';
import { axisWordList, joinWords, t } from '../i18n/index.ts';
import { openAxes, PRIVATE_FACTS, renderReason, type ReasonContext } from './reason-templates.ts';

/** One pick of a page: the engine's reason facts and the film's directors in stored order. */
export interface CardPick {
  facts: readonly ReasonFact[];
  directors: readonly string[];
}

/** The line on a card, and whether it carries a fact from what the viewer told about themselves. */
export interface CardLine {
  why: string;
  private: boolean;
}

/** A line part a card may lead with, and the key it counts under on the page. */
interface Part {
  key: string;
  text: string;
  private?: boolean;
  /** Leads whatever other cards say: a release, and the close mood of a kids fill pick. */
  always?: boolean;
}

/** A line part leads at most this many cards of one page. */
const MAX_PER_PAGE = 2;

/** What sets this film apart: the release that brought it in, else a loved film it is close to, else its director. */
function filmParts(pick: CardPick, ctx: ReasonContext): Part[] {
  const release = pick.facts.find((f) => f.kind === 'release');
  if (release) return [{ key: release.kind, text: renderReason(release, ctx)!, always: true }];
  const liked = pick.facts.find((f) => f.kind === 'similar_to_liked');
  const parts = liked ? [renderReason(liked, ctx)!] : [];
  if (pick.directors.length) parts.push(t.reasons.directedBy(joinWords(pick.directors.slice(0, 2))));
  return parts.map((text) => ({ key: text, text }));
}

/**
 * Why it fits, strongest first: the close mood of a kids fill pick (it leads on every such card),
 * the viewer's own answers, then the mood words on the axes the mood leaves open (both, then the
 * stronger alone), then acclaim, then a lesser-known film. The seed, the typed text and the
 * runtime limit only restate the request, so they never lead.
 */
function fitParts(pick: CardPick, ctx: ReasonContext): Part[] {
  const parts: Part[] = [];
  const close = pick.facts.find((f) => f.kind === 'close_mood');
  if (close) parts.push({ key: close.kind, text: renderReason(close, ctx)!, always: true });
  for (const f of pick.facts) if (PRIVATE_FACTS.has(f.kind)) parts.push({ key: f.kind, text: renderReason(f, ctx)!, private: true });
  const mood = pick.facts.find((f) => f.kind === 'mood_match');
  if (mood) {
    const words = axisWordList(mood.axes, { only: openAxes(mood.moodId) });
    if (words.length > 1) parts.push({ key: [...words].sort().join('+'), text: t.reasons.feel(joinWords(words)) });
    if (words.length) parts.push({ key: words[0]!, text: t.reasons.feel(words[0]!) });
  }
  for (const f of pick.facts) {
    if (f.kind !== 'acclaim' && f.kind !== 'hidden_gem') continue;
    const text = renderReason(f, ctx)!;
    parts.push({ key: text, text });
  }
  return parts;
}

/**
 * The reason line of each pick on a page, in rank order: a fact about this film, then why it fits
 * the request. Walking the page, a part that already led two cards gives way to the pick's next
 * one, so the five lines differ. A pick with neither part gets the fallback line.
 */
export function cardLines(page: readonly CardPick[], ctx: ReasonContext): CardLine[] {
  const led = new Map<string, number>();
  const first = (parts: Part[]) => {
    const part = parts.find((p) => p.always || (led.get(p.key) ?? 0) < MAX_PER_PAGE);
    if (part) led.set(part.key, (led.get(part.key) ?? 0) + 1);
    return part;
  };
  return page.map((pick) => {
    // Film parts and fit parts are counted apart: a director and a mood word never share a key.
    const film = first(filmParts(pick, ctx).map((p) => ({ ...p, key: `film:${p.key}` })));
    const fit = first(fitParts(pick, ctx));
    const parts = [film?.text, fit?.text].filter((x) => x != null);
    return { why: parts.length ? parts.join(t.reasons.part) : t.reasons.fallback, private: fit?.private === true };
  });
}
