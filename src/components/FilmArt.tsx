'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Shot } from '../art/scene.ts';
import { artAddress, artGround, type ArtFilm, type ArtSize } from './film-art.ts';
import { useDark } from './theme-choice.ts';

/** How far outside the screen a picture is drawn already. */
const NEAR = '600px 0px';

/**
 * The film's own scene. It fills its parent, and the parent sets the size, so the picture never moves
 * the page. The box has the scene's colours from the first paint; the picture comes when the box is
 * near the screen. A box in a `hidden` card has no place, so it draws nothing. The title always
 * stands beside the picture, so the picture has no words of its own. `shot` is the composition the
 * film has in its list (`listShots`); without it the film shows its own. `near` is the distance from
 * the screen at which the picture comes.
 */
export function FilmArt({ film, size, shot, near: margin = NEAR }: { film: ArtFilm; size: ArtSize; shot?: Shot; near?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  const theme = useDark() ? 'dark' : 'light';
  const ground = useMemo(() => artGround(film), [film]);

  useEffect(() => {
    if (near) return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { rootMargin: margin });
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, [near, margin]);

  return (
    <span ref={box} className={`film-art film-art-${size}`} style={{ background: ground }} data-testid="film-art">
      {near && <img src={artAddress(film, size, theme, shot)} alt={''} decoding="async" draggable={false} />}
    </span>
  );
}
