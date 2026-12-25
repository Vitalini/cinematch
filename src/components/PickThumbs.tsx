import type { Shot } from '../art/scene.ts';
import { t } from '../i18n/index.ts';
import type { FilmView } from '../server/films.ts';
import { filmFacts } from './film-label.ts';
import { FilmArt } from './FilmArt.tsx';

/**
 * The films of the set as pictures that open one of them: a row on a phone, and on a laptop a list
 * of the other films with their titles. `shots` holds the composition of each film in this list.
 */
export function PickThumbs({ films, shots, open, onOpen }: { films: readonly FilmView[]; shots: readonly Shot[]; open: number; onOpen(index: number): void }) {
  return (
    <div className="pick-thumbs" role="group" aria-label={t.tonight.yourPicks(films.length)} data-testid="pick-thumbs">
      <p className="pick-thumbs-title" aria-hidden="true">
        {t.tonight.resultsTitle(films.length)}
      </p>
      {films.map((film, i) => (
        <button key={film.id} type="button" className="pick-thumb" aria-label={film.title} aria-current={i === open || undefined} onClick={() => onOpen(i)}>
          <span className="pick-thumb-art">
            <FilmArt film={film} size="thumb" shot={shots[i]} />
          </span>
          <span className="pick-thumb-text">
            <span className="pick-thumb-name">{film.title}</span>
            <span className="card-facts">{filmFacts(film)}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
