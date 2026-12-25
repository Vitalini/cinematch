import { describe, expect, it } from 'vitest';
import type { AxisPoint } from '../../engine/moods.ts';
import { GENRE_WEIGHTS, SCENE_FAMILIES } from '../palettes.ts';
import { sceneFor, sceneSvg, type Drawing, type SceneInput } from '../scene.ts';

const GENRES = Object.keys(GENRE_WEIGHTS);
const look = (step: number): AxisPoint => ({ tone: 1 + (step % 5), pace: 1 + ((step >> 2) % 5), intensity: 1 + ((step >> 3) % 5), complexity: 1 + ((step >> 5) % 5) });
const draw = (film: SceneInput, drawing: Drawing = 'full') => sceneSvg(sceneFor(film), drawing);
/** Every element counts, also the root, the gradients and their stops. */
const nodes = (svg: string) => svg.match(/<[a-z]/gi)!.length;

const LIMITS = { full: { nodes: 120, bytes: 24_000 }, thumb: { nodes: 40, bytes: 6_000 } } as const;

/** 500 made-up films over all genres and all steps of the four axes. */
const films: SceneInput[] = Array.from({ length: 500 }, (_, i) => ({ id: `Q${i * 7919 + 13}`, genre: GENRES[i % GENRES.length]!, look: look(i) }));

describe('a film scene', () => {
  it('is the same text for the same film, each time', () => {
    for (const film of films.slice(0, 40)) expect(draw({ ...film })).toBe(draw({ ...film }));
  });

  it('differs between two films of one genre and one look, and between the themes', () => {
    const film = { genre: 'drama', look: look(1) };
    expect(draw({ ...film, id: 'Q1' })).not.toBe(draw({ ...film, id: 'Q2' }));
    expect(draw({ ...film, id: 'Q1', theme: 'light' })).not.toBe(draw({ ...film, id: 'Q1' }));
  });

  it('is a whole picture for every genre, for sport, an unknown genre, no genre and no mood tags', () => {
    expect(GENRES).toHaveLength(20);
    const odd: SceneInput[] = [{ id: 'Q1', genre: null, look: look(3) }, { id: 'Q1', genre: 'constructor', look: look(3) }, { id: 'Q1', genre: 'drama' }, { id: '', genre: undefined }];
    for (const film of [...GENRES.map((genre) => ({ id: 'Q1', genre, look: look(3) })), ...odd]) {
      for (const drawing of ['full', 'thumb'] as const) {
        const svg = draw(film, drawing);
        expect(svg, `${film.genre}`).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 1280 720" .*<\/svg>$/);
        expect(svg, `${film.genre}`).not.toMatch(/NaN|undefined|null|Infinity/);
        // Each gradient that a shape names is there.
        for (const [, name] of svg.matchAll(/url\(#(\w+)\)/g)) expect(svg).toContain(`id="${name}"`);
        expect(svg.match(/<g /g)?.length).toBe(svg.match(/<\/g>/g)?.length);
      }
    }
  });

  it('draws all 16 families in four compositions each', () => {
    const seen = new Set(Array.from({ length: 4000 }, (_, i) => sceneFor({ id: `Q${i}`, genre: GENRES[i % GENRES.length]!, look: look(i) })).map((s) => `${s.family} ${s.shot}`));
    expect(seen.size).toBe(SCENE_FAMILIES.length * 4);
  });

  it('stays inside its limits of elements and bytes', () => {
    for (const film of films) {
      for (const drawing of ['full', 'thumb'] as const) {
        const svg = draw(film, drawing);
        expect(nodes(svg), `${film.id} ${drawing}`).toBeLessThanOrEqual(LIMITS[drawing].nodes);
        expect(Buffer.byteLength(svg), `${film.id} ${drawing}`).toBeLessThanOrEqual(LIMITS[drawing].bytes);
      }
    }
  });

  it('repeats a picture in under 5% of the sets of five films of one genre and one tone', () => {
    for (const genre of ['music', 'western', 'drama']) {
      let repeats = 0;
      for (let set = 0; set < 1000; set++) {
        const looks = Array.from({ length: 5 }, (_, i) => {
          const s = sceneFor({ id: `Q${set * 31 + i * 104_729}`, genre, look: look(2) });
          return [s.family, s.shot, s.horizon, s.mirror, s.light].join(' ');
        });
        if (new Set(looks).size < 5) repeats++;
      }
      expect(repeats, genre).toBeLessThan(50);
    }
  });

  it('holds no script, no filter, no outside address and nothing that the film brings as text', () => {
    const id = '"><script>alert(1)</script>';
    for (const svg of [draw({ id, genre: id }), ...films.slice(0, 64).map((f) => draw(f))]) {
      expect(svg).not.toMatch(/<script|<text|<image|<use|<foreignObject|<filter|href|alert|\son\w+=/i);
      expect(svg.match(/https?:\/\/[^"]+/g)).toEqual(['http://www.w3.org/2000/svg']);
      expect(svg).not.toMatch(/url\((?!#)/);
    }
  });
});
