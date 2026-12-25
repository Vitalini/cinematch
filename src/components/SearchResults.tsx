'use client';

import { ArrowRight, Check, Plus, Search, SearchX } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { t } from '../i18n/index.ts';
import type { SearchAnswer, SearchHit, SeedFilm } from '../server/api.ts';
import type { RatingLevel } from '../server/rating.ts';
import type { PersonHit } from '../server/search.ts';
import { api, isAbort } from './api-client.ts';
import { removeFromList, sendReaction, undoReaction, type SavedReaction } from './feedback-client.ts';
import { filmFacts } from './film-label.ts';
import { DetailSection, FilmDetail } from './FilmDetail.tsx';
import { FilmRow } from './FilmRow.tsx';
import { LinkRow } from './LinkRow.tsx';
import { LoadError } from './LoadState.tsx';
import { RatingChoice } from './RatingChoice.tsx';
import { forgetSearches, recentSearches, rememberSearch } from './recent-searches.ts';
import { SeriesRow } from './SeriesCard.tsx';
import { noteRating } from './tonight-session.ts';
import { storedRating, useRatings } from './useRatings.ts';
import { useRowChanges, type RowChanges } from './useRowChanges.tsx';

type FilmHit = Extract<SearchHit, { kind: 'film' }>;
type Load = { status: 'idle' } | { status: 'loading' } | { status: 'error' } | { status: 'done'; answer: SearchAnswer };

const DEBOUNCE_MS = 200;
const MIN_QUERY = 2;

/** Why a film is there when its title did not match: the person it came through. */
const reasonOf = ({ via }: SearchHit) => via && (via.role === 'director' ? t.search.directedBy(via.name) : t.search.with(via.name));

const personLine = (p: PersonHit) => `${t.search.role[p.role]} · ${t.search.filmCount(p.films)}`;

const likeHref = (film: SeedFilm) => `/?like=${film.id}`;

/**
 * Under an age rule, words of the address that find nothing can be a search of before the rule, for
 * example after Back: the screen starts without them. Words typed here stay.
 */
const namesRefused = ({ suitability, results, people }: SearchAnswer) => !!suitability && results.length + people.length === 0;

/**
 * The search screen: a field that searches as you type and keeps the address in step. Before
 * typing it offers the recent searches of this browser and three loved films (`loved`); after, the
 * films, the series and the people that match, as rows that open in place. The first answer
 * (`initial`) comes from the server; with `person` it is that person's films.
 */
export function SearchResults({ initial: first, person, loved }: { initial: SearchAnswer; person?: PersonHit; loved: readonly SeedFilm[] }) {
  const id = useId();
  const [initial] = useState(person || !namesRefused(first) ? first : { ...first, query: '' });
  const [q, setQ] = useState(initial.query);
  const [load, setLoad] = useState<Load>(person || initial.query.length >= MIN_QUERY ? { status: 'done', answer: initial } : { status: 'idle' });
  const [recent, setRecent] = useState<readonly string[]>([]);
  /** A search for fewer letters than it needs was sent; the next change of the field clears it. */
  const [short, setShort] = useState(false);
  const inFlight = useRef<AbortController | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const query = q.trim();
  const { suitability } = load.status === 'done' ? load.answer : initial;
  /** The person whose films show, until another search takes their place. */
  const shownPerson = load.status === 'done' && load.answer === initial ? person : undefined;

  const remember = (text: string) => {
    if (text.length < MIN_QUERY) return;
    rememberSearch(text);
    setRecent(recentSearches());
  };
  const search = (text: string, wait = 0) => {
    inFlight.current?.abort();
    window.history.replaceState(null, '', text ? `/search?q=${encodeURIComponent(text)}` : '/search');
    if (text.length < MIN_QUERY) return setLoad({ status: 'idle' });
    const ctrl = new AbortController();
    inFlight.current = ctrl;
    const timer = setTimeout(() => {
      setLoad({ status: 'loading' });
      api<SearchAnswer>(`/api/v1/search?q=${encodeURIComponent(text)}`, { signal: ctrl.signal })
        .then((answer) => setLoad({ status: 'done', answer }))
        .catch((err) => !isAbort(err) && setLoad({ status: 'error' }));
    }, wait);
    ctrl.signal.addEventListener('abort', () => clearTimeout(timer));
  };
  const type = (text: string) => {
    setQ(text);
    setShort(false);
    if (text.trim() !== query) search(text.trim(), DEBOUNCE_MS);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (query.length < MIN_QUERY) {
      setShort(true);
      field.current?.focus();
      return;
    }
    remember(query);
    if (load.status !== 'done' || load.answer.query !== query) search(query);
  };
  /** The pressed row goes with its group, so the field takes the focus. */
  const repeat = (text: string) => {
    setQ(text);
    remember(text);
    search(text);
    field.current?.focus();
  };

  useLayoutEffect(() => setRecent(recentSearches()), []);
  useEffect(() => {
    // The browser's Back returns to the page as it first came, with the words typed since in the address.
    const typed = new URLSearchParams(window.location.search).get('q')?.trim() ?? '';
    if (initial !== first && typed === first.query) search('');
    else if (!person && typed !== initial.query) {
      setQ(typed);
      search(typed);
    }
    // Under an age rule the address can hold a search of before it, for example after Back: it is not taken up again.
    if (!suitability) remember(typed);
    return () => inFlight.current?.abort();
  }, []);

  return (
    <div className="search-screen">
      <form role="search" action="/search" onSubmit={submit}>
        <label className="visually-hidden" htmlFor={id}>
          {t.search.fieldLabel}
        </label>
        <div className="text-row">
          <Search className="icon" aria-hidden="true" />
          <input id={id} ref={field} name="q" className="search-input" type="search" value={q} placeholder={t.search.fieldLabel} autoComplete="off" enterKeyHint="search" onChange={(e) => type(e.target.value)} />
          <button type="submit" className="button">
            {t.search.submit}
            <ArrowRight className="icon" aria-hidden="true" />
          </button>
        </div>
        <p className="help" aria-live="polite" data-testid="search-scope">
          {short && query.length < MIN_QUERY ? t.search.short : suitability ? t.search.limited[suitability] : t.search.help}
        </p>
      </form>

      {load.status === 'idle' && recent.length > 0 && (
        <Group
          title={t.search.recent}
          action={
            <button
              type="button"
              className="link-button"
              aria-label={t.search.clearRecentLabel}
              onClick={() => {
                forgetSearches();
                setRecent([]);
                field.current?.focus();
              }}
            >
              {t.search.clearRecent}
            </button>
          }
        >
          <ul className="link-rows" data-testid="recent-searches">
            {recent.map((text) => (
              <LinkRow key={text} name={text} onPress={() => repeat(text)} />
            ))}
          </ul>
        </Group>
      )}
      {load.status === 'idle' && loved.length > 0 && (
        <Group title={t.search.loved}>
          <ul className="link-rows" data-testid="loved-films">
            {loved.map((f) => (
              <LinkRow key={f.id} name={t.search.filmsLike(f.title, f.year)} href={likeHref(f)} />
            ))}
          </ul>
        </Group>
      )}

      {/* Only the status lines are announced, not every row of a new answer. */}
      <div className="search-status" role="status">
        {load.status === 'loading' && <p className="note" data-loading>{t.search.loading}</p>}
        {load.status === 'done' && !shownPerson && <Found answer={load.answer} />}
      </div>
      {load.status === 'error' && <LoadError testId="search-error" message={t.search.error} onRetry={() => search(query)} />}
      {load.status === 'done' && (
        // A press in the results says the search was worth keeping.
        <div className="search-groups" onClickCapture={() => remember(query)}>
          <Answer key={load.answer.query} answer={load.answer} person={shownPerson} />
        </div>
      )}
    </div>
  );
}

function Group({ title, note, action, children }: { title: string; note?: string; action?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section className="search-group" aria-labelledby={id}>
      <div className="search-group-head">
        <h2 className="section-title" id={id}>
          {title}
        </h2>
        {action}
      </div>
      {note && <p className="note">{note}</p>}
      {children}
    </section>
  );
}

/** What a search found, in words: the count is for assistive tech, the rest shows. */
function Found({ answer: { query, results, people, closest } }: { answer: SearchAnswer }) {
  const found = results.length + people.length;
  if (found === 0)
    return (
      <div className="state" data-testid="search-empty">
        <SearchX className="state-icon" aria-hidden="true" />
        <p>{t.search.empty(query)}</p>
        <Link className="tap-link" href="/">
          {t.search.toTonight}
        </Link>
      </div>
    );
  // A person's name matches no title, and is no near miss.
  return closest && people.length === 0 ? (
    <p className="note" data-testid="search-closest">
      {t.search.closest}
    </p>
  ) : (
    <p className="visually-hidden">{t.search.count(found, query)}</p>
  );
}

/** The groups of one answer, or one person's films. The changes made in the rows live as long as it shows. */
function Answer({ answer, person }: { answer: SearchAnswer; person?: PersonHit }) {
  const changes = useRowChanges();
  /** The films whose list mark changed here: on the list or not. */
  const [listed, setListed] = useState<ReadonlyMap<string, boolean>>(new Map());
  const ratings = useRatings({ say: changes.say, onChanged: noteRating });
  const films = answer.results.filter((h) => h.kind === 'film');
  const series = answer.results.filter((h) => h.kind === 'series');
  const top = films.find((h) => !h.via)?.film;

  const filmRow = (hit: FilmHit) => {
    const { film, state } = hit;
    const stored = storedRating(state.seenKind, state.rating);
    const level = ratings.levelOf(film.id, stored);
    const marked = listed.get(film.id) ?? state.onList;
    const ended = ratings.listEnded(film.id);
    const onList = marked && !ended;
    const show = (on: boolean, listEnded = false) => () => {
      setListed((m) => new Map(m).set(film.id, on));
      ratings.setListEnded(film.id, listEnded);
    };
    const add = { save: () => sendReaction(film.id, 'watchlist'), show: show(true) };
    const undoAdd = { save: ({ reactionId }: SavedReaction) => undoReaction(reactionId), show: show(marked, ended) };
    const take = { save: () => removeFromList(film.id, 'watchlist'), show: show(false) };
    return (
      <SearchFilmRow
        key={film.id}
        film={film}
        reason={person ? undefined : reasonOf(hit)}
        level={level}
        seen={ratings.seen(film.id, stored)}
        onList={onList}
        changes={changes}
        onToggleList={() => (onList ? changes.change(film.id, t.actions.removed(film.title), take, add) : changes.change(film.id, t.actions.added(film.title), add, undoAdd))}
        onRate={(next) => void ratings.rate(film, next, stored, onList)}
      />
    );
  };

  return (
    <>
      {films.length > 0 && (
        <Group title={person ? person.name : t.search.films} note={person && personLine(person)}>
          <ul className="film-rows film-rows-crops">{films.map(filmRow)}</ul>
        </Group>
      )}
      {series.length > 0 && (
        <Group title={t.search.series}>
          <ul className="film-rows film-rows-crops">
            {series.map((h) => (
              <SeriesRow key={h.series.id} series={h.series} initial={h.state} changes={changes} />
            ))}
          </ul>
        </Group>
      )}
      {answer.people.length > 0 && (
        <Group title={t.search.people}>
          <ul className="link-rows">
            {answer.people.map((p) => (
              <LinkRow key={p.id} name={p.name} value={personLine(p)} href={`/search?person=${p.id}`} testId="search-person" />
            ))}
          </ul>
        </Group>
      )}
      {top && (
        <Group title={t.search.ask}>
          <ul className="link-rows">
            <LinkRow name={t.search.filmsLike(top.title, top.year)} href={likeHref(top)} testId="search-like" />
          </ul>
        </Group>
      )}
      {changes.status}
    </>
  );
}

function SearchFilmRow({
  film,
  reason,
  level,
  seen,
  onList,
  changes,
  onToggleList,
  onRate,
}: {
  film: FilmHit['film'];
  reason?: string;
  level: RatingLevel | null;
  /** Marked as seen, rated or not. */
  seen: boolean;
  onList: boolean;
  changes: RowChanges;
  onToggleList(): void;
  onRate(next: RatingLevel | null): void;
}) {
  const [open, setOpen] = useState(false);
  const listAction = onList ? t.actions.onList : t.actions.watchlist;
  const hide = () =>
    changes.leave(
      film.id,
      t.actions.hidden(film.title),
      () => sendReaction(film.id, 'hide'),
      ({ reactionId }) => undoReaction(reactionId),
    );
  return (
    <FilmRow
      id={film.id}
      testId="search-film"
      title={film.title}
      art={film}
      facts={filmFacts(film)}
      line={[level ? t.search.rated[level] : seen && t.search.seen, onList && t.search.onList, reason].filter(Boolean).join(' · ')}
      action={
        <button type="button" className="button button-ghost button-small film-row-action" aria-pressed={onList} aria-label={t.search.actionLabel(listAction, film.title)} onClick={onToggleList} data-action="watchlist">
          {onList ? <Check className="icon" aria-hidden="true" /> : <Plus className="icon" aria-hidden="true" />}
          <span>{listAction}</span>
        </button>
      }
      open={open}
      onOpen={() => setOpen((o) => !o)}
      {...changes.row(film.id)}
    >
      {open && (
        <FilmDetail film={film}>
          <DetailSection title={t.detail.seen}>
            <RatingChoice title={film.title} value={level} onChange={onRate} />
            {/* A tap on the checked level takes a rated film off History; a film with no rating has no such level. */}
            {seen && !level && (
              <button type="button" className="link-button" onClick={() => onRate(null)} data-action="not_seen">
                {t.actions.notSeen}
              </button>
            )}
          </DetailSection>
          <button type="button" className="link-button film-row-remove" onClick={hide} data-action="hide">
            {t.actions.hide}
          </button>
        </FilmDetail>
      )}
    </FilmRow>
  );
}
