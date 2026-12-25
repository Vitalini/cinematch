export interface SlotLimits {
  /** Calls that run at the same time. */
  running: number;
  /** Calls that wait for a place; the next one is refused. */
  waiting: number;
  waitMs: number;
  /** One address runs at most one call and waits with at most one more, so it cannot fill the queue. */
  fair: boolean;
}

/** Gives the place back, after `restMs` when the call owes the database a rest. */
export type Leave = (restMs?: number) => void;

export interface Slot {
  /** Waits for a place. Null when the queue is full, the wait is over or the caller hung up. */
  enter(address: string, signal: AbortSignal): Promise<Leave | null>;
}

interface Waiter {
  address: string;
  start(): void;
}

/** A place to work in, with a short queue. The oldest waiting call goes first. */
export function createSlot({ running: places, waiting, waitMs, fair }: SlotLimits): Slot {
  const running: string[] = [];
  const queue: Waiter[] = [];
  const mayRun = (address: string) => running.length < places && !(fair && running.includes(address));

  function take(address: string): Leave {
    running.push(address);
    const free = () => {
      running.splice(running.indexOf(address), 1);
      const next = queue.find((w) => mayRun(w.address));
      if (next) next.start();
    };
    return (restMs = 0) => void (restMs > 0 ? setTimeout(free, restMs) : free());
  }

  return {
    async enter(address, signal) {
      if (signal.aborted) return null;
      if (mayRun(address)) return take(address);
      if (queue.length >= waiting || (fair && queue.some((w) => w.address === address))) return null;
      return new Promise((resolve) => {
        const settle = (leave: Leave | null) => {
          clearTimeout(timer);
          signal.removeEventListener('abort', giveUp);
          queue.splice(queue.indexOf(waiter), 1);
          resolve(leave);
        };
        const giveUp = () => settle(null);
        const waiter: Waiter = { address, start: () => settle(take(address)) };
        const timer = setTimeout(giveUp, waitMs);
        signal.addEventListener('abort', giveUp);
        queue.push(waiter);
      });
    },
  };
}
