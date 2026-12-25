import { assertNotDeletedSince, saveFailure, type SaveFailure } from './api-client.ts';
import { lastDeletion } from './visitor.ts';

export interface SaveQueue<V> {
  /**
   * Shows `next` for `id` at once and runs `save` after every earlier save has finished, so two
   * saves never run at the same time and the last tap on a title wins. `save` gets the last saved
   * value. `before` is what the title showed before this tap; it is read only the first time the
   * queue sees the title. Resolves to null once saved, or to the failure key. After a failure the
   * title shows its last saved value again, unless a later tap on it is still waiting. A save that
   * still waits when the person deletes the profile is not sent, and fails.
   */
  set(id: string, next: V, before: V, save: (saved: V) => Promise<unknown>): Promise<SaveFailure | null>;
  /** Changes the saved value of a title that the queue knows, after a save made elsewhere. */
  amend(id: string, change: (saved: V) => V): void;
  /** Resolves once no save is left, also of taps made while it waits: false when a title went back to its last saved value meanwhile. */
  settled(): Promise<boolean>;
}

/** A queue of rating saves; `show` puts a value on screen. */
export function createSaveQueue<V>(show: (id: string, value: V) => void): SaveQueue<V> {
  const saved = new Map<string, V>();
  const waiting = new Map<string, number>();
  let tail: Promise<unknown> = Promise.resolve();
  let lost = 0;

  /** While a later tap waits, its value stays on screen. */
  const showSaved = (id: string) => {
    if (!waiting.get(id)) show(id, saved.get(id)!);
  };
  const set: SaveQueue<V>['set'] = (id, next, before, save) => {
    if (!saved.has(id)) saved.set(id, before);
    waiting.set(id, (waiting.get(id) ?? 0) + 1);
    show(id, next);
    const deletion = lastDeletion();
    const run = tail.then(async (): Promise<SaveFailure | null> => {
      try {
        assertNotDeletedSince(deletion);
        await save(saved.get(id)!);
        saved.set(id, next);
        return null;
      } catch (err) {
        if (waiting.get(id) === 1) lost++;
        return saveFailure(err);
      } finally {
        waiting.set(id, waiting.get(id)! - 1);
        showSaved(id);
      }
    });
    tail = run;
    return run;
  };

  const amend: SaveQueue<V>['amend'] = (id, change) => {
    if (!saved.has(id)) return;
    saved.set(id, change(saved.get(id)!));
    showSaved(id);
  };

  const settled = async () => {
    const before = lost;
    let last;
    do {
      last = tail;
      await last;
    } while (last !== tail);
    return lost === before;
  };
  return { set, amend, settled };
}
