import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLlm, DEFAULT_MODEL } from '../client.ts';
import { llmExplain, type PickFacts } from '../explain.ts';
import { checkWhy } from '../fact-check.ts';
import { blockNetwork, mockAnthropic, toolReply } from './mock-anthropic.ts';

let restore: () => void;
beforeAll(() => {
  restore = blockNetwork();
});
afterAll(() => restore());

const facts = ['Arrival (2016)', '116 min', 'Science fiction, Drama', "Fits 'Mind-bending': dark tone, slow pace", '93% critic score, 4 award wins'];

describe('fact check', () => {
  it('accepts a line that rephrases the given facts', () => {
    expect(checkWhy('A slow, dark and mind-bending Arrival with a 93% critic score.', facts)).toBe(true);
    expect(checkWhy("Arrival's quiet science fiction fits a mind-bending night: 116 min and 4 award wins.", facts)).toBe(true);
    expect(checkWhy('Close to Paddington 2, which you loved.', ['Paddington 2 (2017)', 'Close to Paddington 2, which you loved'])).toBe(true);
  });

  it('rejects a line that names a film, a person or a figure outside the facts', () => {
    expect(checkWhy('If you liked Inception, this mind-bending pick is for you.', facts)).toBe(false);
    expect(checkWhy('A slow, dark film from Denis Villeneuve.', facts)).toBe(false);
    expect(checkWhy('Interstellar meets Arrival in a dark, slow story.', facts)).toBe(false);
    expect(checkWhy('A 98% critic score and a dark tone.', facts)).toBe(false);
    expect(checkWhy('Nominated for 8 Oscars.', facts)).toBe(false);
    expect(checkWhy('A dark tone, a slow pace and 2h of science fiction.', facts)).toBe(false);
  });

  it('rejects empty, long, multi-line and linked lines', () => {
    expect(checkWhy('', facts)).toBe(false);
    expect(checkWhy('dark '.repeat(40), facts)).toBe(false);
    expect(checkWhy('A dark tone.\nA slow pace.', facts)).toBe(false);
    expect(checkWhy('Dark and slow, see https://example.org', facts)).toBe(false);
  });
});

describe('"why" wording', () => {
  const picks: PickFacts[] = [
    { filmId: 'Q1', title: 'Arrival', year: 2016, runtimeMin: 116, genres: ['Science fiction'], reasons: ['Dark tone and slow pace.'], lead: ['dark', 'slow'] },
    { filmId: 'Q2', title: 'Paddington 2', year: 2017, runtimeMin: 103, genres: ['Family'], reasons: ['Close to Chef, which you loved.'], lead: ['Chef'] },
    { filmId: 'Q3', title: 'Seven', year: 1995, runtimeMin: 127, genres: ['Crime'], reasons: ['Dark tone and intense.'], lead: ['dark', 'intense'] },
    { filmId: 'Q4', title: 'Alien', year: 1979, runtimeMin: 117, genres: ['Horror'], reasons: ['Dark tone and slow pace.'], lead: ['dark', 'slow'] },
  ];

  it('keeps the lines that pass the fact check and drops a line with an unknown film or without its lead', async () => {
    const api = mockAnthropic([
      Response.json(
        toolReply('write_why', {
          picks: [
            { filmId: 'Q1', why: 'A slow and dark night with Arrival.' },
            { filmId: 'Q2', why: 'Fans of Inception and Chef will love Paddington 2.' },
            { filmId: 'Q3', why: 'An intense crime film from 1995, darkly told.' },
            { filmId: 'Q4', why: 'Dark horror at a slow burn.' },
            { filmId: 'Q9', why: 'Not one of the picks.' },
          ],
        }),
      ),
    ]);
    const lines = await llmExplain(picks, createLlm({ apiKey: 'k', model: DEFAULT_MODEL, dailyCallCap: 10, timeoutMs: 4000 }, { fetch: api.fetch, log: () => {} }));
    expect(lines).toEqual(
      new Map([
        ['Q1', 'A slow and dark night with Arrival.'],
        ['Q4', 'Dark horror at a slow burn.'],
      ]),
    );
    const prompt = JSON.parse((api.calls[0]!.body as { messages: Array<{ content: string }> }).messages[0]!.content);
    expect(prompt[1]).toEqual({ filmId: 'Q2', facts: ['Paddington 2 (2017)', '103 min', 'Family', 'Close to Chef, which you loved.'] });
  });

  it('returns null when the call fails, so every pick keeps its template line', async () => {
    const api = mockAnthropic([Response.json({ type: 'error', error: { type: 'api_error', message: 'test' } }, { status: 500 })]);
    expect(await llmExplain(picks, createLlm({ apiKey: 'k', model: DEFAULT_MODEL, dailyCallCap: 10, timeoutMs: 4000 }, { fetch: api.fetch, log: () => {} }))).toBeNull();
  });
});
