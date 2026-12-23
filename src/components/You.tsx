'use client';

import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { t } from '../i18n/index.ts';
import type { AboutYou } from '../server/about-answers.ts';
import { aboutShort } from './about-sentence.ts';
import { api, isAbort } from './api-client.ts';
import { fetchLists } from './feedback-client.ts';
import { LOAD_LIMIT_MS, LOAD_SLOW_MS, LoadError, loadErrorText, SlowNote, useSlow } from './LoadState.tsx';
import { ThemeControl } from './ThemeControl.tsx';

/** What the rows show as their present values. */
interface Known {
  rated: number;
  hidden: number;
  birthYear: number | null;
  about: AboutYou | null;
}
type Load = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; known: Known };

const loadKnown = async (signal: AbortSignal): Promise<Known> => {
  const [lists, profile] = await Promise.all([
    fetchLists(signal, LOAD_LIMIT_MS),
    api<{ marked: number; birthYear: number | null; about: AboutYou | null }>('/api/v1/profile', { signal, timeoutMs: LOAD_LIMIT_MS }),
  ]);
  return { rated: profile.marked, hidden: lists.hidden.length, birthYear: profile.birthYear, about: profile.about };
};

/**
 * The You screen: what CineMatch knows about the viewer, and the settings. The rows are links from
 * the first paint; only their values wait for the profile.
 */
export function You() {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const slow = useSlow(load.status === 'loading' ? load : null, LOAD_SLOW_MS);
  useEffect(() => {
    const ctrl = new AbortController();
    loadKnown(ctrl.signal)
      .then((known) => setLoad({ status: 'ready', known }))
      .catch((err) => !isAbort(err) && setLoad({ status: 'error', message: loadErrorText(err, t.you.error) }));
    return () => ctrl.abort();
  }, [attempt]);

  const value = (of: (known: Known) => string) => (load.status === 'ready' ? of(load.known) : load.status === 'loading' ? t.you.loadingValue : t.you.failedValue);
  return (
    <div className="you" data-testid="you" data-state={load.status}>
      <div className="you-count">
        {load.status === 'error' ? (
          <LoadError
            testId="you-error"
            message={load.message}
            onRetry={() => {
              setLoad({ status: 'loading' });
              setAttempt((a) => a + 1);
            }}
          />
        ) : (
          <div role="status">
            <p data-testid="you-rated">{load.status === 'ready' ? t.you.rated(load.known.rated) : t.you.loading}</p>
            {slow && <SlowNote />}
          </div>
        )}
        <Link className="link-button" href="/stats">
          {t.you.stats}
        </Link>
      </div>
      <section aria-labelledby="you-knows">
        <h2 className="section-title" id="you-knows">
          {t.you.knows}
        </h2>
        <ul className="you-rows">
          <Row href="/onboarding?about=edit" name={t.you.about} value={value((k) => aboutShort(k.birthYear, k.about))} testId="you-about" />
          <Row href="/you/hidden" name={t.hidden.title} value={value((k) => t.you.hidden(k.hidden))} testId="you-hidden" />
          <Row href="/you/data" name={t.reset.title} value={t.you.data} testId="you-data" />
        </ul>
      </section>
      <section aria-labelledby="you-settings">
        <h2 className="section-title" id="you-settings">
          {t.you.settings}
        </h2>
        <ul className="you-rows">
          <li className="you-theme">
            <ThemeControl />
          </li>
          <Row href="/about" name={t.about.title} value={t.you.aboutApp} testId="you-app" />
        </ul>
      </section>
    </div>
  );
}

function Row({ href, name, value, testId }: { href: string; name: string; value: string; testId: string }) {
  return (
    <li>
      <Link className="you-row" href={href} data-testid={testId}>
        <span className="you-row-text">
          <span className="you-row-name">{name}</span>
          <span className="you-row-value">{value}</span>
        </span>
        <ChevronRight className="icon" aria-hidden="true" />
      </Link>
    </li>
  );
}
