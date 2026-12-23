'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Axes } from '../engine/types.ts';
import { t } from '../i18n/index.ts';
import type { AboutYou as Answers } from '../server/about-answers.ts';
import type { FilmRating } from '../server/api.ts';
import type { FilmView } from '../server/films.ts';
import type { RatingLevel } from '../server/rating.ts';
import type { ThemeId, ThemeOffer } from '../server/themes.ts';
import { AboutYou, type AboutYouResult } from './AboutYou.tsx';
import { api, isAbort } from './api-client.ts';
import { BackLink } from './BackLink.tsx';
import { badgeName, newlyEarned, type Badge } from './Badges.tsx';
import { FeelScales } from './FeelScales.tsx';
import { FilmSearch } from './FilmSearch.tsx';
import type { CardMessage } from './InlineMessage.tsx';
import { PackChips, PackProgressLine, type PackProgress } from './PackChips.tsx';
import { TasteRow } from './TasteRow.tsx';
import { noteRating } from './tonight-session.ts';
import { storedRating, useRatings, type StoredRating } from './useRatings.ts';
import { aboutAsked, showAboutStep } from './visitor.ts';

type Taste = { films: FilmView[]; ratings: FilmRating[]; lovedAxes?: Axes; minMarks: number; birthYear: number | null; about: Answers | null; themes: ThemeOffer[] };
/** What the ready screen shows: the About you form on a first visit or in edit mode, else the films. */
type View = 'about-first' | 'about-edit' | 'films';
type Load = { status: 'loading' } | { status: 'error' } | { status: 'ready'; taste: Taste; view: View };

/** Badges reload this long after the last saved rating. */
const BADGES_DELAY_MS = 400;
/** How many films show before "Show more", not counting those added from search. */
const ROWS_SHOWN = 6;
const LAST_RATED_SHOWN = 4;
const TASTE_TITLE_ID = 'onboarding-title';

const fetchTaste = (signal?: AbortSignal) => api<Taste>('/api/v1/onboarding', { signal });

/** The view after the first load: `editing` opens the form, a fresh profile gets it once. */
function firstView(taste: Taste, editing: boolean): View {
  if (editing) return 'about-edit';
  return showAboutStep(taste, aboutAsked()) ? 'about-first' : 'films';
}

/**
 * The Taste screen. A fresh profile first gets the About you form (Continue or Skip); then it shows
 * film search, the packs, and the films of the chosen pack, one per row: six, then "Show more".
 * Every tap saves at once through one queue; nothing waits for a count, and "Show my picks" always
 * works. Saved answers reload the films and packs, which follow them and the viewer's age rule.
 * `editing` is the same form as a task of You: it goes back there when it is saved or cancelled.
 */
export function Onboarding({ editing = false }: { editing?: boolean }) {
  const router = useRouter();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [films, setFilms] = useState<FilmView[]>([]);
  /** Films added from search, the latest first; they lead the rows. */
  const [added, setAdded] = useState<FilmView[]>([]);
  const [allRows, setAllRows] = useState(false);
  /** Films rated on this visit, the latest first. */
  const [recent, setRecent] = useState<FilmView[]>([]);
  const [lovedAxes, setLovedAxes] = useState<Axes>();
  const [pack, setPack] = useState<ThemeId | null>(null);
  const [packLoading, setPackLoading] = useState(false);
  const packRequest = useRef<AbortController | null>(null);
  /** The pack whose films the rows show; null for the well-known films. */
  const shownPack = useRef<ThemeId | null>(null);
  const [badges, setBadges] = useState<Badge[]>([]);
  /** The names of the badges just earned. */
  const [won, setWon] = useState<string | null>(null);
  const lastBadges = useRef<Badge[] | null>(null);
  const badgeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** What the last save of a film said, in its row. */
  const [messages, setMessages] = useState<ReadonlyMap<string, CardMessage>>(new Map());
  const [loadFailure, setLoadFailure] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  /** The form just closed: the Taste head takes the focus once the films are back. */
  const focusHead = useRef(false);
  /** The film whose rating takes the focus after the next render. */
  const focusFilm = useRef<string | null>(null);

  const loadBadges = useCallback(async () => {
    try {
      const next = await api<Badge[]>('/api/v1/badges');
      const earned = lastBadges.current ? newlyEarned(lastBadges.current, next) : [];
      lastBadges.current = next;
      setBadges(next);
      if (earned.length) setWon(earned.map(badgeName).join(t.reasons.list));
    } catch {}
  }, []);
  const drop = (id: string) => setMessages((m) => new Map([...m].filter(([key]) => key !== id)));
  const ratings = useRatings({
    say: ({ onRetry, ...m }, id) =>
      setMessages((all) =>
        new Map(all).set(id, {
          ...m,
          ...(onRetry && {
            onRetry: () => {
              drop(id);
              onRetry();
            },
          }),
        }),
      ),
    // A film from search was not asked about, so a wrong pick can be taken back.
    confirms: (id) => added.some((f) => f.id === id),
    onChanged: noteRating,
    onSaved: (summary) => {
      setLovedAxes(summary.lovedAxes);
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
        setLovedAxes(taste.lovedAxes);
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
    if (!focusHead.current || load.status !== 'ready' || load.view !== 'films') return;
    focusHead.current = false;
    document.getElementById(TASTE_TITLE_ID)?.focus();
  }, [load]);

  useEffect(() => {
    if (!focusFilm.current) return;
    document.querySelector<HTMLElement>(`[data-film-id="${focusFilm.current}"] [role="radio"][tabindex="0"]`)?.focus();
    focusFilm.current = null;
  });

  const taste = load.status === 'ready' ? load.taste : null;
  const initial = useMemo(() => new Map<string, StoredRating | null>(taste?.ratings.map((r) => [r.filmId, storedRating(r.kind, r.rating)])), [taste]);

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
            <ul className="taste-rows" aria-hidden="true">
              {Array.from({ length: ROWS_SHOWN }, (_, i) => (
                <li key={i} className="taste-row-skeleton skeleton-block" />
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
  const showFilms = (next: FilmView[]) => {
    setFilms(next);
    setAdded([]);
    setAllRows(false);
    setWon(null);
  };
  /** Saved answers change which films and packs the viewer gets, so they reload in place. */
  const reload = async () => {
    // A pack still loading was chosen under the old answers: its films must not land after the reload.
    packRequest.current?.abort();
    setPackLoading(false);
    setPack(null);
    shownPack.current = null;
    try {
      const next = await fetchTaste();
      setLoad({ status: 'ready', taste: next, view: 'films' });
      showFilms(next.films);
      setLovedAxes(next.lovedAxes);
    } catch {
      setLoad({ status: 'ready', taste: data, view: 'films' });
      showFilms(data.films);
      setLoadFailure(t.onboarding.error);
    }
  };
  /** From the form of a first visit to the films, at the top with the focus on its head. */
  const leaveForm = (result: AboutYouResult) => {
    window.scrollTo(0, 0);
    focusHead.current = true;
    if (result === 'saved') void reload();
    else setLoad({ ...load, view: 'films' });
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
    setLoadFailure(null);
    if (id == null) {
      setPackLoading(false);
      showFilms(data.films);
      shownPack.current = null;
      return;
    }
    const ctrl = new AbortController();
    packRequest.current = ctrl;
    setPackLoading(true);
    try {
      const r = await api<{ films: FilmView[] }>(`/api/v1/onboarding?pack=${encodeURIComponent(id)}`, { signal: ctrl.signal });
      showFilms(r.films);
      shownPack.current = id;
      setPackLoading(false);
    } catch (err) {
      if (isAbort(err)) return;
      // The rows still show the films they had, so the chip of those films is the active one again.
      setPack(shownPack.current);
      setPackLoading(false);
      setLoadFailure(t.onboarding.packError);
    }
  };
  const add = (film: FilmView) => {
    setAdded((fs) => [film, ...fs]);
    focusFilm.current = film.id;
  };
  /** Undo takes the added film off the top; a rating it got meanwhile stays saved. */
  const takeBack = (film: FilmView) => setAdded((fs) => fs.filter((f) => f.id !== film.id));
  const rate = (film: FilmView, level: RatingLevel | null) => {
    drop(film.id);
    setRecent((fs) => [film, ...fs.filter((f) => f.id !== film.id)]);
    void ratings.rate(film, level, initial.get(film.id) ?? null);
  };
  const levelOf = (id: string) => ratings.levelOf(id, initial.get(id) ?? null);
  const showPicks = async () => {
    setLeaving(true);
    await ratings.settled();
    router.push('/');
  };

  const levels = ratings.levels(initial);
  /** The starting pack holds every rated film, so it counts them all; a theme counts toward its badges. */
  const progressOf = (id: ThemeId | null): PackProgress | null => {
    if (id == null) return { rated: levels.length, loved: levels.filter((l) => l === 'loved').length, goal: data.minMarks };
    const [rated, loved] = (['rated', 'loved'] as const).map((kind) => badges.find((b) => b.themeId === id && b.kind === kind));
    return rated && loved ? { rated: rated.count, loved: loved.count, goal: rated.goal } : null;
  };
  const progress = progressOf(pack);
  const rows = [...added, ...films.filter((f) => !added.some((a) => a.id === f.id))];
  const shownRows = allRows ? rows : rows.slice(0, added.length + ROWS_SHOWN);
  const known = new Map(data.films.map((f) => [f.id, f]));
  const before = data.ratings.flatMap((r) => (recent.some((f) => f.id === r.filmId) ? [] : (known.get(r.filmId) ?? [])));
  const lastRated = [...recent, ...before].filter((f) => levelOf(f.id)).slice(0, LAST_RATED_SHOWN);

  return (
    <>
      <TasteHero />
      <div className="onboarding">
        <p className="taste-total">
          <span role="status" data-testid="progress">
            <strong>{levels.length}</strong> {t.onboarding.total(levels.length)}
          </span>{' '}
          {t.onboarding.totalHelp}
        </p>
        <FilmSearch
          label={t.onboarding.searchLabel}
          placeholder={t.onboarding.searchPlaceholder}
          find={t.onboarding.searchFind}
          action={t.onboarding.searchAdd}
          actionLabel={t.onboarding.searchAddLabel}
          doneLabel={t.onboarding.searchAdded}
          isPicked={(id) => added.some((f) => f.id === id)}
          closeOnPick
          onPick={add}
          onUndo={takeBack}
        />
        <PackChips themes={data.themes} progressOf={progressOf} active={pack} onChoose={(id) => void choosePack(id)} />

        <section className="taste-films" aria-labelledby="taste-films-title">
          <h2 className="visually-hidden" id="taste-films-title">
            {t.onboarding.gridTitle}
          </h2>
          {loadFailure && (
            <p className="taste-failure" role="alert">
              {loadFailure}
            </p>
          )}
          {progress && <PackProgressLine progress={progress} />}
          <div role="status">{won && <p data-testid="badge-won">{t.badges.won(won)}</p>}</div>
          <ul className={packLoading ? 'taste-rows is-loading' : 'taste-rows'} aria-busy={packLoading}>
            {shownRows.map((f) => (
              <TasteRow key={f.id} film={f} level={levelOf(f.id)} message={messages.get(f.id)} onRate={(next) => rate(f, next)} />
            ))}
          </ul>
          {shownRows.length < rows.length && (
            <button
              type="button"
              className="button button-ghost"
              onClick={() => {
                focusFilm.current = rows[shownRows.length]!.id;
                setAllRows(true);
              }}
              data-testid="show-more"
            >
              {t.onboarding.showMore}
            </button>
          )}
          <div className="sticky-actions taste-bar">
            <button type="button" className="button" onClick={() => void showPicks()} data-testid="onboarding-continue">
              {leaving ? t.onboarding.saving : t.onboarding.continue}
            </button>
          </div>
        </section>

        <aside className="taste-side">
          {lovedAxes && (
            <section aria-labelledby="taste-scales-title">
              <h2 className="taste-side-title" id="taste-scales-title">
                {t.onboarding.scalesTitle}
              </h2>
              <FeelScales axes={lovedAxes} />
            </section>
          )}
          {lastRated.length > 0 && (
            <section aria-labelledby="taste-last-title">
              <h2 className="taste-side-title" id="taste-last-title">
                {t.onboarding.lastRated}
              </h2>
              <ul className="taste-last" data-testid="last-rated">
                {lastRated.map((f) => (
                  <li key={f.id}>
                    <span>{f.title}</span>
                    <span className="note">{t.rating[levelOf(f.id)!]}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </>
  );
}

/**
 * The Taste head, the page's one `h1` while the films or their skeleton show; the About you form
 * replaces it with its own. Server-rendered with the skeleton, so the first paint has it.
 */
function TasteHero() {
  return (
    <section className="hero hero-compact" aria-labelledby={TASTE_TITLE_ID}>
      <h1 className="page-title" id={TASTE_TITLE_ID} tabIndex={-1}>
        {t.onboarding.title}
      </h1>
      <p className="lead">{t.onboarding.lead}</p>
    </section>
  );
}
