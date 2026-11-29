'use client';

import { Award } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { genreLabel, t } from '../i18n/index.ts';
import type { FilmRating } from '../server/api.ts';
import type { FilmView } from '../server/films.ts';
import type { ThemeId, ThemeOffer } from '../server/themes.ts';
import { api, isAbort } from './api-client.ts';
import { badgeKey, badgeName, Badges, newlyEarned, type Badge } from './Badges.tsx';
import { BirthYearField } from './BirthYearField.tsx';
import { FilmCover } from './FilmCover.tsx';
import { RatingChoice, RatingLegend } from './RatingChoice.tsx';
import { Toast, toastOf, type ToastMessage } from './Toast.tsx';
import { storedLevel, useRatings, type StoredRating } from './useRatings.ts';
import { ageAsked, showAgeStep } from './visitor.ts';

type Taste = { films: FilmView[]; ratings: FilmRating[]; minMarks: number; birthYear: number | null; themes: ThemeOffer[] };
type Load = { status: 'loading' } | { status: 'error' } | { status: 'ready'; taste: Taste; step: boolean };

/** Theme chips a phone shows before "more"; a wider screen shows them all. */
const CHIPS_FOLDED = 7;
/** Badges reload this long after the last saved rating. */
const BADGES_DELAY_MS = 400;

const fetchTaste = (signal?: AbortSignal) => api<Taste>('/api/v1/onboarding', { signal });

/**
 * The Taste screen. On the first visit with no year of birth it asks for one (Save or Skip); then
 * it shows about 30 well-known films to rate in any order, theme packs that load into the same
 * grid, film search, and the theme badges. Every tap saves at once through one queue; nothing
 * waits for a count, and "Show my picks" always works. A new year reloads the films and packs,
 * which follow the viewer's age rule.
 */
export function Onboarding() {
  const router = useRouter();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [films, setFilms] = useState<FilmView[]>([]);
  const [pack, setPack] = useState<ThemeId | null>(null);
  const [packLoading, setPackLoading] = useState(false);
  const packRequest = useRef<AbortController | null>(null);
  /** The pack whose films the grid shows; null for the well-known films. */
  const shownPack = useRef<ThemeId | null>(null);
  const [badges, setBadges] = useState<Badge[]>([]);
  const [celebrate, setCelebrate] = useState<ReadonlySet<string>>(new Set());
  const lastBadges = useRef<Badge[] | null>(null);
  const badgeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const closeToast = useCallback(() => setToast(null), []);
  const [leaving, setLeaving] = useState(false);

  const loadBadges = useCallback(async () => {
    try {
      const next = await api<Badge[]>('/api/v1/badges');
      const won = lastBadges.current ? newlyEarned(lastBadges.current, next) : [];
      lastBadges.current = next;
      setBadges(next);
      if (won.length) {
        setCelebrate(new Set(won.map(badgeKey)));
        setToast(toastOf({ text: t.badges.won(won.map(badgeName).join(t.reasons.list)) }));
      }
    } catch {}
  }, []);
  const ratings = useRatings({
    say: setToast,
    toasts: false,
    onSaved: () => {
      clearTimeout(badgeTimer.current);
      badgeTimer.current = setTimeout(() => void loadBadges(), BADGES_DELAY_MS);
    },
  });

  useEffect(() => {
    const ctrl = new AbortController();
    fetchTaste(ctrl.signal)
      .then((taste) => {
        setLoad({ status: 'ready', taste, step: showAgeStep(taste.birthYear, ageAsked()) });
        setFilms(taste.films);
      })
      .catch((err) => !isAbort(err) && setLoad({ status: 'error' }));
    void loadBadges();
    return () => {
      ctrl.abort();
      packRequest.current?.abort();
      clearTimeout(badgeTimer.current);
    };
  }, [attempt, loadBadges]);

  const taste = load.status === 'ready' ? load.taste : null;
  const initial = useMemo(() => new Map<string, StoredRating | null>(taste?.ratings.map((r) => [r.filmId, storedLevel(r.level)])), [taste]);
  const rated = ratings.countRated(initial);

  if (load.status === 'loading')
    return (
      <div role="status">
        <p className="note">{t.onboarding.loading}</p>
        <ul className="film-tiles" aria-hidden="true">
          {Array.from({ length: 10 }, (_, i) => (
            <li key={i} className="film-tile film-tile-skeleton skeleton-block" />
          ))}
        </ul>
      </div>
    );
  if (load.status === 'error')
    return (
      <div className="state state-error" role="alert">
        <p>{t.onboarding.error}</p>
        <button
          type="button"
          className="button button-ghost"
          onClick={() => {
            setLoad({ status: 'loading' });
            setAttempt((a) => a + 1);
          }}
        >
          {t.tonight.retry}
        </button>
      </div>
    );

  const { taste: data } = load;
  /** A new or removed year changes which films and packs suit the viewer, so they reload in place. */
  const yearChanged = async (year: number | null) => {
    // A pack still loading was chosen under the old rule: its films must not land after the reload.
    packRequest.current?.abort();
    setPackLoading(false);
    try {
      const next = await fetchTaste();
      setLoad({ status: 'ready', taste: next, step: false });
      setFilms(next.films);
      setPack(null);
      shownPack.current = null;
    } catch {
      setLoad({ status: 'ready', taste: { ...data, birthYear: year }, step: false });
    }
  };

  if (load.step)
    return (
      <BirthYearField
        step
        initial={null}
        testId="age-step"
        onDone={(year) => (year == null ? setLoad({ ...load, step: false }) : void yearChanged(year))}
      />
    );

  const choosePack = async (id: ThemeId | null) => {
    packRequest.current?.abort();
    setPack(id);
    if (id == null) {
      setPackLoading(false);
      setFilms(data.films);
      shownPack.current = null;
      return;
    }
    const ctrl = new AbortController();
    packRequest.current = ctrl;
    setPackLoading(true);
    try {
      const r = await api<{ films: FilmView[] }>(`/api/v1/onboarding?pack=${encodeURIComponent(id)}`, { signal: ctrl.signal });
      setFilms(r.films);
      shownPack.current = id;
      setPackLoading(false);
    } catch (err) {
      if (isAbort(err)) return;
      // The grid still shows the films it had, so the chip of those films is the active one again.
      setPack(shownPack.current);
      setPackLoading(false);
      setToast(toastOf({ text: t.onboarding.packError, tone: 'error' }));
    }
  };
  const add = (film: FilmView) => setFilms((fs) => (fs.some((f) => f.id === film.id) ? fs : [film, ...fs]));
  const showPicks = async () => {
    setLeaving(true);
    await ratings.settled();
    router.push('/');
  };

  return (
    <div className="onboarding">
      <ThemeChips themes={data.themes} badges={badges} active={pack} onChoose={(id) => void choosePack(id)} />
      <FilmSearch onAdd={add} shown={new Set(films.map((f) => f.id))} />

      <section aria-labelledby="taste-grid-title">
        <h2 className="visually-hidden" id="taste-grid-title">
          {t.onboarding.gridTitle}
        </h2>
        <RatingLegend />
        <ul className={packLoading ? 'film-tiles is-loading' : 'film-tiles'} aria-busy={packLoading}>
          {films.map((f) => {
            const before = initial.get(f.id) ?? null;
            const level = ratings.levelOf(f.id, before);
            return (
              <li key={f.id} className="film-tile" data-level={level ?? undefined} data-testid="onboarding-film" data-film-id={f.id}>
                <div className="film-tile-head">
                  <FilmCover film={f} variant="thumb" />
                  <div className="film-tile-text">
                    <h3 className="film-tile-title">{f.title}</h3>
                    <p className="film-tile-meta">{[f.year, f.primaryGenre ? genreLabel(f.primaryGenre) : null].filter(Boolean).join(' · ')}</p>
                  </div>
                </div>
                <RatingChoice tile title={f.title} value={level} onChange={(next) => void ratings.rate(f, next, before)} />
              </li>
            );
          })}
        </ul>
      </section>

      <Badges badges={badges} celebrate={celebrate} />
      <BirthYearField initial={data.birthYear} testId="taste-age" onDone={(year) => void yearChanged(year)} />

      <div className="sticky-actions taste-bar">
        <div className="progress" role="status">
          <p className="progress-text" data-testid="progress">
            {rated < data.minMarks ? t.onboarding.progress(rated, data.minMarks) : t.onboarding.progressDone(rated)}
          </p>
          <div className="progress-bar" aria-hidden="true">
            <span style={{ width: `${Math.min(100, (rated / data.minMarks) * 100)}%` }} />
          </div>
        </div>
        <button type="button" className="button" onClick={() => void showPicks()} data-testid="onboarding-continue">
          {leaving ? t.onboarding.saving : t.onboarding.continue}
        </button>
      </div>
      <Toast message={toast} onClose={closeToast} />
    </div>
  );
}

/**
 * Theme packs as chips: "Well-known" brings back the first set, a theme loads its pack. A chip
 * shows how many of the theme's films are rated, and an award once its first badge is earned. A
 * phone shows the first chips and a "more" chip; the chips wrap and never scroll sideways.
 */
function ThemeChips({ themes, badges, active, onChoose }: { themes: readonly ThemeOffer[]; badges: readonly Badge[]; active: ThemeId | null; onChoose(id: ThemeId | null): void }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const packs = themes.filter((th) => th.pack);
  if (packs.length === 0) return null;
  const rated = new Map(badges.filter((b) => b.kind === 'rated').map((b) => [b.themeId, b]));
  return (
    <section className="theme-packs" aria-labelledby={`${id}-title`}>
      <h2 className="field-label" id={`${id}-title`}>
        {t.onboarding.themesTitle}
      </h2>
      <ul className={open ? 'theme-chips is-open' : 'theme-chips'}>
        <li>
          <button type="button" className="theme-chip" aria-pressed={active == null} onClick={() => onChoose(null)} data-testid="pack-default">
            {t.onboarding.wellKnown}
          </button>
        </li>
        {packs.map((th, i) => {
          const badge = rated.get(th.id);
          return (
            <li key={th.id} data-extra={i >= CHIPS_FOLDED || undefined}>
              <button type="button" className="theme-chip" aria-pressed={active === th.id} onClick={() => onChoose(th.id)} data-testid="theme-chip" data-theme={th.id}>
                {badge?.earned && <Award className="icon" aria-hidden="true" />}
                <span>{t.themes[th.id].label}</span>
                {badge && badge.count > 0 && <span className="theme-chip-count">{t.badges.progress(badge.count, badge.goal)}</span>}
              </button>
            </li>
          );
        })}
        {packs.length > CHIPS_FOLDED && (
          <li className="theme-chips-toggle">
            <button type="button" className="theme-chip theme-chip-more" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              {open ? t.onboarding.fewerThemes : t.onboarding.moreThemes(packs.length - CHIPS_FOLDED)}
            </button>
          </li>
        )}
      </ul>
    </section>
  );
}

/** Search the catalog by title and add a film to the top of the grid. */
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
