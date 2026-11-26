import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fromRoot } from '../../paths.ts';
import { adminToken, envSchema, loadEnv } from '../env.ts';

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

  it('reads LLM_ENABLED in any case, and yes or no', () => {
    expect(loadEnv({ LLM_ENABLED: 'TRUE' }).LLM_ENABLED).toBe(true);
    expect(loadEnv({ LLM_ENABLED: 'Yes' }).LLM_ENABLED).toBe(true);
    expect(loadEnv({ LLM_ENABLED: 'no' }).LLM_ENABLED).toBe(false);
    expect(() => loadEnv({ LLM_ENABLED: 'maybe' })).toThrow();
  });

  it('rejects an unknown database scheme', () => {
    expect(() => loadEnv({ DATABASE_URL: 'mysql://x' })).toThrow();
  });

  it('lists every variable in .env.example with an empty value and a comment', () => {
    const lines = readFileSync(fromRoot('.env.example'), 'utf8').split('\n');
    const listed = lines.flatMap((l, i) => {
      const m = l.match(/^([A-Z_]+)=(.*)$/);
      if (!m) return [];
      expect(m[2], m[1]).toBe('');
      expect(lines[i - 1], `comment above ${m[1]}`).toMatch(/^# /);
      return [m[1]];
    });
    expect(listed.sort()).toEqual(Object.keys(envSchema.shape).sort());
  });

  it('reports a short ADMIN_TOKEN and keeps it off', () => {
    expect(adminToken(loadEnv({ ADMIN_TOKEN: '0123456789' }))).toEqual({ token: null, tooShort: true });
    expect(adminToken(loadEnv({ ADMIN_TOKEN: 'x'.repeat(24) }))).toEqual({ token: 'x'.repeat(24), tooShort: false });
    expect(adminToken(loadEnv({}))).toEqual({ token: null, tooShort: false });
  });
});
