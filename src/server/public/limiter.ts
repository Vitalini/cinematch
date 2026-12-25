const WINDOW_MS = 60_000;

export type Verdict = { ok: true } | { ok: false; over: 'caller' | 'total'; retryAfterS: number };

export interface Limiter {
  /** Counts a call of `address`, or says how long it must wait. A refused call counts for nothing. */
  take(address: string): Verdict;
  /** The addresses with a call in the last minute. */
  readonly size: number;
}

/**
 * At most `perCaller` calls of one address and `total` calls of all addresses in any 60 seconds.
 * Only an admitted call is kept, so the total also bounds the memory, and no address can push the
 * window of another one out.
 */
export function createLimiter({ perCaller, total }: { perCaller: number; total: number }): Limiter {
  /** The admitted calls of the last minute, oldest first, and the times of each address. */
  const calls: Array<{ address: string; at: number }> = [];
  const byAddress = new Map<string, number[]>();
  const dropEnded = (now: number) => {
    while (calls[0] && now - calls[0].at >= WINDOW_MS) {
      const { address } = calls.shift()!;
      const times = byAddress.get(address)!;
      times.shift();
      if (!times.length) byAddress.delete(address);
    }
  };
  return {
    take(address) {
      const now = performance.now();
      dropEnded(now);
      const refuse = (over: 'caller' | 'total', oldest: number): Verdict => ({ ok: false, over, retryAfterS: Math.ceil((oldest + WINDOW_MS - now) / 1000) });
      const times = byAddress.get(address) ?? [];
      if (times.length >= perCaller) return refuse('caller', times[0]!);
      if (calls.length >= total) return refuse('total', calls[0]!.at);
      calls.push({ address, at: now });
      times.push(now);
      byAddress.set(address, times);
      return { ok: true };
    },
    get size() {
      dropEnded(performance.now());
      return byAddress.size;
    },
  };
}
