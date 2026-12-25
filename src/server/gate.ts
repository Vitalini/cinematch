/**
 * The maintenance gate: API requests in flight are counted, and while the database is swapped
 * (a restore) new requests answer 503 `maintenance` instead of reaching a closed client.
 * Process-wide on `globalThis`, beside the runtime.
 */
interface GateState {
  inFlight: number;
  down: boolean;
  drained: Array<() => void>;
}

const state: GateState = ((globalThis as Record<symbol, GateState>)[Symbol.for('cinematch.gate')] ??= { inFlight: 0, down: false, drained: [] });

export const DRAIN_TIMEOUT_MS = 15_000;

export const maintenance = () => state.down;

export const maintenanceResponse = () =>
  new Response(JSON.stringify({ error: { code: 'maintenance', message: 'The database is being restored. Try again in a moment.' } }), {
    status: 503,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'retry-after': '5' },
  });

/** Runs a request handler, or the part of one that reads the database, inside the count; answers 503 while the gate is down. */
export async function gated<T>(run: () => Promise<T>): Promise<T | Response> {
  if (state.down) return maintenanceResponse();
  state.inFlight++;
  try {
    return await run();
  } finally {
    state.inFlight--;
    if (state.inFlight === 0) for (const wake of state.drained.splice(0)) wake();
  }
}

/**
 * Raises the gate, waits until no request is in flight, runs `fn`, then lowers the gate. When the
 * requests do not finish within `timeoutMs`, the gate is lowered and `fn` never runs.
 */
export async function behindGate<T>(fn: () => Promise<T>, timeoutMs = DRAIN_TIMEOUT_MS): Promise<T> {
  if (state.down) throw new Error('Another database swap is in progress.');
  state.down = true;
  try {
    if (state.inFlight > 0) {
      let timer: NodeJS.Timeout | undefined;
      const drained = await Promise.race([
        new Promise<boolean>((resolve) => state.drained.push(() => resolve(true))),
        new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(false), timeoutMs))),
      ]);
      clearTimeout(timer);
      if (!drained) throw new Error(`Requests still running after ${Math.round(timeoutMs / 1000)} s; the swap was cancelled.`);
    }
    return await fn();
  } finally {
    state.down = false;
    state.drained.length = 0;
  }
}
