'use client';

import { EyeOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n/index.ts';
import { isAbort, saveFailure } from './api-client.ts';
import { fetchLists, newTapId, sendMark, undoTap, type ListEntry } from './feedback-client.ts';
import { filmFacts } from './film-label.ts';
import { FilmArt } from './FilmArt.tsx';
import { InlineMessage, messageOf, type CardMessage } from './InlineMessage.tsx';
import { LOAD_LIMIT_MS, LOAD_SLOW_MS, LoadError, loadErrorText, SlowNote, useSlow } from './LoadState.tsx';

type Load = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; films: ListEntry[] };

/** The films behind "Hide this film". A film shown again keeps its row, with Undo, until the next visit. */
export function HiddenFilms() {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [said, setSaid] = useState('');
  const slow = useSlow(load.status === 'loading' ? load : null, LOAD_SLOW_MS);
  useEffect(() => {
    const ctrl = new AbortController();
    fetchLists(ctrl.signal, LOAD_LIMIT_MS)
      .then((lists) => setLoad({ status: 'ready', films: lists.hidden }))
      .catch((err) => !isAbort(err) && setLoad({ status: 'error', message: loadErrorText(err, t.hidden.error) }));
    return () => ctrl.abort();
  }, [attempt]);

  if (load.status === 'loading')
    return (
      <div role="status" data-loading>
        <p className="note">{t.hidden.loading}</p>
        {slow && <SlowNote />}
      </div>
    );
  if (load.status === 'error')
    return (
      <LoadError
        testId="hidden-error"
        message={load.message}
        onRetry={() => {
          setLoad({ status: 'loading' });
          setAttempt((a) => a + 1);
        }}
      />
    );
  if (load.films.length === 0)
    return (
      <div className="state" data-testid="hidden-empty">
        <EyeOff className="state-icon" aria-hidden="true" />
        <p>{t.hidden.empty}</p>
      </div>
    );
  return (
    <>
      <ul className="film-rows film-rows-crops" data-testid="hidden">
        {load.films.map((entry) => (
          <HiddenRow key={entry.film.id} film={entry.film} say={setSaid} />
        ))}
      </ul>
      <p className="visually-hidden" role="status" data-testid="hidden-status">
        {said}
      </p>
    </>
  );
}

function HiddenRow({ film, say }: { film: ListEntry['film']; say(text: string): void }) {
  const [hidden, setHidden] = useState(true);
  const [failed, setFailed] = useState<CardMessage | null>(null);
  const busy = useRef(false);
  const actions = useRef<HTMLDivElement>(null);
  const changed = useRef(false);
  // The pressed button is gone after a change: the focus goes to the one that took its place.
  useEffect(() => {
    if (changed.current) actions.current?.querySelector('button')?.focus();
    changed.current = false;
  }, [hidden, failed]);

  /** The tap on "Show again". It keeps its id when it is sent again, and its Undo names it. */
  const tap = useRef('');
  const setTo = async (next: boolean, again = false) => {
    if (busy.current) return;
    busy.current = true;
    try {
      if (!next && !again) tap.current = newTapId();
      await (next ? undoTap(tap.current) : sendMark(film.id, { list: 'hidden' }, tap.current));
      setHidden(next);
      setFailed(null);
      say(next ? t.actions.hidden(film.title) : t.hidden.shown(film.title));
    } catch (err) {
      setFailed(messageOf({ text: t.actions[saveFailure(err)], tone: 'error' as const, onRetry: () => void setTo(next, true) }));
    } finally {
      changed.current = true;
      busy.current = false;
    }
  };
  return (
    <li className="film-row film-row-head" data-testid="hidden-film">
      <div className="film-row-main">
        <div className="film-row-crop">
          <FilmArt film={film} size="thumb" />
        </div>
        <div className="film-row-text">
          <h2 className="film-row-title">{film.title}</h2>
          <p className="film-row-meta">{filmFacts(film)}</p>
        </div>
      </div>
      <div ref={actions}>
        {failed ? (
          <InlineMessage message={failed} />
        ) : hidden ? (
          <button type="button" className="button button-ghost button-small film-row-action" aria-label={t.hidden.showAgainLabel(film.title)} onClick={() => void setTo(false)}>
            {t.hidden.showAgain}
          </button>
        ) : (
          <InlineMessage message={{ id: 0, text: t.hidden.canComeBack, onUndo: () => void setTo(true) }} />
        )}
      </div>
    </li>
  );
}
