/** The most time one call may work. It is checked before each query, so a running query ends first. */
const WORK_MS = 10_000;

/** The call reached its deadline or its caller hung up: no further query starts. */
export class WorkStopped extends Error {}

/** The work of one call: when it must stop, and the rest it owes the database. */
export interface Work {
  /** Runs one step, unless the call must stop. */
  step<T>(run: () => Promise<T>): Promise<T>;
  /** A step, then a rest as long as the step took. */
  pacedStep<T>(run: () => Promise<T>): Promise<T>;
  /**
   * Lets no further step start and waits for the ones that run. Resolves to the time the database
   * still needs, so that the rests are as long as the work.
   */
  end(): Promise<number>;
}

export function startWork(signal: AbortSignal): Work {
  const started = performance.now();
  const steps = new Set<Promise<unknown>>();
  let rested = 0;
  let ended = false;
  const work: Work = {
    async step(run) {
      if (ended || signal.aborted || performance.now() - started >= WORK_MS) throw new WorkStopped();
      const running = run();
      steps.add(running);
      try {
        return await running;
      } finally {
        steps.delete(running);
      }
    },
    async pacedStep(run) {
      const from = performance.now();
      const result = await work.step(run);
      const restFrom = performance.now();
      await new Promise((resolve) => setTimeout(resolve, restFrom - from));
      rested += performance.now() - restFrom;
      return result;
    },
    async end() {
      ended = true;
      while (steps.size) await Promise.allSettled(steps);
      const worked = performance.now() - started - rested;
      return Math.max(0, worked - rested);
    },
  };
  return work;
}
