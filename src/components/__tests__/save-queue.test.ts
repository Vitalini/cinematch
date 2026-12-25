import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api-client.ts';
import { createSaveQueue } from '../save-queue.ts';
import { noteDeletion } from '../visitor.ts';

/** A save that waits until the test settles it, and records when it started. */
function controlled(log: string[], name: string) {
  let settle!: (ok: boolean) => void;
  const done = new Promise<void>((resolve, reject) => {
    settle = (ok) => (ok ? resolve() : reject(new Error(name)));
  });
  return {
    save: () => {
      log.push(`start ${name}`);
      return done.finally(() => log.push(`end ${name}`));
    },
    settle,
  };
}

function setup() {
  const shown = new Map<string, string | null>();
  const queue = createSaveQueue<string | null>((id, v) => shown.set(id, v));
  return { shown, queue };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => vi.unstubAllGlobals());

describe('the rating save queue', () => {
  it('tells who waits for the saves when a title went back, and not when an earlier failure was already shown', async () => {
    const { queue } = setup();
    expect(await queue.settled()).toBe(true);
    const fail = () => Promise.reject(new Error('offline'));
    queue.set('Q1', 'loved', null, fail);
    queue.set('Q2', 'ok', null, async () => {});
    expect(await queue.settled()).toBe(false);
    expect(await queue.settled()).toBe(true);
    // The later tap on the same title is saved, so nothing is lost.
    queue.set('Q1', 'loved', null, fail);
    queue.set('Q1', 'ok', 'loved', async () => {});
    expect(await queue.settled()).toBe(true);
  });

  it('waits also for a save made while it waits, and tells when that one is lost', async () => {
    const { queue } = setup();
    const log: string[] = [];
    const a = controlled(log, 'Q1');
    queue.set('Q1', 'loved', null, a.save);
    const settled = queue.settled();
    queue.set('Q2', 'ok', null, () => Promise.reject(new Error('offline')));
    a.settle(true);
    expect(await settled).toBe(false);
  });

  it('does not send a save that still waits when the profile is deleted, and sends one made after', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    const { shown, queue } = setup();
    const save = vi.fn(async () => {});
    const waiting = queue.set('Q1', 'loved', null, save);
    noteDeletion();
    expect(await waiting).toBe('failed');
    expect(shown.get('Q1')).toBeNull();
    expect(save).not.toHaveBeenCalled();
    expect(await queue.set('Q1', 'loved', null, save)).toBeNull();
  });

  it('sends two taps on one film in tap order and shows the last one', async () => {
    const { shown, queue } = setup();
    const log: string[] = [];
    const a = controlled(log, 'loved');
    const b = controlled(log, 'ok');
    const first = queue.set('Q1', 'loved', null, a.save);
    const second = queue.set('Q1', 'ok', 'loved', b.save);
    expect(shown.get('Q1')).toBe('ok');
    await tick();
    expect(log).toEqual(['start loved']);
    a.settle(true);
    b.settle(true);
    expect(await first).toBeNull();
    expect(await second).toBeNull();
    expect(log).toEqual(['start loved', 'end loved', 'start ok', 'end ok']);
    expect(shown.get('Q1')).toBe('ok');
  });

  it('puts a film back to its last saved level when its save fails, and returns the message key', async () => {
    const { shown, queue } = setup();
    expect(await queue.set('Q1', 'loved', null, async () => {})).toBeNull();
    const failed = queue.set('Q1', 'not_for_me', 'loved', async () => {
      throw new Error('offline');
    });
    expect(shown.get('Q1')).toBe('not_for_me');
    expect(await failed).toBe('failed');
    expect(shown.get('Q1')).toBe('loved');
  });

  it('names a blocked cookie as the reason of the failure', async () => {
    const { shown, queue } = setup();
    expect(await queue.set('Q1', 'loved', null, () => Promise.reject(new ApiError('cookie_blocked', 'x')))).toBe('cookieBlocked');
    expect(shown.get('Q1')).toBeNull();
  });

  it('goes back to what the film showed before its first tap when that save fails', async () => {
    const { shown, queue } = setup();
    const failed = queue.set('Q1', null, 'ok', async () => {
      throw new Error('offline');
    });
    expect(shown.get('Q1')).toBeNull();
    expect(await failed).toBe('failed');
    expect(shown.get('Q1')).toBe('ok');
  });

  it('keeps a later tap on screen when an earlier save of the same film fails', async () => {
    const { shown, queue } = setup();
    const log: string[] = [];
    const a = controlled(log, 'loved');
    const b = controlled(log, 'ok');
    const first = queue.set('Q1', 'loved', null, a.save);
    const second = queue.set('Q1', 'ok', 'loved', b.save);
    await tick();
    a.settle(false);
    expect(await first).toBe('failed');
    expect(shown.get('Q1')).toBe('ok');
    b.settle(true);
    expect(await second).toBeNull();
    expect(shown.get('Q1')).toBe('ok');
  });

  it('takes a change saved elsewhere, also as the value a later failure goes back to', async () => {
    const { shown, queue } = setup();
    queue.amend('Q1', () => 'unknown');
    expect(shown.has('Q1')).toBe(false);
    await queue.set('Q1', 'loved', null, async () => {});
    const waiting = queue.set('Q1', 'ok', 'loved', () => Promise.reject(new Error('offline')));
    queue.amend('Q1', (v) => `${v}, listed`);
    expect(shown.get('Q1')).toBe('ok');
    await waiting;
    expect(shown.get('Q1')).toBe('loved, listed');
  });

  it('never runs saves of different films at the same time', async () => {
    const { queue } = setup();
    const log: string[] = [];
    const a = controlled(log, 'Q1');
    const b = controlled(log, 'Q2');
    queue.set('Q1', 'loved', null, a.save);
    queue.set('Q2', 'ok', null, b.save);
    await tick();
    expect(log).toEqual(['start Q1']);
    a.settle(false);
    await tick();
    expect(log).toEqual(['start Q1', 'end Q1', 'start Q2']);
    b.settle(true);
    await queue.settled();
    expect(log).toEqual(['start Q1', 'end Q1', 'start Q2', 'end Q2']);
  });

  it('gives a save the last saved value, not the one a failed save showed', async () => {
    const { queue } = setup();
    const seen: Array<string | null> = [];
    const failing = queue.set('Q1', 'loved', null, () => Promise.reject(new Error('offline')));
    const next = queue.set('Q1', 'ok', 'loved', async (saved) => void seen.push(saved));
    await Promise.all([failing, next]);
    await queue.set('Q1', null, 'ok', async (saved) => void seen.push(saved));
    expect(seen).toEqual([null, 'ok']);
  });
});
