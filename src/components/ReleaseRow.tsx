'use client';

import { ArrowUpRight, Check, ChevronDown, Plus } from 'lucide-react';
import { useState } from 'react';
import { genreLabel, t } from '../i18n/index.ts';
import type { ProfileReleaseItem } from '../server/releases.ts';
import { removeFromList, sendReaction } from './feedback-client.ts';
import type { ArtFilm } from './film-art.ts';
import { DetailSection, FilmDetail } from './FilmDetail.tsx';
import { shownGenre } from './film-label.ts';
import { FilmRow } from './FilmRow.tsx';
import { InlineMessage } from './InlineMessage.tsx';
import type { RowChanges } from './useRowChanges.tsx';

const plain = ({ genres }: Pick<ProfileReleaseItem, 'genres'>) => ({ genres, primaryGenre: genres[0] ?? null });

/** What the picture of a listed film is drawn from: its card, else the genres of the item. */
export const releaseArt = (item: ProfileReleaseItem): ArtFilm => item.film ?? { id: item.id, ...plain(item) };

const channelNames = (item: Pick<ProfileReleaseItem, 'channels'>) => item.channels.map((c) => t.releases.channels[c]);

/** "Released 4 December 2026 · Cinema release · Comedy". A channel nobody states is left out; a line breaks before a dot, and on a narrow phone before the day. */
export function releaseFacts(item: Pick<ProfileReleaseItem, 'releaseDate' | 'channels' | 'genres'>): string {
  const genre = shownGenre(plain(item));
  return [t.releases.released(item.releaseDate), ...channelNames(item), genre && genreLabel(genre)]
    .filter((fact) => !!fact)
    .map((fact) => fact!.replaceAll(' ', '\u00a0'))
    .join(' ·\u00a0')
    .replace('\u00a0', ' ');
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
function ReleasePanel({ item }: { item: ProfileReleaseItem }) {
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
      {item.releases.length > 0 && <DetailSection title={t.releases.days}>{list(releaseDays(item.releases))}</DetailSection>}
      <p className="card-source">
        <a href={item.articleUrl} target="_blank" rel="noopener noreferrer" aria-label={t.card.wikipediaLink(item.title)}>
          {t.card.readMore}
          <ArrowUpRight className="icon" aria-hidden="true" />
        </a>
      </p>
    </>
  );
}

/**
 * One film of the new releases. A tap opens it in place: a catalogue film shows its card's detail and
 * "Add to list", any other film the facts of the list. `isNew` marks a film that joined since the
 * visit before.
 */
export function ReleaseRow({ item, isNew, changes }: { item: ProfileReleaseItem; isNew: boolean; changes: RowChanges }) {
  const [open, setOpen] = useState(false);
  const [listed, setListed] = useState(item.onList);
  const { id, title, film } = item;
  const { message } = changes.row(id);
  const toggleListed = () => {
    const add = { save: () => sendReaction(id, 'watchlist'), show: () => setListed(true) };
    const remove = { save: () => removeFromList(id, 'watchlist'), show: () => setListed(false) };
    if (listed) void changes.change(id, t.actions.removedHere, remove, add);
    else void changes.change(id, t.actions.onList, add);
  };
  return (
    <FilmRow
      id={id}
      testId="release-row"
      title={title}
      art={releaseArt(item)}
      // The shelf stands under the picks, whose screen decodes six pictures at most.
      artNear="0px"
      facts={releaseFacts(item)}
      end={
        <>
          {isNew && <span>{t.releases.fresh}</span>}
          <ChevronDown className="icon film-row-chevron" aria-hidden="true" />
        </>
      }
      open={open}
      onOpen={() => setOpen(!open)}
    >
      {open &&
        (film ? (
          <>
            <div>
              <button type="button" className="button button-ghost" aria-pressed={listed} onClick={toggleListed} data-action="watchlist">
                {listed ? <Check className="icon" aria-hidden="true" /> : <Plus className="icon" aria-hidden="true" />}
                {listed ? t.actions.onList : t.actions.watchlist}
              </button>
              {message && <InlineMessage message={message} />}
            </div>
            <FilmDetail film={film} />
          </>
        ) : (
          <ReleasePanel item={item} />
        ))}
    </FilmRow>
  );
}
