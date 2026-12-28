'use client';

import { ArrowUpRight, Check, ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { genreLabel, t } from '../i18n/index.ts';
import type { ProfileReleaseItem } from '../server/releases.ts';
import type { ArtFilm } from './film-art.ts';
import { DetailSection, FilmDetail } from './FilmDetail.tsx';
import { shownGenre } from './film-label.ts';
import { FilmRow } from './FilmRow.tsx';
import { InlineMessage, Marked } from './InlineMessage.tsx';
import { useRatings, type PageMarks } from './useRatings.ts';
import { useRowChanges } from './useRowChanges.tsx';

const plain = ({ genres }: Pick<ProfileReleaseItem, 'genres'>) => ({ genres, primaryGenre: genres[0] ?? null });

/** What the picture of a listed film is drawn from: its card, else the genres of the item. */
export const releaseArt = (item: ProfileReleaseItem): ArtFilm => item.film ?? { id: item.id, ...plain(item) };

const channelNames = (item: Pick<ProfileReleaseItem, 'channels'>) => item.channels.map((c) => t.releases.channels[c]);

/** Facts on one line. It breaks after a dot, so no line starts with one. */
export const factsLine = (facts: readonly string[]) => facts.join('\u00a0· ');

/**
 * The lines "Released 4 December 2026" and "Cinema release · Comedy", and of a film to come "Expected 26
 * March 2027" and "Comedy". What nobody states is left out. On a narrow phone the day may go to a new line.
 */
export function releaseFacts(item: Pick<ProfileReleaseItem, 'releaseDate' | 'channels' | 'genres'>, soon = false): string[] {
  const genre = shownGenre(plain(item));
  const day = soon ? t.releases.expected(item.releaseDate) : t.releases.released(item.releaseDate);
  const kinds = [...(soon ? [] : channelNames(item)), ...(genre ? [genreLabel(genre)] : [])];
  return [day.replaceAll(' ', '\u00a0').replace('\u00a0', ' '), factsLine(kinds.map((kind) => kind.replaceAll(' ', '\u00a0')))].filter(Boolean);
}

/** The stated days, the same day from two sources as one: `["4 December 2026", "Ireland · Cinema release · Wikipedia, Wikidata"]`. */
export function releaseDays(releases: ProfileReleaseItem['releases']): Array<[day: string, facts: string]> {
  const days = new Map<string, { day: string; words: string[]; sources: Set<string> }>();
  for (const { day, country, placeKind, channel, source } of releases) {
    const words = [placeKind === 'event' && t.releases.event, country, channel && t.releases.channels[channel]].filter((w): w is string => !!w);
    const key = [day, ...words].join('|');
    const entry = days.get(key) ?? { day, words, sources: new Set() };
    entry.sources.add(t.releases.sources[source]);
    days.set(key, entry);
  }
  return [...days.values()].sort((a, b) => a.day.localeCompare(b.day)).map(({ day, words, sources }) => [t.releases.day(day), [...words, [...sources].join(', ')].join(' · ')]);
}

/** All that is known of a film without a card. What no source states is left out, and nothing is made up for it. */
function ReleasePanel({ item, soon }: { item: ProfileReleaseItem; soon: boolean }) {
  // A stated day that is still to come, such as a later cinema release, is not a release yet. A film to come can
  // have a day that is past, such as a festival; its day is expected until the calendar of the viewer has passed it.
  const now = new Date();
  const today = (soon ? new Date(now.getTime() - now.getTimezoneOffset() * 60_000) : now).toISOString().slice(0, 10);
  const [past, expected] = [false, true].map((later) => releaseDays(item.releases.filter((r) => (r.day > today || (soon && r.day === today)) === later)));
  const facts = [
    item.genres.length > 0 && [t.releases.genre, item.genres.map(genreLabel).join(', ')],
    item.runtimeMin != null && [t.releases.runtime, t.card.minutes(item.runtimeMin)],
    [t.releases.channel, channelNames(item).join(', ') || t.releases.noChannel],
  ].filter((f): f is string[] => !!f);
  const list = (rows: readonly (readonly string[])[]) => (
    <dl className="detail-facts release-facts">
      {rows.map(([name, value]) => (
        <div key={`${name} ${value}`}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
  return (
    <>
      <DetailSection title={t.detail.about}>{list(facts)}</DetailSection>
      {past!.length > 0 && <DetailSection title={t.releases.days}>{list(past!)}</DetailSection>}
      {expected!.length > 0 && <DetailSection title={t.releases.expectedDays}>{list(expected!)}</DetailSection>}
      <p className="card-source">
        <a href={item.articleUrl} target="_blank" rel="noopener noreferrer" aria-label={t.card.wikipediaLink(item.title)}>
          {t.card.readMore}
          <ArrowUpRight className="icon" aria-hidden="true" />
        </a>
      </p>
    </>
  );
}

/** The films put on My list from a release list, kept while the rows open, close and change their order. */
export function useReleaseSaves(page?: PageMarks) {
  const changes = useRowChanges();
  const marks = useRatings({ page, say: changes.say });
  const initialOf = (item: ProfileReleaseItem) => ({ rating: null, onList: item.onList });
  const isListed = (item: ProfileReleaseItem) => marks.marksOf(item.id, initialOf(item)).onList;
  const toggle = (item: ProfileReleaseItem) =>
    void (isListed(item)
      ? marks.mark(item, { list: 'watchlist' }, { initial: initialOf(item), text: t.actions.removedHere })
      : marks.mark(item, { kind: 'watchlist' }, { initial: initialOf(item), text: t.actions.onList, undo: false }));
  return { isListed, toggle, messageOf: (id: string) => changes.row(id).message, status: changes.status };
}
export type ReleaseSaves = ReturnType<typeof useReleaseSaves>;

/**
 * What an open film shows: a catalogue film its card's detail and "Add to list", any other film, and
 * each film to come (`soon`), the facts of the list.
 */
export function ReleaseDetail({ item, saves, soon = false }: { item: ProfileReleaseItem; saves: ReleaseSaves; soon?: boolean }) {
  const { film } = item;
  if (!film || soon) return <ReleasePanel item={item} soon={soon} />;
  const listed = saves.isListed(item);
  const message = saves.messageOf(item.id);
  return (
    <>
      <div>
        <button type="button" className="button button-ghost" aria-pressed={listed} onClick={() => saves.toggle(item)} data-action="watchlist">
          {listed ? <Check className="icon" aria-hidden="true" /> : <Plus className="icon" aria-hidden="true" />}
          {listed ? t.actions.onList : t.actions.watchlist}
        </button>
        {message && <InlineMessage message={message} />}
      </div>
      {/* The cover stands in the row already. */}
      <FilmDetail film={film} reasons={item.reasons} shownReason={item.why} poster={false} />
    </>
  );
}

/** The line of a film that the order of taste compared: the reason its card would give. */
export const releaseReason = ({ why, whyTitle }: ProfileReleaseItem): ReactNode => why && <Marked text={why} mark={whyTitle} />;

export interface ReleaseRowProps {
  item: ProfileReleaseItem;
  /** The film joined the list since the visit before. */
  isNew: boolean;
  saves: ReleaseSaves;
  /** A film to come: its day is an expected one. */
  soon?: boolean;
  startOpen?: boolean;
  /** The region beside the list that shows the film. Without it the row opens in place. */
  pane?: { id: string; current: boolean; show(): void };
}

/** One film of the new releases: a tap opens it in place, or in the pane beside the list. */
export function ReleaseRow({ item, isNew, saves, soon = false, startOpen = false, pane }: ReleaseRowProps) {
  const [opened, setOpened] = useState(startOpen);
  const Chevron = pane ? ChevronRight : ChevronDown;
  return (
    <FilmRow
      id={item.id}
      testId="release-row"
      title={item.title}
      art={releaseArt(item)}
      // The first screen of a phone decodes six pictures at most.
      artNear="0px"
      facts={releaseFacts(item, soon)}
      line={releaseReason(item)}
      end={
        <>
          {isNew && <span>{t.releases.fresh}</span>}
          <Chevron className="icon film-row-chevron" aria-hidden="true" />
        </>
      }
      pane={pane?.id}
      open={pane ? pane.current : opened}
      onOpen={pane ? pane.show : () => setOpened(!opened)}
    >
      {!pane && opened && <ReleaseDetail item={item} saves={saves} soon={soon} />}
    </FilmRow>
  );
}

/** The places of the rows while the list loads. */
export const ReleaseSkeleton = ({ rows }: { rows: number }) => (
  <div className="film-rows film-rows-crops" aria-hidden="true">
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className="film-row-main">
        <div className="film-row-crop skeleton-block" />
        <div className="film-row-text">
          <div className="skeleton-line" />
          <div className="skeleton-line short" />
        </div>
      </div>
    ))}
  </div>
);
