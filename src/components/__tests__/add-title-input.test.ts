import { describe, expect, it } from 'vitest';
import { classifyAddInput, inputSource } from '../admin/add-title-input.ts';

describe('the Add title input', () => {
  it('reads Q-ids in every common form', () => {
    for (const s of ['Q42', 'q42', ' wd:Q42 ', 'https://www.wikidata.org/wiki/Q42', 'http://www.wikidata.org/entity/Q42']) {
      expect(classifyAddInput(s)).toEqual({ kind: 'qid', qid: 'Q42' });
    }
  });

  it('tells English Wikipedia links, desktop and mobile, from other links', () => {
    expect(classifyAddInput('https://en.wikipedia.org/wiki/Die_Hard')).toEqual({ kind: 'url', url: 'https://en.wikipedia.org/wiki/Die_Hard', english: true });
    expect(classifyAddInput('https://en.m.wikipedia.org/wiki/Die_Hard')).toMatchObject({ kind: 'url', english: true });
    expect(classifyAddInput('https://de.wikipedia.org/wiki/Stirb_langsam')).toMatchObject({ kind: 'url', english: false });
    expect(classifyAddInput('https://example.com/Q42')).toMatchObject({ kind: 'url', english: false });
  });

  it('treats everything else as a name, and blank as empty', () => {
    expect(classifyAddInput('  Upstream Color ')).toEqual({ kind: 'name', q: 'Upstream Color' });
    expect(classifyAddInput('Q42 the film')).toEqual({ kind: 'name', q: 'Q42 the film' });
    expect(classifyAddInput('   ')).toEqual({ kind: 'empty' });
  });

  it('records how the title was found', () => {
    expect(inputSource(classifyAddInput('Q42'))).toBe('qid');
    expect(inputSource(classifyAddInput('https://en.wikipedia.org/wiki/Die_Hard'))).toBe('wikipedia_url');
    expect(inputSource(classifyAddInput('Die Hard'))).toBe('search');
  });
});
