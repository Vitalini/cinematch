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

/** Asks for the services each time the section comes on the screen (`visits`): a closed card asks for nothing, and one opened again does not keep an answer past its last day. */
function useWatch(filmId: string, region: string | null, visits: number) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!region || !visits) return;
    const ctrl = new AbortController();
    api<WatchAnswer>(`/api/v1/films/${filmId}/watch?region=${region}`, { signal: ctrl.signal, timeoutMs: LOAD_LIMIT_MS })
      .then(({ watch }) => setAnswer(watch ? { region, status: 'done', watch } : { region, status: 'none' }))
      .catch((err: unknown) => {
        if (!isAbort(err)) setAnswer({ region, status: err instanceof ApiError && err.code === 'unknown_film' ? 'none' : 'failed' });
      });
    return () => ctrl.abort();
  }, [filmId, region, visits, attempt]);
  const retry = () => {
    setAnswer(null);
    setAttempt((n) => n + 1);
  };
  return { answer: answer?.region === region ? answer : null, retry };
}

/**
 * The services that show a film in the region a person chose, else in the one the browser names.
 * Without a region it only asks for one. The place of the answer is there before the answer, so nothing under it moves. Every state
 * that names a service also names JustWatch.
 */
export function WhereToWatch({ film }: { film: { id: string; title: string } }) {
  const id = useId();
  const box = useRef<HTMLElement>(null);
  const [visits, setVisits] = useState(0);
  const { region, chosen } = useWatchRegion();
  const { answer, retry } = useWatch(film.id, region, visits);

  useEffect(() => {
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setVisits((n) => n + 1), { rootMargin: '200px 0px' });
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  if (answer?.status === 'none') return null;
  // The long list of names comes with the screen: a page can hold many closed cards.
  const regions = visits ? watchRegions() : region ? [{ code: region, name: regionName(region) }] : [];
  return (
    <section ref={box} className="detail-section" aria-labelledby={`${id}-title`} data-testid="where-to-watch">
      <h4 className="detail-title" id={`${id}-title`}>
        {t.watch.title}
      </h4>
      <div className="watch-region">
        <label htmlFor={`${id}-region`}>{chosen ? t.watch.changeRegion : region ? t.watch.browserRegion : t.watch.chooseRegion}</label>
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
  const services = KINDS.flatMap((kind) => watch[kind].map((name, i) => ({ kind, name, first: i === 0 }))).map((s, at) => ({ ...s, at }));
  /** How many services end over the cut; the others are out of sight, not half in it. The cut moves down for a first name longer than the preview. */
  const [fits, setFits] = useState(services.length);
  const [all, setAll] = useState(false);

  useLayoutEffect(() => {
    if (all || !list.current) return;
    const el = list.current;
    const measure = () => {
      el.style.maxHeight = '';
      const { top, bottom } = el.getBoundingClientRect();
      const ends = [...el.querySelectorAll('[data-service]')].map((name) => Math.max(...[...name.getClientRects()].map((line) => line.bottom)));
      const cut = Math.max(bottom, ends[0] ?? 0);
      if (cut > bottom + 1) el.style.maxHeight = `${cut - top}px`;
      const past = ends.findIndex((end) => end > cut + 1);
      setFits(past < 0 ? ends.length : past);
    };
    // Before the first paint: a button that comes a frame later would move the day beside it.
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
      el.style.maxHeight = '';
    };
  }, [all, watch]);

  return (
    <>
      {services.length === 0 ? (
        <p>
          {t.watch.none(regionName(watch.region))} {t.watch.checked(watch.checked)}
        </p>
      ) : (
        <>
          <div ref={list} id={id} className="watch-services" data-all={all || undefined}>
            {KINDS.filter((kind) => watch[kind].length > 0).map((kind) => (
              <p key={kind}>
                {services
                  .filter((s) => s.kind === kind)
                  .map(({ name, first, at }) => (
                    <span key={name} data-service data-past={(!all && at >= fits) || undefined}>
                      {first ? <strong>{t.watch.kinds[kind]} </strong> : ', '}
                      {name}
                    </span>
                  ))}
              </p>
            ))}
          </div>
          <div className="watch-day">
            <span className="note">{t.watch.checked(watch.checked)}</span>
            {fits < services.length && (
              <button type="button" className="link-button" aria-expanded={all} aria-controls={id} onClick={() => setAll(!all)}>
                {all ? t.watch.fewer : t.watch.more(services.length - fits)}
              </button>
            )}
          </div>
        </>
      )}
      <p className="watch-credit" data-testid="watch-credit">
        <a href={watch.link} target="_blank" rel="noopener noreferrer" aria-label={t.watch.creditLink(title)}>
          <span>
            {t.watch.credit.slice(0, -t.watch.creditEnd.length)}
            <span className="watch-credit-end">
              {t.watch.creditEnd}
              <ArrowUpRight className="icon" aria-hidden="true" />
            </span>
          </span>
        </a>
      </p>
    </>
  );
}
