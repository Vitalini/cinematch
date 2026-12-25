/**
 * The films shown in this visit, so one mood does not bring back the films another mood showed.
 * It lives in module memory: moving between screens keeps it, a reload or another profile clears
 * it. Nothing is stored in the browser or sent anywhere but in a request's `exclude`. Only mood
 * requests take part: a typed request or "Films like this" sends no session ids and adds none.
 */
import type { MoodId } from '../engine/types.ts';
import { capExclude, MAX_EXCLUDE, PICKS_K } from './pick-chain.ts';

/** Every film shown for a mood in this visit (all pages and replacements), newest last. */
const shown: Array<{ mood: MoodId; id: string }> = [];
/** Per request key: the session ids its first page sent the first time. */
const firstExclude = new Map<string, readonly string[]>();

/** The mood of a request that takes part, or null. */
export const sessionMood = (body: { moodId?: MoodId; text?: string; seed?: unknown }): MoodId | null => (body.moodId && !body.text && !body.seed ? body.moodId : null);

/**
 * The session ids of request `key` for `mood`. The first time: the films shown for other moods,
 * newest first, as many as fit beside `chainIds` under the API's limit; they are kept, so the same
 * request sends them again and so answers with the same five.
 */
export function sessionIds(key: string, mood: MoodId, chainIds: readonly string[] = []): readonly string[] {
  const kept = firstExclude.get(key);
  if (kept) return kept;
  const taken = new Set(chainIds);
  const ids: string[] = [];
  for (let i = shown.length - 1; i >= 0 && taken.size < MAX_EXCLUDE; i--) {
    const { mood: m, id } = shown[i]!;
    if (m === mood || taken.has(id)) continue;
    taken.add(id);
    ids.push(id);
  }
  firstExclude.set(key, ids);
  return ids;
}

/**
 * Asks for page `index` of a mood request: `chainIds` first, then the session ids, under the API's
 * limit. A first page that comes back short because of the session ids is asked once more without
 * them, and the request sends none from then on.
 */
export async function askForMood<T extends { items: readonly unknown[] }>(key: string, mood: MoodId, index: number, chainIds: readonly string[], ask: (exclude: string[]) => Promise<T>): Promise<T> {
  const session = sessionIds(key, mood, chainIds);
  const answer = await ask(capExclude(chainIds, session));
  if (index > 0 || session.length === 0 || answer.items.length >= PICKS_K) return answer;
  firstExclude.set(key, []);
  return ask(capExclude(chainIds));
}

/** Notes the films a mood's page or replacement showed. */
export function noteShown(mood: MoodId, ids: readonly string[]) {
  for (const id of ids) shown.push({ mood, id });
}

/** Another profile, or none: the visit starts over. */
export function forget() {
  shown.length = 0;
  firstExclude.clear();
}
