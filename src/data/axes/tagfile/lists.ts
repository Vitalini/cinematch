/**
 * The fixed film lists of the tagging run and its reports. A film is matched by its folded title
 * and its year, so a list needs no ids that could drift.
 */
import { readFileSync } from 'node:fs';
import { fromRoot } from '../../../paths.ts';
import { normalizeTitle } from '../../../server/search.ts';

export const RUBRIC_FILE = fromRoot('src', 'data', 'axes', 'rubric.txt');

export type Listed = readonly [title: string, year: number];

/** Films whose tags the validation report prints; never in the rubric, a prompt or the anchors. */
export const SMOKE_ALARM: readonly Listed[] = [
  ['Oldboy', 2003], ['Sense and Sensibility', 1995], ['Romancing the Stone', 1984], ['Match Point', 2005], ['Dog Day Afternoon', 1975],
  ['The Substance', 2024], ['Eyes Wide Shut', 1999], ['Rain Man', 1988], ['Belle de Jour', 1967], ['American Graffiti', 1973],
  ['The King of Comedy', 1982], ['Germany Year Zero', 1948], ['Melancholia', 2011], ['Trainspotting', 1996], ['Cries and Whispers', 1972],
  ['Titanic', 1997], ['Elf', 2003], ['Paddington 2', 2017], ['The Princess Bride', 1987], ['Mary Poppins', 1964],
  ["It's a Wonderful Life", 1946], ['Lost in Translation', 2003], ['Se7en', 1995], ['The Shining', 1980], ['Amélie', 2001],
  ['Mad Max: Fury Road', 2015], ["Schindler's List", 1993], ['Airplane!', 1980], ['The Godfather', 1972], ['My Neighbor Totoro', 1988],
  ['City Lights', 1931], ['Gigi', 1958], ['The Odd Couple', 1968], ['Poltergeist', 1982], ['In the Bedroom', 2001],
  ['Jaws', 1975], ['Vertigo', 1958], ['Badlands', 1973], ['Dr. No', 1962], ['The Sting', 1973],
  ['Akira', 1988], ['Perfect Blue', 1997], ['Watership Down', 1978], ['The Man from Earth', 2007], ['Next Gen', 2018],
  ['Sisters', 1972], ['The Sixth Sense', 1999], ['Halloween', 1978], ['The Wicker Man', 2006], ['Blue Velvet', 1986],
  ['Avatar', 2009], ['Song of the South', 1946], ['South Park: Bigger, Longer & Uncut', 1999], ['Borat', 2006],
];

/** The 40 named animated titles the new catalogue must hold, with their ids as measured. */
export const NAMED_TITLES: ReadonlyArray<readonly [id: string, title: string, year: number]> = [
  ['Q171048', 'Toy Story', 1995], ['Q187278', 'Toy Story 3', 2010], ['Q132863', 'Finding Nemo', 2003], ['Q187726', 'Monsters, Inc.', 2001],
  ['Q213326', 'The Incredibles', 2004], ['Q170035', 'Ratatouille', 2007], ['Q104905', 'WALL-E', 2008], ['Q174811', 'Up', 2009],
  ['Q6144664', 'Inside Out', 2015], ['Q5815826', 'Coco', 2017], ['Q134430', 'Snow White and the Seven Dwarfs', 1937], ['Q4341553', 'Pinocchio', 1940],
  ['Q43051', 'Bambi', 1942], ['Q191753', 'Cinderella', 1950], ['Q190135', 'The Little Mermaid', 1989], ['Q179673', 'Beauty and the Beast', 1991],
  ['Q215518', 'Aladdin', 1992], ['Q36479', 'The Lion King', 1994], ['Q246283', 'Frozen', 2013], ['Q18647981', 'Moana', 2016],
  ['Q155653', 'Spirited Away', 2001], ['Q39571', 'My Neighbor Totoro', 1988], ['Q186572', 'Princess Mononoke', 1997], ['Q29011', "Howl's Moving Castle", 2004],
  ['Q196602', "Kiki's Delivery Service", 1989], ['Q274520', 'Grave of the Fireflies', 1988], ['Q498577', 'Castle in the Sky', 1986], ['Q236728', 'Ponyo', 2008],
  ['Q483815', 'Shrek', 2001], ['Q485983', 'Shrek 2', 2004], ['Q373096', 'How to Train Your Dragon', 2010], ['Q129193', 'Kung Fu Panda', 2008],
  ['Q174555', 'Madagascar', 2005], ['Q1905968', 'Akira', 1988], ['Q1205051', 'Perfect Blue', 1997], ['Q21697406', 'Your Name', 2016],
  ['Q29588607', 'Spider-Man: Into the Spider-Verse', 2018], ['Q867283', 'The Iron Giant', 1999], ['Q477965', 'Persepolis', 2007], ['Q2165639', 'Watership Down', 1978],
];

/** The 20 seeds of the "like X" measure. */
export const SEED_FILMS: readonly Listed[] = [
  ['Arrival', 2016], ['Alien', 1979], ['The Godfather', 1972], ['Notting Hill', 1999], ['Casablanca', 1942],
  ['The Shining', 1980], ['Heat', 1995], ['Die Hard', 1988], ['When Harry Met Sally...', 1989], ['The Silence of the Lambs', 1991],
  ['Inception', 2010], ['Jurassic Park', 1993], ['The Grand Budapest Hotel', 2014], ['Paddington 2', 2017], ['E.T. the Extra-Terrestrial', 1982],
  ['Toy Story', 1995], ['Spirited Away', 2001], ['Home Alone', 1990], ['Fargo', 1996], ['In the Mood for Love', 2000],
];

export interface RubricAnchor {
  title: string;
  year: number;
  tone: number;
  pace: number;
  intensity: number;
  complexity: number;
  family: number;
  age: number;
}

/** The anchor films of the rubric: `<title> (<year>)  t p i c  family f  age a`. */
export function rubricAnchors(text = readFileSync(RUBRIC_FILE, 'utf8')): RubricAnchor[] {
  return [...text.matchAll(/^(.+?) \((\d{4})\)\s+([1-5]) ([1-5]) ([1-5]) ([1-5])\s+family ([01])\s+age (\d+)$/gm)].map((m) => ({
    title: m[1]!.trim(),
    year: Number(m[2]),
    tone: Number(m[3]),
    pace: Number(m[4]),
    intensity: Number(m[5]),
    complexity: Number(m[6]),
    family: Number(m[7]),
    age: Number(m[8]),
  }));
}

const keyOf = (title: string, year: number | null) => `${normalizeTitle(title)}|${year ?? ''}`;

/** The ids of the catalogue films on a list, by folded title and year. */
export function matchListed(films: ReadonlyArray<{ id: string; title: string; year: number | null }>, list: readonly Listed[]): Set<string> {
  const wanted = new Set(list.map(([t, y]) => keyOf(t, y)));
  return new Set(films.filter((f) => wanted.has(keyOf(f.title, f.year))).map((f) => f.id));
}
