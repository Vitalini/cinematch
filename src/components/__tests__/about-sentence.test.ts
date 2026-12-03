import { describe, expect, it } from 'vitest';
import { EMPTY_ABOUT, type AboutYou } from '../../server/about-answers.ts';
import { aboutSentence } from '../about-sentence.ts';

const about = (a: Partial<AboutYou>): AboutYou => ({ ...EMPTY_ABOUT, ...a });

describe('the starting-point sentence', () => {
  it('names every answer in a fixed order', () => {
    const all = about({ lovedGenres: ['comedy', 'drama'], neverGenres: ['horror'], eras: ['1990s_2000s'], intensity: 'gentle', watchWith: ['kids'] });
    expect(aboutSentence(all)).toBe('You love comedies and dramas, never want horror films, like the 1990s and 2000s, keep it gentle and usually watch with kids.');
  });

  it('says only what was answered', () => {
    expect(aboutSentence(about({ intensity: 'anything' }))).toBe('You take any intensity.');
    expect(aboutSentence(about({ watchWith: ['alone', 'kids'] }))).toBe('You usually watch alone and with kids.');
    expect(aboutSentence(about({ intensity: 'some_tension', eras: ['classics', '2010s_now'] }))).toBe('You like classics from before 1970 and films from 2010 on and keep it to some tension.');
  });

  it('keeps the viewer order of loved genres', () => {
    expect(aboutSentence(about({ lovedGenres: ['thriller', 'animation'] }))).toBe('You love thrillers and animated films.');
  });

  it('is null without answers, so the invitation shows', () => {
    expect(aboutSentence(null)).toBeNull();
    expect(aboutSentence(EMPTY_ABOUT)).toBeNull();
  });

  it('never names the year of birth, even when the answers come with it', () => {
    const profile = { birthYear: 1987, ...about({ eras: ['1970s_80s'], intensity: 'gentle' }) };
    expect(aboutSentence(profile)).not.toContain('1987');
  });
});
