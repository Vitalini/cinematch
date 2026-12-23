/** The key of the status line a failed save shows, in `t.actions`. */
export type SaveFailure = 'failed';

export interface SaveQueue<V> {
  /**
   * Shows `next` for `id` at once and runs `save` after every earlier save has finished, so two
   * saves never run at the same time and the last tap on a title wins. `save` gets the last saved
   * value. `before` is what the title showed before this tap; it is read only the first time the
   * queue sees the title. Resolves to null once saved, or to the failure key. After a failure the
   * title shows its last saved value again, unless a later tap on it is still waiting.
   */
  set(id: string, next: V | null, before: V | null, save: (saved: V | null) => Promise<unknown>): Promise<SaveFailure | null>;
  /** Resolves once every queued save has finished. */
  settled(): Promise<void>;
}

/** A queue of rating saves; `show` puts a value on screen. */
export function createSaveQueue<V>(show: (id: string, value: V | null) => void): SaveQueue<V> {
  const saved = new Map<string, V | null>();
  const waiting = new Map<string, number>();
  let tail: Promise<unknown> = Promise.resolve();

  const set: SaveQueue<V>['set'] = (id, next, before, save) => {
    if (!saved.has(id)) saved.set(id, before);
    waiting.set(id, (waiting.get(id) ?? 0) + 1);
    show(id, next);
    const run = tail.then(async (): Promise<SaveFailure | null> => {
      try {
        await save(saved.get(id) ?? null);
        saved.set(id, next);
        return null;
      } catch {
        if (waiting.get(id) === 1) show(id, saved.get(id) ?? null);
        return 'failed';
      } finally {
        waiting.set(id, waiting.get(id)! - 1);
      }
    });
    tail = run;
    return run;
  };

  return { set, settled: () => tail.then(() => undefined) };
}
