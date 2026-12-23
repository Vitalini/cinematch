'use client';

import { Award } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { genreLabel, t } from '../i18n/index.ts';
import type { AboutYou as Answers } from '../server/about-answers.ts';
import type { FilmRating } from '../server/api.ts';
import type { FilmView } from '../server/films.ts';
import type { ThemeId, ThemeOffer } from '../server/themes.ts';
import { AboutYou, type AboutYouResult } from './AboutYou.tsx';
import { api, isAbort } from './api-client.ts';
import { BackLink } from './BackLink.tsx';
import { badgeKey, badgeName, Badges, newlyEarned, type Badge } from './Badges.tsx';
import { FilmCover } from './FilmCover.tsx';
import { cardGenre } from './film-label.ts';
import { FilmSearch } from './FilmSearch.tsx';
import { RatingChoice, RatingLegend } from './RatingChoice.tsx';
import { Toast, toastOf, type ToastMessage } from './Toast.tsx';
import { storedLevel, useRatings, type StoredRating } from './useRatings.ts';
import { aboutAsked, showAboutStep } from './visitor.ts';

type Taste = { films: FilmView[]; ratings: FilmRating[]; minMarks: number; birthYear: number | null; about: Answers | null; themes: ThemeOffer[] };
/** What the ready screen shows: the About you form on a first visit or in edit mode, else the grid. */
type View = 'about-first' | 'about-edit' | 'grid';
type Load = { status: 'loading' } | { status: 'error' } | { status: 'ready'; taste: Taste; view: View };

/** Badges reload this long after the last saved rating. */
const BADGES_DELAY_MS = 400;
const TASTE_TITLE_ID = 'onboarding-title';

const fetchTaste = (signal?: AbortSignal) => api<Taste>('/api/v1/onboarding', { signal });

/** The view after the first load: `editing` opens the form, a fresh profile gets it once. */
function firstView(taste: Taste, editing: boolean): View {
  if (editing) return 'about-edit';
  return showAboutStep(taste, aboutAsked()) ? 'about-first' : 'grid';
}

/**
 * The Taste screen. A fresh profile first gets the About you form (Continue or Skip); then it shows
 * about 30 films to rate in any order, theme packs that load
 * into the same grid, film search, and the theme badges. Every tap saves at once through one queue;
 * nothing waits for a count, and "Show my picks" always works. Saved answers reload the films and
 * packs, which follow them and the viewer's age rule. `editing` is the same form as a task of You:
 * it goes back there when it is saved or cancelled.
 */
export function Onboarding({ editing = false }: { editing?: boolean }) {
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
  /** The form just closed: the Taste head takes the focus once the grid is back. */
  const focusHead = useRef(false);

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
        setLoad({ status: 'ready', taste, view: firstView(taste, editing) });
        setFilms(taste.films);
      })
      .catch((err) => !isAbort(err) && setLoad({ status: 'error' }));
    void loadBadges();
    return () => {
      ctrl.abort();
      packRequest.current?.abort();
      clearTimeout(badgeTimer.current);
    };
  }, [attempt, editing, loadBadges]);

  useEffect(() => {
    if (!focusHead.current || load.status !== 'ready' || load.view !== 'grid') return;
    focusHead.current = false;
    document.getElementById(TASTE_TITLE_ID)?.focus();
  }, [load]);

  const taste = load.status === 'ready' ? load.taste : null;
  const initial = useMemo(() => new Map<string, StoredRating | null>(taste?.ratings.map((r) => [r.filmId, storedLevel(r.level)])), [taste]);
  const rated = ratings.countRated(initial);

  const head = editing ? (
    <>
      <BackLink to="you" />
      <div className="hero hero-compact about-head">
        <h1 className="page-title">{t.aboutYou.editTitle}</h1>
      </div>
    </>
  ) : (
    <TasteHero />
  );
  if (load.status === 'loading')
    return (
      <>
        {head}
        <div role="status">
          <p className="note">{editing ? t.you.loading : t.onboarding.loading}</p>
          {!editing && (
            <ul className="film-tiles" aria-hidden="true">
              {Array.from({ length: 10 }, (_, i) => (
                <li key={i} className="film-tile film-tile-skeleton skeleton-block" />
              ))}
            </ul>
          )}
        </div>
      </>
    );
  if (load.status === 'error')
    return (
      <>
        {head}
        <div className="state state-error" role="alert">
          <p>{editing ? t.you.error : t.onboarding.error}</p>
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
      </>
    );

  const { taste: data } = load;
  /** Saved answers change which films and packs the viewer gets, so they reload in place. */
  const reload = async () => {
    // A pack still loading was chosen under the old answers: its films must not land after the reload.
    packRequest.current?.abort();
    setPackLoading(false);
    setPack(null);
    shownPack.current = null;
    try {
      const next = await fetchTaste();
      setLoad({ status: 'ready', taste: next, view: 'grid' });
      setFilms(next.films);
    } catch {
      setLoad({ status: 'ready', taste: data, view: 'grid' });
      setFilms(data.films);
      setToast(toastOf({ text: t.onboarding.error, tone: 'error' }));
    }
  };
  /** From the form of a first visit to the grid, at the top with the focus on its head. */
  const leaveForm = (result: AboutYouResult) => {
    window.scrollTo(0, 0);
    focusHead.current = true;
    if (result === 'saved') void reload();
    else setLoad({ ...load, view: 'grid' });
  };

  if (load.view === 'about-first') return <AboutYou initial={data} mode="first" onDone={leaveForm} />;
  if (load.view === 'about-edit')
    return (
      <>
        <BackLink to="you" />
        <AboutYou initial={data} mode="edit" onDone={() => router.replace('/you')} />
      </>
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
  /** Undo takes the added film off the grid; a rating it got meanwhile stays saved. */
  const takeBack = (film: FilmView) => setFilms((fs) => fs.filter((f) => f.id !== film.id));
  const showPicks = async () => {
    setLeaving(true);
    await ratings.settled();
    router.push('/');
  };

  return (
    <>
      <TasteHero short />
      <div className="onboarding">
        <ThemeChips themes={data.themes} badges={badges} active={pack} onChoose={(id) => void choosePack(id)} />
        <FilmSearch
          label={t.onboarding.searchLabel}
          placeholder={t.onboarding.searchPlaceholder}
          action={t.onboarding.searchAdd}
          actionLabel={t.onboarding.searchAddLabel}
          doneLabel={t.onboarding.searchAdded}
          isPicked={(id) => films.some((f) => f.id === id)}
          onPick={add}
          onUndo={takeBack}
        />

        <section aria-labelledby="taste-grid-title">
          <h2 className="visually-hidden" id="taste-grid-title">
            {t.onboarding.gridTitle}
          </h2>
          <RatingLegend />
          <ul className={packLoading ? 'film-tiles is-loading' : 'film-tiles'} aria-busy={packLoading}>
            {films.map((f) => {
              const before = initial.get(f.id) ?? null;
              const level = ratings.levelOf(f.id, before);
              const genre = cardGenre(f);
              return (
                <li key={f.id} className="film-tile" data-level={level ?? undefined} data-testid="onboarding-film" data-film-id={f.id}>
                  <div className="film-tile-head">
                    <FilmCover film={f} variant="thumb" />
                    <div className="film-tile-text">
                      <h3 className="film-tile-title">{f.title}</h3>
                      <p className="film-tile-meta">{[f.year, genre ? genreLabel(genre) : null].filter(Boolean).join(' · ')}</p>
                    </div>
                  </div>
                  <RatingChoice tile title={f.title} value={level} onChange={(next) => void ratings.rate(f, next, before)} />
                </li>
              );
            })}
          </ul>
        </section>

        <Badges badges={badges} celebrate={celebrate} />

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
    </>
  );
}

/**
 * The Taste head, the page's one `h1` while the grid or its skeleton shows; the About you form
 * replaces it with its own. Server-rendered with the skeleton, so the first paint has it. Over
 * the films (`short`) a phone shows no lead, so four whole films fit the first screen; screen
 * readers still read it.
 */
function TasteHero({ short = false }: { short?: boolean }) {
  return (
    <section className="hero hero-compact" aria-labelledby={TASTE_TITLE_ID}>
      <p className="eyebrow">{t.nav.taste}</p>
      <h1 className="page-title" id={TASTE_TITLE_ID} tabIndex={-1}>
        {t.onboarding.title}
      </h1>
      <p className={short ? 'lead visually-hidden-narrow' : 'lead'}>{t.onboarding.lead}</p>
    </section>
  );
}

/**
 * Theme packs as chips: "Well-known" brings back the first set, a theme loads its pack. A chip
 * shows how many of the theme's films are rated, and an award once its first badge is earned. On a
 * phone the chips sit in one row that scrolls sideways, so the films start high on the screen; a
 * wider screen wraps them.
 */
function ThemeChips({ themes, badges, active, onChoose }: { themes: readonly ThemeOffer[]; badges: readonly Badge[]; active: ThemeId | null; onChoose(id: ThemeId | null): void }) {
  const id = useId();
  const packs = themes.filter((th) => th.pack);
  if (packs.length === 0) return null;
  const rated = new Map(badges.filter((b) => b.kind === 'rated').map((b) => [b.themeId, b]));
  return (
    <section className="theme-packs" aria-labelledby={`${id}-title`}>
      <h2 className="field-label visually-hidden-narrow" id={`${id}-title`}>
        {t.onboarding.themesTitle}
      </h2>
      {/* The browser scrolls a focused chip only until part of it shows; a keyboard user sees it whole. */}
      <ul className="theme-chips" onFocus={(e) => e.target.scrollIntoView({ block: 'nearest', inline: 'nearest' })}>
        <li>
          <button type="button" className="theme-chip" aria-pressed={active == null} onClick={() => onChoose(null)} data-testid="pack-default">
            {t.onboarding.wellKnown}
          </button>
        </li>
        {packs.map((th) => {
          const badge = rated.get(th.id);
          return (
            <li key={th.id}>
              <button type="button" className="theme-chip" aria-pressed={active === th.id} onClick={() => onChoose(th.id)} data-testid="theme-chip" data-theme={th.id}>
                {badge?.earned && <Award className="icon" aria-hidden="true" />}
                <span>{t.themes[th.id].label}</span>
                {badge && badge.count > 0 && <span className="theme-chip-count">{t.badges.progress(badge.count, badge.goal)}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
