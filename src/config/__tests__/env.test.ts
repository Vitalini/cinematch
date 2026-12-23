import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fromRoot } from '../../paths.ts';
import { adminAccess, envSchema, loadEnv } from '../env.ts';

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
    expect(() => loadEnv({ CINEMATCH_TODAY: '2024-6-1' })).toThrow();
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

  it('turns the admin off on a short ADMIN_TOKEN, also where local mode would be on', () => {
    for (const nodeEnv of ['development', 'production']) {
      for (const ADMIN_TOKEN of ['0123456789', '   ', ` ${'x'.repeat(23)} `]) {
        expect(adminAccess(loadEnv({ ADMIN_TOKEN, ADMIN_LOCAL: '1' }), nodeEnv), `${nodeEnv} ${JSON.stringify(ADMIN_TOKEN)}`).toEqual({ token: null, local: false, tooShort: true });
      }
    }
    expect(adminAccess(loadEnv({ ADMIN_TOKEN: 'x'.repeat(24) }), 'production')).toEqual({ token: 'x'.repeat(24), local: false, tooShort: false });
  });

  it('allows local mode in development, and on a production server only with ADMIN_LOCAL', () => {
    const local = (env: Record<string, string>, nodeEnv: string) => adminAccess(loadEnv(env), nodeEnv).local;
    expect(local({}, 'development')).toBe(true);
    expect(local({}, 'production')).toBe(false);
    expect(local({ ADMIN_LOCAL: '1' }, 'production')).toBe(true);
    expect(local({ ADMIN_LOCAL: 'true' }, 'production')).toBe(true);
    expect(local({ ADMIN_LOCAL: '0' }, 'production')).toBe(false);
    expect(local({ ADMIN_LOCAL: '' }, 'production')).toBe(false);
    expect(() => loadEnv({ ADMIN_LOCAL: 'yes please' })).toThrow();
  });
});
