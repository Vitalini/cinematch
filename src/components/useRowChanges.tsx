'use client';

import { useRef, useState } from 'react';
import { t } from '../i18n/index.ts';
import { saveFailure } from './api-client.ts';
import { messageOf, type CardMessage } from './InlineMessage.tsx';

type Step<T> = { save(): Promise<T>; show(): void };
/** The Undo of a step; `done` is what its save answered. */
type Back<T> = { save(done: T): Promise<unknown>; show(): void };
export type RowChanges = ReturnType<typeof useRowChanges>;

/** The messages of the rows, the rows that left the view, and the changes that can be undone. */
export function useRowChanges() {
  const [messages, setMessages] = useState<ReadonlyMap<string, CardMessage>>(new Map());
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [said, setSaid] = useState<CardMessage | null>(null);
  const busy = useRef(new Set<string>());

  /** An error, or a change with Undo, stays in its row; the end of an undo is only read out. */
  const say = (m: CardMessage, id: string) => {
    setMessages((all) => {
      const next = new Map(all);
      if (m.tone === 'error' || m.onUndo) next.set(id, m);
      else next.delete(id);
      return next;
    });
    if (m.tone !== 'error') setSaid(m);
  };
  const mark = (id: string, isGone: boolean) =>
    setGone((all) => {
      const next = new Set(all);
      if (isGone) next.add(id);
      else next.delete(id);
      return next;
    });

  /** Saves `to`, then shows it with `text` and an Undo that saves `back`. A failure can be sent again. */
  const change = async <T,>(id: string, text: string, to: Step<T>, back?: Back<T>): Promise<void> => {
    if (busy.current.has(id)) return;
    busy.current.add(id);
    try {
      const done = await to.save();
      to.show();
      say(messageOf({ text, onUndo: back && (() => void change(id, t.actions.undoneOnly, { ...back, save: () => back.save(done) })) }), id);
    } catch (err) {
      say(messageOf({ text: t.actions[saveFailure(err)], tone: 'error', onRetry: () => void change(id, text, to, back) }), id);
    } finally {
      busy.current.delete(id);
    }
  };
  /** Takes a row out of its list, and puts it back on Undo. */
  const leave = <T,>(id: string, text: string, save: () => Promise<T>, restore: (done: T) => Promise<unknown>) =>
    void change(id, text, { save, show: () => mark(id, true) }, { save: restore, show: () => mark(id, false) });

  const row = (id: string) => ({ message: messages.get(id), gone: gone.has(id) && messages.has(id) });
  const status = (
    <p className="visually-hidden" role="status" data-testid="lists-status">
      {said && <span key={said.id}>{said.text}</span>}
    </p>
  );
  return { say, mark, change, leave, row, gone, status };
}
