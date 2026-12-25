'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { Shot } from '../art/scene.ts';
import { filmImageAddress, type ImageKind } from '../data/tmdb/image-address.ts';
import { artAddress, artGround, type ArtFilm, type ArtSize } from './film-art.ts';
import { followImage, imageSize, imageStarts, useFilmImages } from './film-image.ts';
import { useDark } from './theme-choice.ts';

/** How far outside the screen a picture is drawn already. */
const NEAR = '600px 0px';
/** As --dur-fast: how long an image takes to cover the scene. */
const FADE_MS = 180;

interface FilmArtProps {
  film: ArtFilm;
  size: ArtSize;
  /** The composition the film has in its list (`listShots`); without it the film shows its own. */
  shot?: Shot;
  /** The distance from the screen at which the picture comes. */
  near?: string;
  /** Always the scene, also when the film has an image. */
  drawn?: boolean;
}

/**
 * The film's picture: while film images are on, its poster in a small place and its backdrop in a wide
 * one; else its own scene. It fills its parent, and the parent sets the size, so the picture never moves
 * the page. The box has the scene's colours from the first paint; the picture comes when the box is near
 * the screen. A box in a `hidden` card has no place, so it draws nothing. The title always stands beside the picture, so the
 * picture has no words of its own.
 */
export function FilmArt({ film, size, shot, near: margin = NEAR, drawn = false }: FilmArtProps) {
  const box = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  const ground = useMemo(() => artGround(film), [film]);
  const kind = size === 'thumb' ? 'poster' : 'backdrop';
  const tag = useFilmImages() && !drawn ? film.images?.[kind] : undefined;

  useEffect(() => {
    if (near) return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { rootMargin: margin });
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, [near, margin]);

  const scene = <Scene film={film} size={size} shot={shot} />;
  return (
    <span ref={box} className={`film-art film-art-${size}`} style={{ background: ground }} data-testid="film-art">
      {near && (tag ? <Photo key={`${film.id} ${tag}`} box={box} filmId={film.id} kind={kind} tag={tag} scene={scene} /> : scene)}
    </span>
  );
}

function Scene({ film, size, shot }: Pick<FilmArtProps, 'film' | 'size' | 'shot'>) {
  const theme = useDark() ? 'dark' : 'light';
  return <img src={artAddress(film, size, theme, shot)} alt={''} decoding="async" draggable={false} />;
}

/**
 * An image of the film. The scene is drawn only when the image must wait, is late or fails, because it is a
 * decoded picture too; it leaves once the image has covered it.
 */
function Photo({ box, filmId, kind, tag, scene }: { box: RefObject<HTMLSpanElement | null>; filmId: string; kind: ImageKind; tag: string; scene: ReactNode }) {
  const image = useRef<HTMLImageElement>(null);
  const load = useRef({ waited: 0, done: () => {} });
  const [address, setAddress] = useState<string | null>(null);
  const [standIn, setStandIn] = useState(false);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    // On a phone the box of the open film is wider than what shows of it, so its parent is measured.
    const { clientWidth, clientHeight } = box.current!.parentElement!;
    const next = filmImageAddress(filmId, kind, imageSize(kind, clientWidth, clientHeight, devicePixelRatio), tag);
    const asked = performance.now();
    const start = (done: () => void) => {
      load.current = { waited: performance.now() - asked, done };
      setAddress(next);
    };
    return imageStarts.ask(next, !matchMedia('(min-width: 640px)').matches, start, () => setStandIn(true));
  }, [box, filmId, kind, tag]);

  useEffect(() => {
    if (!address) return;
    return followImage(
      () => image.current!.decode(),
      (now) => {
        if (now !== 'late') load.current.done();
        if (now === 'shown') return setShown(true);
        setStandIn(true);
        if (now === 'late') return;
        imageStarts.fail(address);
        setAddress(null);
      },
      load.current.waited,
    );
  }, [address]);

  useEffect(() => {
    if (!shown) return;
    const covered = setTimeout(() => setStandIn(false), FADE_MS);
    return () => clearTimeout(covered);
  }, [shown]);

  return (
    <>
      {standIn && scene}
      {address && <img ref={image} className={kind === 'poster' ? 'film-photo film-poster' : 'film-photo'} src={address} alt={''} decoding="async" draggable={false} data-shown={shown || undefined} />}
    </>
  );
}
