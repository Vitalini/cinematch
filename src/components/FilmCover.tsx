import type { CSSProperties, ReactNode } from 'react';
import { genreLabel, t } from '../i18n/index.ts';
import type { FilmView } from '../server/films.ts';
import { coverOf, titleSize, type Cover } from './cover-art.ts';

type Variant = 'card' | 'tile' | 'thumb';
/** What a cover reads: a film, or a series with its start year. */
export type CoverTitle = Pick<FilmView, 'id' | 'title' | 'primaryGenre' | 'year' | 'look' | 'tmdb'>;

/** The motif drawn over the cover gradient, in a 100×100 box cropped to the frame. */
function Motif({ c }: { c: Cover }) {
  const x = 15 + c.seedX * 70;
  const y = 10 + c.seedY * 35;
  let shapes: ReactNode;
  switch (c.motif) {
    case 'rings':
      shapes = [10, 19, 28, 37, 46, 55].map((r) => <circle key={r} cx={x} cy={y} r={r} fill="none" stroke="currentColor" strokeWidth="1.3" />);
      break;
    case 'rays':
      shapes = Array.from({ length: 9 }, (_, i) => <path key={i} d={`M${x} -6 L${-40 + i * 22} 110 L${-31 + i * 22} 110 Z`} fill="currentColor" opacity={i % 2 ? 0.55 : 1} />);
      break;
    case 'bands':
      shapes = Array.from({ length: 7 }, (_, i) => <rect key={i} x="-5" y={6 + i * 7.5} width="110" height={3.6 - i * 0.35} fill="currentColor" />);
      break;
    case 'dots':
      shapes = Array.from({ length: 70 }, (_, i) => {
        const col = i % 10;
        const row = Math.floor(i / 10);
        return <circle key={i} cx={5 + col * 10 + (row % 2) * 5} cy={6 + row * 8.5} r={Math.max(0.4, 2.6 - row * 0.32 - Math.abs(col * 10 - x) * 0.012)} fill="currentColor" />;
      });
      break;
    case 'orb':
      shapes = (
        <>
          <circle cx={x} cy={y + 6} r="24" fill="currentColor" />
          <circle cx={x} cy={y + 6} r="31" fill="none" stroke="currentColor" strokeWidth="1" />
          <circle cx={x} cy={y + 6} r="37" fill="none" stroke="currentColor" strokeWidth="0.6" />
        </>
      );
      break;
    case 'lines':
      shapes = Array.from({ length: 18 }, (_, i) => <line key={i} x1={-60 + i * 9} y1="-5" x2={-60 + i * 9 + 55 * (c.seedX > 0.5 ? 1 : -1) + 60} y2="105" stroke="currentColor" strokeWidth="1.1" />);
      break;
  }
  return (
    <svg className="cover-motif" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      {shapes}
    </svg>
  );
}

/**
 * A title's cover: the TMDB poster when one is stored, else generated art with the title set
 * on it. The art repeats the title for the eye only; the card names the title for assistive tech.
 * `thumb` covers are too small for a title and carry its first letter instead. `kind` labels a
 * title that is not a film ("Series") on the cover itself.
 */
export function FilmCover({ film, variant, kind }: { film: CoverTitle; variant: Variant; kind?: string }) {
  const poster = film.tmdb?.posterUrl;
  if (poster)
    return (
      <div className={`cover cover-${variant} has-poster`}>
        <img className="cover-poster" src={poster} alt={t.card.posterAlt(film.title)} loading="lazy" data-testid="tmdb-poster" />
      </div>
    );
  const c = coverOf(film);
  const style = { '--h': c.hue, '--h2': c.hue2, '--s': `${c.saturation}%`, '--l': `${c.light}%`, '--l2': `${c.light2}%`, '--a': `${c.angle}deg` } as CSSProperties;
  return (
    <div className={`cover cover-${variant} cover-${c.type}`} style={style} data-motif={c.motif} aria-hidden="true">
      <Motif c={c} />
      {variant === 'thumb' ? (
        <span className="cover-monogram">{film.title.replace(/^(the|a|an)\s+/i, '').charAt(0)}</span>
      ) : (
        <>
          <span className="cover-top">
            <span>{[kind, film.primaryGenre ? genreLabel(film.primaryGenre) : null].filter(Boolean).join(' · ')}</span>
            <span className="num">{film.year ?? ''}</span>
          </span>
          <span className={`cover-title cover-title-${titleSize(film.title)}`}>{film.title}</span>
        </>
      )}
    </div>
  );
}
