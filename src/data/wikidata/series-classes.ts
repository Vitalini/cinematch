/**
 * The Wikidata classes of a series. Kept apart from the series step so the server's read path
 * does not load the Wikidata pipeline.
 */

/** The series classes the step selects, with their English labels, checked before it starts. */
export const SERIES_CLASSES: Record<string, string> = {
  Q5398426: 'television series',
  Q581714: 'animated series',
  // Most animated shows (The Simpsons, South Park) carry only this newer class.
  Q117467246: 'animated television series',
  Q63952888: 'anime television series',
  Q1259759: 'miniseries',
};
export const MINISERIES_CLASS = 'Q1259759';
export const ANIMATED_CLASSES: readonly string[] = ['Q581714', 'Q117467246', 'Q63952888'];
