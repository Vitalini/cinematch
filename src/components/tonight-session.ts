/**
 * The last request on Tonight, for this visit. It lives in module memory beside the films already
 * shown (`session-picks.ts`): moving between screens keeps it, a reload or "Reset profile"
 * clears it, and nothing is stored in the browser. Tonight opens folded with this request and asks for
 * its picks, so another screen can open Tonight with a request by keeping one first.
 */
import type { Company, MoodId } from '../engine/types.ts';
import type { Preset } from './tonight-request.ts';
import type { Runtime } from './TonightFilters.tsx';

export type Query = { kind: 'mood'; moodId: MoodId } | { kind: 'text'; text: string };

export interface TonightRequest {
  query: Query;
  runtime: Runtime;
  /** Null: not chosen, so the About you answer decides. */
  company: Company | null;
  /** The preset the company was read against, so the same request goes out before the profile answers. */
  preset: Preset | null;
}

let last: TonightRequest | null = null;

export const lastRequest = (): TonightRequest | null => last;

export function keepRequest(request: TonightRequest) {
  last = request;
}

export function forgetRequest() {
  last = null;
}
