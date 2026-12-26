import { assertNotDeletedSince, saveFailure, type SaveFailure } from './api-client.ts';
import { lastDeletion } from './visitor.ts';

/** The last save of the page: the queues of all its lists send in one order, so two of them cannot turn round two taps on a title. */
let tail: Promise<unknown> = Promise.resolve();

export interface SaveQueue<V> {
  /**
   * Shows `next` for `id` at once (without one the title keeps what it shows) and runs `save` after every earlier save has finished, so two
   * saves never run at the same time and the last tap on a title wins. `save` gets the last saved
   * value and gives the one that is saved now, which the title then shows. `before` is what the
   * title showed before this tap; it is read only the first time the queue sees the title. Resolves
   * to null once saved, or to the failure key. After a failure the title shows its last saved value
   * again, unless a later tap on it is still waiting. A save that still waits when the person
   * deletes the profile is not sent, and fails.
   */
  set(id: string, next: V | undefined, before: V, save: (saved: V) => Promise<V>): Promise<SaveFailure | null>;
  /** Resolves once no save is left, also of taps made while it waits: false when a title went back to its last saved value meanwhile. */
  settled(): Promise<boolean>;
  /** Forgets the titles that no save waits for, and names them: their values are about to be read from the server again. */
  forget(): ReadonlySet<string>;
}

/** A queue of saves; `show` puts a value on screen. */
export function createSaveQueue<V>(show: (id: string, value: V) => void): SaveQueue<V> {
  const saved = new Map<string, V>();
  const waiting = new Map<string, number>();
  let lost = 0;

  const set: SaveQueue<V>['set'] = (id, next, before, save) => {
    if (!saved.has(id)) saved.set(id, before);
    waiting.set(id, (waiting.get(id) ?? 0) + 1);
    if (next !== undefined) show(id, next);
    const deletion = lastDeletion();
    const run = tail.then(async (): Promise<SaveFailure | null> => {
      try {
        assertNotDeletedSince(deletion);
        saved.set(id, await save(saved.get(id)!));
        return null;
      } catch (err) {
        if (waiting.get(id) === 1) lost++;
        return saveFailure(err);
      } finally {
        waiting.set(id, waiting.get(id)! - 1);
        // While a later tap waits, its value stays on screen.
        if (!waiting.get(id)) show(id, saved.get(id)!);
      }
    });
    tail = run;
    return run;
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
  const forget = () => {
    const known = new Set([...saved.keys()].filter((id) => !waiting.get(id)));
    for (const id of known) saved.delete(id);
    return known;
  };
  return { set, settled, forget };
}
