'use client';

import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { formatDuration, t } from '../i18n/index.ts';
import type { AboutYou } from '../server/about-answers.ts';
import type { Stats } from '../server/stats.ts';
import { aboutShort } from './about-sentence.ts';
import { api, isAbort } from './api-client.ts';
import { Badges, BadgesLoading, type Badge } from './Badges.tsx';
import { fetchLists } from './feedback-client.ts';
import { LinkRow } from './LinkRow.tsx';
import { LOAD_LIMIT_MS, LOAD_SLOW_MS, LoadError, loadErrorText, SlowNote, useSlow } from './LoadState.tsx';
import { ThemeControl } from './ThemeControl.tsx';

/** What the rows and the first number show. */
interface Known {
  rated: number;
  hidden: number;
  birthYear: number | null;
  about: AboutYou | null;
}
export type Load<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T };

const loadKnown = async (signal: AbortSignal): Promise<Known> => {
  const [lists, profile] = await Promise.all([
    fetchLists(signal, LOAD_LIMIT_MS),
    api<{ marked: number; birthYear: number | null; about: AboutYou | null }>('/api/v1/profile', { signal, timeoutMs: LOAD_LIMIT_MS }),
  ]);
  return { rated: profile.marked, hidden: lists.hidden.length, birthYear: profile.birthYear, about: profile.about };
};
const loadStats = (signal: AbortSignal) => api<Stats>('/api/v1/stats', { signal, timeoutMs: LOAD_LIMIT_MS });
const loadBadges = (signal: AbortSignal) => api<Badge[]>('/api/v1/badges', { signal, timeoutMs: LOAD_LIMIT_MS });

/** One request of the screen and its retry. `request` keeps its identity between renders. */
function useLoad<T>(request: (signal: AbortSignal) => Promise<T>, failed: string): [Load<T>, () => void] {
  const [load, setLoad] = useState<Load<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    request(ctrl.signal)
      .then((data) => !ctrl.signal.aborted && setLoad({ status: 'ready', data }))
      .catch((err) => !ctrl.signal.aborted && !isAbort(err) && setLoad({ status: 'error', message: loadErrorText(err, failed) }));
    return () => ctrl.abort();
  }, [request, failed, attempt]);
  const retry = useCallback(() => {
    setLoad({ status: 'loading' });
    setAttempt((a) => a + 1);
  }, []);
  return [load, retry];
}

/**
 * The You screen: the numbers and the badges, what CineMatch knows about the viewer, and the
 * settings. The rows and the link to the stats are links from the first paint. Each number and the
 * badges wait for their own request, in the place they will take.
 */
export function You() {
  const [known, retryKnown] = useLoad(loadKnown, t.you.error);
  const [stats, retryStats] = useLoad(loadStats, t.stats.error);
  const [badges, retryBadges] = useLoad(loadBadges, t.badges.error);
  const slow = useSlow(known.status === 'loading' ? known : null, LOAD_SLOW_MS);

  const value = (of: (known: Known) => string) => (known.status === 'ready' ? of(known.data) : known.status === 'loading' ? t.you.loadingValue : t.you.failedValue);
  return (
    <div className="you" data-testid="you" data-state={known.status}>
      <div className="you-summary">
        <div className="you-count">
          <Link className="link-button" href="/stats">
            {t.you.stats}
            <ArrowRight className="icon" aria-hidden="true" />
          </Link>
          <YouMetrics rated={known.status === 'ready' ? { status: 'ready', data: known.data.rated } : known} stats={stats} />
          <div role="status">
            {known.status === 'loading' && <p className="visually-hidden">{t.you.loading}</p>}
            {slow && <SlowNote />}
          </div>
          {known.status === 'error' && <LoadError testId="you-error" message={known.message} onRetry={retryKnown} />}
          {stats.status === 'error' && <LoadError testId="you-stats-error" message={stats.message} onRetry={retryStats} />}
        </div>
        {badges.status === 'ready' ? (
          <Badges badges={badges.data} />
        ) : badges.status === 'loading' ? (
          <BadgesLoading />
        ) : (
          <LoadError testId="you-badges-error" message={badges.message} onRetry={retryBadges} />
        )}
      </div>
      <div className="you-lists">
        <section aria-labelledby="you-knows">
          <h2 className="section-title" id="you-knows">
            {t.you.knows}
          </h2>
          <ul className="link-rows">
            <LinkRow href="/onboarding?about=edit" name={t.you.about} value={value((k) => aboutShort(k.birthYear, k.about))} long testId="you-about" />
            <LinkRow href="/you/hidden" name={t.hidden.title} value={value((k) => t.you.hidden(k.hidden))} testId="you-hidden" />
            <LinkRow href="/you/data" name={t.reset.title} value={t.you.data} testId="you-data" />
          </ul>
        </section>
        <section aria-labelledby="you-settings">
          <h2 className="section-title" id="you-settings">
            {t.you.settings}
          </h2>
          <ul className="link-rows">
            <li className="you-theme">
              <ThemeControl />
            </li>
            <LinkRow href="/about" name={t.about.title} value={t.you.aboutApp} testId="you-app" />
          </ul>
        </section>
      </div>
    </div>
  );
}

/** The three numbers. A time that leaves titles out is not shown here: the stats screen says which. */
export function YouMetrics({ rated, stats }: { rated: Load<number>; stats: Load<Stats> }) {
  const time = stats.status === 'ready' ? stats.data.time : null;
  return (
    <dl className="you-metrics num">
      <Metric label={t.you.rated} load={rated} testId="you-rated">
        {(n) => n.toLocaleString('en')}
      </Metric>
      <Metric label={t.you.loved} load={stats} testId="you-loved">
        {(s) => s.levels.films.loved.toLocaleString('en')}
      </Metric>
      {!(time && (time.filmsMissingRuntime > 0 || time.seriesMissingTime > 0)) && (
        <Metric label={t.stats.time} load={stats} testId="you-time">
          {(s) => (
            <>
              {s.time.estimated && <span className="stat-about">{t.stats.about} </span>}
              {formatDuration(s.time.totalMinutes)}
            </>
          )}
        </Metric>
      )}
    </dl>
  );
}

/** A number over its name: a blank of the same height while it loads, a dash when it did not. */
function Metric<T>({ label, load, testId, children }: { label: string; load: Load<T>; testId: string; children(data: T): ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd data-testid={testId}>
        {load.status === 'ready' ? (
          children(load.data)
        ) : load.status === 'loading' ? (
          '\u00a0'
        ) : (
          <>
            <span aria-hidden="true">–</span>
            <span className="visually-hidden">{t.you.failedValue}</span>
          </>
        )}
      </dd>
    </div>
  );
}
