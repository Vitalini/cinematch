'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, EyeOff, Heart, ThumbsDown, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { t } from '../i18n/index.ts';
import type { MarkKind } from '../server/api.ts';
import type { FilmView } from '../server/films.ts';
import { api, ApiError, isAbort } from './api-client.ts';
import { FilmCover } from './FilmCover.tsx';

type Marks = Record<string, MarkKind>;
type Load = { status: 'loading' } | { status: 'error' } | { status: 'ready'; films: FilmView[]; minMarks: number };

const VERDICTS: ReadonlyArray<{ kind: MarkKind; label: string; Icon: LucideIcon }> = [
  { kind: 'love', label: t.onboarding.love, Icon: Heart },
  { kind: 'dislike', label: t.onboarding.dislike, Icon: ThumbsDown },
  { kind: 'seen', label: t.onboarding.seen, Icon: Check },
  { kind: 'not_seen', label: t.onboarding.notSeen, Icon: EyeOff },
];
const ICON_OF = Object.fromEntries(VERDICTS.map((v) => [v.kind, v.Icon])) as Record<MarkKind, LucideIcon>;

/** Onboarding: mark 10 to 15 films as love, not for me, seen or not seen, then see the picks. */
export function Onboarding() {
  const router = useRouter();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [marks, setMarks] = useState<Marks>({});
  /** The marks stored before this visit: un-marking one of them must clear it on the server. */
  const [stored, setStored] = useState<Marks>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  /** The un-marks still being cleared on the server: saving waits for them, so a clear never lands after a later save. */
  const clearing = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    const ctrl = new AbortController();
    api<{ films: FilmView[]; marks: Array<{ filmId: string; kind: MarkKind }>; minMarks: number }>('/api/v1/onboarding', { signal: ctrl.signal })
      .then((r) => {
        setLoad({ status: 'ready', films: r.films, minMarks: r.minMarks });
        const loaded = Object.fromEntries(r.marks.map((m) => [m.filmId, m.kind]));
        setMarks(loaded);
        setStored(loaded);
      })
      .catch((err) => !isAbort(err) && setLoad({ status: 'error' }));
    return () => ctrl.abort();
  }, [attempt]);

  if (load.status === 'loading')
    return (
      <div role="status">
        <p className="note">{t.onboarding.loading}</p>
        <ul className="film-tiles" aria-hidden="true">
          {Array.from({ length: 10 }, (_, i) => (
            <li key={i} className="film-tile">
              <div className="cover cover-tile skeleton-block" />
            </li>
          ))}
        </ul>
      </div>
    );
  if (load.status === 'error')
    return (
      <div className="state state-error" role="alert">
        <p>{t.onboarding.error}</p>
        <button type="button" className="button button-ghost" onClick={() => {
            setLoad({ status: 'loading' });
            setAttempt((a) => a + 1);
          }}>
          {t.tonight.retry}
        </button>
      </div>
    );

  const { films, minMarks } = load;
  const count = Object.keys(marks).length;
  const left = Math.max(0, minMarks - count);
  /** Clears a stored mark on the server at once, so an un-mark is kept even when the list stays under the minimum. */
  const clearStored = async (filmId: string) => {
    try {
      await api('/api/v1/onboarding', { method: 'POST', body: { marks: [], cleared: [filmId] } });
      setStored((s) => {
        const next = { ...s };
        delete next[filmId];
        return next;
      });
    } catch (err) {
      setSaveError(err instanceof ApiError ? t.onboarding.saveError : t.errors.generic);
    }
  };
  const toggle = (filmId: string, kind: MarkKind) => {
    const unmark = marks[filmId] === kind;
    setMarks((m) => {
      const next = { ...m };
      if (next[filmId] === kind) delete next[filmId];
      else next[filmId] = kind;
      return next;
    });
    if (unmark && filmId in stored) clearing.current = clearing.current.then(() => clearStored(filmId));
  };
  const add = (film: FilmView) => {
    if (!films.some((f) => f.id === film.id)) setLoad({ ...load, films: [film, ...films] });
  };
  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await clearing.current;
      const cleared = Object.keys(stored).filter((id) => !(id in marks));
      await api('/api/v1/onboarding', { method: 'POST', body: { marks: Object.entries(marks).map(([filmId, kind]) => ({ filmId, kind })), cleared } });
      router.push('/');
    } catch (err) {
      setSaveError(err instanceof ApiError ? t.onboarding.saveError : t.errors.generic);
      setSaving(false);
    }
  };

  return (
    <div className="onboarding">
      <div className="progress" role="status">
        <div className="progress-bar" aria-hidden="true">
          <span style={{ width: `${Math.min(100, (count / minMarks) * 100)}%` }} />
        </div>
        <p className="progress-text" data-testid="progress">
          {left > 0 ? t.onboarding.progress(count, minMarks) : t.onboarding.progressDone(count)}
        </p>
      </div>

      <FilmSearch onAdd={add} shown={new Set(films.map((f) => f.id))} />

      <ul className="film-tiles">
        {films.map((f) => {
          const mark = marks[f.id];
          const MarkIcon = mark ? ICON_OF[mark] : null;
          return (
            <li key={f.id} className="film-tile" data-mark={mark} data-testid="onboarding-film">
              <div className="film-tile-cover">
                <FilmCover film={f} variant="tile" />
                {MarkIcon && (
                  <span className="tile-mark" aria-hidden="true">
                    <MarkIcon className="icon" />
                  </span>
                )}
              </div>
              <h2 className="visually-hidden">{f.title}</h2>
              <div className="verdict" role="radiogroup" aria-label={t.onboarding.choiceLabel(f.title)}>
                {VERDICTS.map(({ kind, label, Icon }) => (
                  <button key={kind} type="button" role="radio" aria-checked={mark === kind} data-kind={kind} onClick={() => toggle(f.id, kind)}>
                    <Icon className="icon" aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </li>
          );
        })}
      </ul>

      <div className="sticky-actions">
        <button type="button" className="button" disabled={left > 0 || saving} onClick={save} data-testid="onboarding-continue">
          {saving ? t.onboarding.saving : t.onboarding.continue}
        </button>
        {left > 0 && <span className="note">{t.onboarding.continueHint(left)}</span>}
        <Link href="/" className="note tap-link">
          {t.onboarding.skip}
        </Link>
        {saveError && (
          <p className="note" role="alert">
            {saveError}
          </p>
        )}
      </div>
    </div>
  );
}

function FilmSearch({ onAdd, shown }: { onAdd(f: FilmView): void; shown: ReadonlySet<string> }) {
  const id = useId();
  const [q, setQ] = useState('');
  const [found, setFound] = useState<FilmView[] | null>(null);

  useEffect(() => {
    if (q.trim().length < 2) {
      setFound(null);
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      api<{ films: FilmView[] }>(`/api/v1/films/search?q=${encodeURIComponent(q.trim())}`, { signal: ctrl.signal })
        .then((r) => setFound(r.films))
        .catch((err) => !isAbort(err) && setFound([]));
    }, 250);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [q]);

  return (
    <div className="search">
      <label className="field-label" htmlFor={id}>
        {t.onboarding.searchLabel}
      </label>
      <input id={id} className="search-input" type="search" value={q} placeholder={t.onboarding.searchPlaceholder} autoComplete="off" onChange={(e) => setQ(e.target.value)} />
      {found && (
        <ul className="search-results" aria-live="polite">
          {found.length === 0 && <li>{t.onboarding.searchEmpty}</li>}
          {found.map((f) => (
            <li key={f.id}>
              <FilmCover film={f} variant="thumb" />
              <span className="search-result-title">{[f.title, f.year].filter(Boolean).join(' · ')}</span>
              <button type="button" className="button button-ghost button-small" disabled={shown.has(f.id)} aria-label={t.onboarding.searchAddLabel(f.title)} onClick={() => onAdd(f)}>
                {shown.has(f.id) ? t.onboarding.searchAdded : t.onboarding.searchAdd}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
