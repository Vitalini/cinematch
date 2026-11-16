import { describe, expect, it } from 'vitest';
import { loadEnv } from '../env.ts';

describe('loadEnv', () => {
  it('accepts an empty environment', () => {
    expect(loadEnv({})).toEqual({});
  });

  it('treats empty strings as unset', () => {
    expect(loadEnv({ DATABASE_URL: '', LLM_ENABLED: '' })).toEqual({});
  });

  it('parses flags and numbers', () => {
    expect(loadEnv({ LLM_ENABLED: 'true', LLM_DAILY_CALL_CAP: '300', DATABASE_URL: 'pglite:data/pglite' })).toEqual({
      LLM_ENABLED: true,
      LLM_DAILY_CALL_CAP: 300,
      DATABASE_URL: 'pglite:data/pglite',
    });
  });

  it('rejects an unknown database scheme', () => {
    expect(() => loadEnv({ DATABASE_URL: 'mysql://x' })).toThrow();
  });
});
