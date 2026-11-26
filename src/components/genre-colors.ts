/** The colour of a card's typographic block, by primary genre. */
const GENRE_COLORS: Record<string, string> = {
  action: '#c2413b',
  adventure: '#2f7d55',
  animation: '#e07a3f',
  biography: '#62788c',
  comedy: '#d99a1e',
  crime: '#5b4a8b',
  documentary: '#6f7f91',
  drama: '#9a4f2c',
  family: '#c9932b',
  fantasy: '#7a52a8',
  history: '#8c6a43',
  horror: '#7d1f24',
  music: '#b4507a',
  mystery: '#3f4f78',
  romance: '#c25a72',
  science_fiction: '#1f8a8a',
  sport: '#2f6fd1',
  thriller: '#34567d',
  war: '#5f6b4a',
  western: '#a85f22',
};

export const genreColor = (genre: string | null) => (genre && GENRE_COLORS[genre]) || '#6f7f91';
