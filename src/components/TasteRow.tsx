'use client';

import { useEffect, useRef } from 'react';
import { genreLabel } from '../i18n/index.ts';
import type { FilmView } from '../server/films.ts';
import type { RatingLevel } from '../server/rating.ts';
import { cardGenre } from './film-label.ts';
import { FilmArt } from './FilmArt.tsx';
import { InlineMessage, type CardMessage } from './InlineMessage.tsx';
import { RatingChoice } from './RatingChoice.tsx';

/**
 * One film on Taste: its scene with the title, the year and genre, and the three ratings on it. What
 * the last save said stands under the scene, on the page colour.
 */
export function TasteRow({ film, level, message, onRate }: { film: FilmView; level: RatingLevel | null; message?: CardMessage; onRate(next: RatingLevel | null): void }) {
  const row = useRef<HTMLLIElement>(null);
  const acted = useRef(false);
  // Undo and "Try again" go away with their message: the focus goes to the rating they changed.
  useEffect(() => {
    if (acted.current) row.current?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')?.focus();
    acted.current = false;
  }, [message]);
  const genre = cardGenre(film);
  return (
    <li ref={row} className="taste-row" data-level={level ?? undefined} data-testid="onboarding-film" data-film-id={film.id}>
      <div className="scene-row on-night">
        <div className="scene-row-art">
          <FilmArt film={film} size="row" />
        </div>
        <div className="scene-text">
          <h3 className="scene-row-title">{film.title}</h3>
          <p className="scene-row-facts">{[film.year, genre && genreLabel(genre)].filter(Boolean).join(' · ')}</p>
        </div>
        <RatingChoice title={film.title} value={level} onChange={onRate} />
      </div>
      {message && (
        <div className="taste-row-message" onClick={() => (acted.current = true)}>
          <InlineMessage message={message} />
        </div>
      )}
    </li>
  );
}
