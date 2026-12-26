'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { joinWords, t } from '../i18n/index.ts';
import { ratingLevel } from '../server/rating.ts';
import { api, mayBeStored } from './api-client.ts';
import { fetchLists, type ProfileListsData } from './feedback-client.ts';
import { forgetProfile } from './forget-visit.ts';
import { loadAfresh, takeNote } from './fresh-page.ts';
import { LOAD_LIMIT_MS } from './LoadState.tsx';
import { noteDeletion } from './visitor.ts';

type Step = 'idle' | 'confirm' | 'working' | 'done' | 'failed';

/** Names what a deletion takes, with the counts that are not zero. */
export function deletionText({ history, series, watchlist, hidden }: Pick<ProfileListsData, 'history' | 'series' | 'watchlist' | 'hidden'>): string {
  const r = t.reset;
  const ratings = history.filter((e) => ratingLevel(e.kind, e.rating)).length + series.filter((e) => e.rating != null).length;
  const counts = [ratings > 0 && r.ratings(ratings), watchlist.length > 0 && r.saved(watchlist.length), hidden.length > 0 && r.hidden(hidden.length)].filter((c): c is string => !!c);
  return counts.length > 0 ? r.confirmNamed(joinWords([...counts, r.rest])) : r.confirmBody;
}

/**
 * Deletes the profile after a confirmation on the page that names what goes. A deletion also
 * makes this browser forget what it kept of the profile (`forgetProfile`) and loads the page again,
 * also after a lost answer.
 */
export function ResetProfile() {
  const [step, setStep] = useState<Step>('idle');
  /** What a deletion takes; the general wording stands until the lists answer, or when they do not. */
  const [body, setBody] = useState<string>(t.reset.confirmBody);
  const root = useRef<HTMLElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    const ctrl = new AbortController();
    fetchLists(ctrl.signal, LOAD_LIMIT_MS)
      .then((lists) => setBody(deletionText(lists)))
      .catch(() => {});
    return () => ctrl.abort();
  }, []);
  // How the deletion before this page load ended.
  useEffect(() => {
    const ended = takeNote();
    if (ended === 'done' || ended === 'failed') go(ended);
  }, []);
  // Every step replaces the pressed button: the focus goes to what took its place.
  useEffect(() => {
    if (moved.current && step !== 'working') root.current?.querySelector<HTMLElement>('[data-focus]')?.focus();
  }, [step]);
  const go = (next: Step) => {
    moved.current = true;
    setStep(next);
  };

  const remove = async () => {
    go('working');
    // Before the request: a save made earlier, here or in another tab, then starts no new profile.
    const takeBack = noteDeletion();
    try {
      await api('/api/v1/profile', { method: 'DELETE' });
    } catch (err) {
      // After a lost answer the profile may be gone, so the mark stays.
      if (!mayBeStored(err)) {
        takeBack();
        return go('failed');
      }
      forgetProfile();
      return loadAfresh(undefined, 'failed');
    }
    forgetProfile();
    await loadAfresh(undefined, 'done');
  };

  const working = step === 'working';
  return (
    <section className="reset" aria-labelledby="data-title" data-testid="reset" ref={root}>
      {step === 'confirm' || working ? (
        <div className="confirm" role="alertdialog" aria-labelledby="reset-confirm-title" aria-describedby="reset-confirm-body">
          <h2 className="section-title" id="reset-confirm-title">
            {t.reset.confirmTitle}
          </h2>
          <p id="reset-confirm-body">{body}</p>
          <div className="banner-actions">
            <button type="button" className="button button-danger" disabled={working} onClick={() => void remove()} data-focus>
              {working ? t.reset.working : t.reset.action}
            </button>
            <button type="button" className="button button-ghost" disabled={working} onClick={() => go('idle')}>
              {t.reset.cancel}
            </button>
          </div>
        </div>
      ) : (
        step !== 'done' && (
          <div className="banner-actions">
            <button type="button" className="button button-ghost" onClick={() => go('confirm')} data-focus>
              {t.reset.action}
            </button>
          </div>
        )
      )}
      <div role="status">
        {step === 'done' && <p>{t.reset.done}</p>}
        {step === 'failed' && <p className="note note-error">{t.reset.failed}</p>}
      </div>
      {step === 'done' && (
        <Link className="link-button" href="/" data-focus>
          {t.notFound.home}
        </Link>
      )}
    </section>
  );
}
