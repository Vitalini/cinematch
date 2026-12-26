import { ArrowUpRight } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../i18n/index.ts';
import type { FilmWatch, WatchAnswer } from '../server/watch.ts';
import { api, ApiError, isAbort } from './api-client.ts';
import { LOAD_LIMIT_MS } from './LoadState.tsx';
import { chooseWatchRegion, regionName, useWatchRegion, watchRegions } from './watch-region.ts';

const KINDS = ['stream', 'rent', 'buy'] as const;

/** What the server said about one region. `none`: it may show nothing about this film. */
type Answer = { region: string } & ({ status: 'done'; watch: FilmWatch } | { status: 'none' | 'failed' });

/** Asks for the services once the section is on the screen: the details of a closed card ask for nothing. */
function useWatch(filmId: string, region: string | null, seen: boolean) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!region || !seen) return;
    const ctrl = new AbortController();
    api<WatchAnswer>(`/api/v1/films/${filmId}/watch?region=${region}`, { signal: ctrl.signal, timeoutMs: LOAD_LIMIT_MS })
      .then(({ watch }) => setAnswer(watch ? { region, status: 'done', watch } : { region, status: 'none' }))
      .catch((err: unknown) => {
        if (!isAbort(err)) setAnswer({ region, status: err instanceof ApiError && err.code === 'unknown_film' ? 'none' : 'failed' });
      });
    return () => ctrl.abort();
  }, [filmId, region, seen, attempt]);
  const retry = () => {
    setAnswer(null);
    setAttempt((n) => n + 1);
  };
  return { answer: answer?.region === region ? answer : null, retry };
}

/**
 * The services that show a film in the region this browser keeps. Without a region it only asks for
 * one. The place of the answer is there before the answer, so nothing under it moves. Every state
 * that names a service also names JustWatch.
 */
export function WhereToWatch({ film }: { film: { id: string; title: string } }) {
  const id = useId();
  const box = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(false);
  const region = useWatchRegion();
  const { answer, retry } = useWatch(film.id, region, seen);

  useEffect(() => {
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: '200px 0px' });
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  if (answer?.status === 'none') return null;
  // The long list of names comes with the screen: a page can hold many closed cards.
  const regions = seen ? watchRegions() : region ? [{ code: region, name: regionName(region) }] : [];
  return (
    <section ref={box} className="detail-section" aria-labelledby={`${id}-title`} data-testid="where-to-watch">
      <h4 className="detail-title" id={`${id}-title`}>
        {t.watch.title}
      </h4>
      <div className="watch-region">
        <label htmlFor={`${id}-region`}>{region ? t.watch.changeRegion : t.watch.chooseRegion}</label>
        <select id={`${id}-region`} className="select" value={region ?? ''} onChange={(e) => chooseWatchRegion(e.target.value)}>
          {!region && <option value="">{t.watch.noRegion}</option>}
          {regions.map(({ code, name }) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      </div>
      {region && (
        <div className="watch-answer" aria-live="polite" aria-busy={!answer} data-testid="watch-answer">
          {!answer && <p className="note">{t.watch.loading}</p>}
          {answer?.status === 'failed' && (
            <>
              <p className="note">{t.watch.failed}</p>
              <button type="button" className="link-button" onClick={retry}>
                {t.tonight.retry}
              </button>
            </>
          )}
          {answer?.status === 'done' && <Services key={region} watch={answer.watch} title={film.title} />}
        </div>
      )}
    </section>
  );
}

function Services({ watch, title }: { watch: FilmWatch; title: string }) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const [all, setAll] = useState(false);
  const kinds = KINDS.filter((kind) => watch[kind].length > 0);

  useLayoutEffect(() => {
    if (all || !list.current) return;
    const el = list.current;
    const observer = new ResizeObserver(() => setLong(el.scrollHeight > el.clientHeight + 1));
    observer.observe(el);
    return () => observer.disconnect();
  }, [all]);

  const credit = watch.link ? (
    <a href={watch.link} target="_blank" rel="noopener noreferrer" aria-label={t.watch.creditLink(title, regionName(watch.region))}>
      {t.watch.credit}
      <ArrowUpRight className="icon" aria-hidden="true" />
    </a>
  ) : (
    <span>{t.watch.credit}</span>
  );
  return (
    <>
      {kinds.length === 0 ? (
        <p>
          {t.watch.none(regionName(watch.region))} {t.watch.checked(watch.checked)}
        </p>
      ) : (
        <>
          <div ref={list} id={id} className="watch-services" data-all={all || undefined}>
            {kinds.map((kind) => (
              <p key={kind}>
                <strong>{t.watch.kinds[kind]}</strong> {watch[kind].join(', ')}
              </p>
            ))}
          </div>
          <div className="watch-day">
            <span className="note">{t.watch.checked(watch.checked)}</span>
            {long && (
              <button type="button" className="link-button" aria-expanded={all} aria-controls={id} onClick={() => setAll(!all)}>
                {all ? t.watch.fewer : t.watch.all}
              </button>
            )}
          </div>
        </>
      )}
      <p className="watch-credit" data-testid="watch-credit">
        {credit}
      </p>
    </>
  );
}
